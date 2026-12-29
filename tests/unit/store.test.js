import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "store-test-"));
process.env.DATA_DIR = dir;
process.env.JWT_SECRET = "store-test-secret";

// Real bcrypt, cheapest cost: these tests hash a password for every customer they create.
vi.mock("bcryptjs", async (load) => {
  const { default: real } = await load();
  return { default: { ...real, hash: (v) => real.hash(v, 4), hashSync: (v) => real.hashSync(v, 4), compare: real.compare } };
});
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let db, accounts, orders, reports, billing, config, keyAccess, usage, dash, dbIndex;
const M = 1_000_000;
const req = (pathname, headers) => new Request(`http://x${pathname}`, { method: "POST", headers });
const bearer = (key) => ({ Authorization: `Bearer ${key}` });
const use = (apiKey, requestedModel, prompt, completion, model = "inner") =>
  usage.saveRequestUsage({ provider: "openai", model, requestedModel, apiKey, tokens: { prompt_tokens: prompt, completion_tokens: completion } });

beforeAll(async () => {
  dbIndex = await import("@/lib/db/index.js");
  accounts = await import("@/lib/store/accounts.js");
  orders = await import("@/lib/store/orders.js");
  reports = await import("@/lib/store/reports.js");
  billing = await import("@/lib/store/billing.js");
  config = await import("@/lib/store/config.js");
  usage = await import("@/lib/db/repos/usageRepo.js");
  dash = await import("@/lib/auth/dashboardSession.js");
  keyAccess = await import("../../src/sse/services/keyAccess.js");
  db = await (await import("@/lib/db/driver.js")).getAdapter();
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

let user, key, pkgId, n = 0;
beforeEach(async () => {
  for (const t of ["users", "apiKeys", "packages", "subscriptions", "orders", "storeLedger", "storePrices", "storeUsage", "storeCodes", "storeJobs", "usageHistory"]) db.run(`DELETE FROM ${t}`);
  db.run(`DELETE FROM kv WHERE scope = 'store'`);
  await config.setStoreConfig({ payInstructions: "BCA 123" });
  user = await accounts.registerUser({ email: `u${++n}@example.com`, password: "rahasia-123" });
  key = (await accounts.createKey(user.id, "a")).key;
  await reports.savePrice({ model: "smart", inputIdr: 1000, outputIdr: 3000 });
  await reports.savePrice({ model: "gratis", isFree: true });
  pkgId = await reports.savePackage({ name: "Hemat", priceIdr: 10000, tokenQuota: 1000, durationDays: 30 });
});

describe("reseller", () => {
  const offer = (id, prefix, input, output, min = 0) => ({ id, upstream: `${prefix}/${id}`, label: id, input, output, min });
  it("sells at cost plus markup through the cheaper provider, under one name", async () => {
    const { buildRows } = await import("@/lib/store/reseller.js");
    const rows = buildRows([offer("gpt-6.1-sol", "a", 1000, 5000, 185), offer("gpt-6-1-sol", "b", 40000, 200000), offer("x-uncensored", "a", 1, 1), offer("gratis:free", "b", 0, 0)], [], 25, 0);
    expect(rows).toMatchObject([{ model: "gpt-6-1-sol", upstream: "a/gpt-6.1-sol", inputIdr: 1250, outputIdr: 6250, minIdr: 232, balanceOnly: 1 }]);
  });
  it("prefers a provider without a minimum when a normal request falls below it", async () => {
    const { buildRows } = await import("@/lib/store/reseller.js");
    expect(buildRows([offer("s", "a", 100, 100, 185), offer("s", "b", 200, 200)], [], 0, 0)[0].upstream).toBe("b/s");
  });
  it("serves the seller's own model first and lets packages pay for it", async () => {
    const { buildRows } = await import("@/lib/store/reseller.js");
    expect(buildRows([offer("ds-4-1", "a", 1000, 2000, 185)], ["own/ds-4.1", "own/lain"], 25, 0))
      .toMatchObject([{ model: "ds-4-1", upstream: "own/ds-4.1", inputIdr: 1250, minIdr: 0, balanceOnly: 0 }, { model: "lain", inputIdr: 0, balanceOnly: 0 }]);
  });
  it("does not count the seller's own free package as sold, and stops selling what is not there", async () => {
    const stock = await import("@/lib/store/stock.js");
    expect(stock.estimate({ included: { balance_usd: 30, allowance_usd: 60 } }, { totals: { input_tokens: 9e5, output_tokens: 1e5, usage_usd: 0.2 } }))
      .toMatchObject({ tokens: 150e6, share: 0.5 });
    const free = await reports.savePackage({ name: "Internal", priceIdr: 0, tokenQuota: 1e11, durationDays: 30 });
    for (const [id, pkg, quota] of [["a", free, 1e11], ["b", pkgId, 1000]]) {
      db.run(`INSERT INTO subscriptions(id, userId, packageId, packageName, tokenQuota, kind, allowedModels, status, startedAt, expiresAt, createdAt, updatedAt) VALUES(?, ?, ?, 'p', ?, 'text', '[]', 'active', 'x', '2999-01-01', 'x', 'x')`, [id, user.id, pkg, quota]);
    }
    expect(stock.owedTokens(db)).toBe(1000);
  });
  it("never lets a general package pay for a resold model, and charges the minimum from the balance", async () => {
    db.run(`UPDATE storePrices SET balanceOnly = 1, minIdr = 200 WHERE model = 'smart'`);
    const order = await orders.createOrder(user.id, { kind: "topup", amountIdr: 10000 });
    await orders.confirmOrder(order.id);
    db.run(`INSERT INTO subscriptions(id, userId, packageName, tokenQuota, kind, allowedModels, status, startedAt, expiresAt, createdAt, updatedAt) VALUES('s', ?, 'p', 1000, 'text', '[]', 'active', ?, '2999-01-01', 'x', 'x')`, [user.id, new Date().toISOString()]);
    expect(await gate("smart")).toBe("smart");
    const before = await balance();
    await use(key, "smart", 10, 10);
    expect(before - await balance()).toBe(200e6);
    expect(db.get(`SELECT tokensUsed FROM subscriptions WHERE id = 's'`).tokensUsed).toBe(0);
    db.run(`UPDATE users SET balanceMicro = 100000000 WHERE id = ?`, [user.id]);
    expect(await gate("smart")).toBe(402);
  });
  it("refuses an order nothing on sale could use", async () => {
    db.run(`UPDATE storePrices SET balanceOnly = 1`);
    await expect(orders.createOrder(user.id, { kind: "package", packageId: pkgId })).rejects.toThrow("Belum bisa dibeli");
    db.run(`DELETE FROM storePrices`);
    await expect(orders.createOrder(user.id, { kind: "topup", amountIdr: 10000 })).rejects.toThrow("Belum bisa dibeli");
  });
  it("estimates the stock from what a token has cost", async () => {
    const { estimate } = await import("@/lib/store/stock.js");
    expect(estimate({ included: { balance_usd: 20 } }, { totals: { usage_usd: 2, input_tokens: 9e6, output_tokens: 1e6 } })).toMatchObject({ tokens: 100e6, usdPerM: expect.closeTo(0.2) });
    expect(estimate({ included: { balance_usd: 20 } }, { totals: {} })).toBeNull();
  });
});

const gate = async (model, pathname = "/v1/chat/completions", headers = bearer(key)) => {
  const ctx = await keyAccess.getKeyAccessContext(req(pathname, headers));
  const res = await keyAccess.enforceKeyAccess(ctx, model);
  return res ? res.status : ctx?.billedModel ?? "open";
};
const balance = async () => (await accounts.getUser(user.id)).balanceMicro;

describe("gate", () => {
  it("leaves operator keys alone", async () => {
    db.run(`INSERT INTO apiKeys(id, key, name, isActive, createdAt) VALUES('op', 'sk-op', 'hermes', 1, 'x')`);
    expect(await keyAccess.getKeyAccessContext(req("/v1/images/generations", bearer("sk-op")))).toBeNull();
    await use("sk-op", "smart", 100, 100);
    expect(db.get(`SELECT COUNT(*) AS n FROM storeUsage`).n).toBe(0);
  });

  it("needs a listed model and something to pay with", async () => {
    expect(await gate("smart")).toBe(402);
    expect(await gate("cx/unlisted")).toBe(403);
    expect(await gate("gratis")).toBe("gratis");
    await reports.adjustBalance(user.id, 1000);
    expect(await gate("smart")).toBe("smart");
    expect(await gate("SMART")).toBe(403); // routing is case-sensitive, so the gate is too
  });

  it("refuses endpoints and header placements that are not metered", async () => {
    await reports.adjustBalance(user.id, 1000);
    for (const p of ["/v1/images/edits", "/v1/audio/speech", "/v1/search", "/v1/web/fetch", "/v1beta/models", "/v1beta/models/smart:generateContent", "/v1/systemone"]) expect(await gate("smart", p)).toBe(403);
    expect(await gate("smart", "/v1/chat/completions", { "x-goog-api-key": key })).toBe(401);
    expect(await gate("smart", `/v1/chat/completions?key=${key}`, {})).toBe(401);
    expect(await gate("smart", "/v1/messages", { "x-api-key": key })).toBe("smart");
  });

  it("stops a disabled customer and ends their session", async () => {
    await reports.adjustBalance(user.id, 1000);
    const token = await accounts.createSession(user.id);
    await reports.setCustomerActive(user.id, false);
    expect(await gate("smart")).toBe(403);
    expect(await accounts.readSession(token)).toBeNull();
  });

  it("limits free models per day", async () => {
    await config.setStoreConfig({ freeDailyRequests: 1 });
    await use(key, "gratis", 10, 10);
    expect(await gate("gratis")).toBe(429);
    expect(await balance()).toBe(0);
  });

  it("lists only priced models", async () => {
    const ctx = await keyAccess.getKeyAccessContext(req("/v1/models", bearer(key)));
    expect((await keyAccess.filterModelsListForKey(ctx, [{ id: "secret" }])).map((m) => m.id)).toEqual(["gratis", "smart"]);
  });
});

describe("charging", () => {
  it("charges the exact rate to the balance", async () => {
    await reports.adjustBalance(user.id, 1000);
    await use(key, "smart", 200, 100);
    expect(await balance()).toBe(1000 * M - (200 * 1000 + 100 * 3000));
  });

  it("uses package tokens first and splits the remainder", async () => {
    await reports.adjustBalance(user.id, 20000);
    await orders.createOrder(user.id, { kind: "package", packageId: pkgId, method: "balance" });
    await use(key, "smart", 1000, 1000);
    const [s] = await reports.customerSubs(user.id);
    expect(s.tokensUsed).toBe(1000);
    expect(await balance()).toBe(10000 * M - (1000 * 1000 + 1000 * 3000) / 2);
  });

  it("ignores expired packages and packages for other models", async () => {
    db.run(`UPDATE packages SET allowedModels = '["lain"]'`);
    await reports.savePrice({ model: "lain" });
    await orders.confirmOrder((await orders.createOrder(user.id, { kind: "package", packageId: pkgId })).id);
    expect(await gate("smart")).toBe(402);
    db.run(`UPDATE subscriptions SET allowedModels = '[]'`);
    expect(await gate("smart")).toBe("smart");
    db.run(`UPDATE subscriptions SET expiresAt = '2020-01-01T00:00:00.000Z'`);
    expect(await gate("smart")).toBe(402);
  });

  it("never makes an unknown model free", async () => {
    await reports.adjustBalance(user.id, 1000);
    await use(key, "hilang", 100, 0);
    expect(await balance()).toBe(1000 * M - 100 * 1000);
  });

  it("keeps balance = ledger − usage", async () => {
    await reports.adjustBalance(user.id, 50000);
    await orders.createOrder(user.id, { kind: "package", packageId: pkgId, method: "balance" });
    await orders.createGift(user.id, 5000);
    for (let i = 0; i < 5; i++) await use(key, "smart", 333 + i, 77);
    const sum = (sql) => Number(db.get(sql).n);
    expect(await balance()).toBe(sum(`SELECT SUM(amountMicro) AS n FROM storeLedger`) - sum(`SELECT SUM(costMicro) AS n FROM storeUsage`));
  });
});

describe("orders", () => {
  it("grants once per payment and pays a referrer once", async () => {
    await config.setStoreConfig({ referralPct: 10 });
    const friend = await accounts.registerUser({ email: "t@example.com", password: "rahasia-123", ref: user.refCode });
    const o = await orders.createOrder(friend.id, { kind: "topup", amountIdr: 20000 });
    expect(o.payAmount).toBeGreaterThan(20000);
    await orders.confirmOrder(o.id);
    await expect(orders.confirmOrder(o.id)).rejects.toThrow();
    expect((await accounts.getUser(friend.id)).balanceMicro).toBe(o.payAmount * M);
    expect(await balance()).toBe(o.payAmount * M / 10);
    await orders.confirmOrder((await orders.createOrder(friend.id, { kind: "topup", amountIdr: 20000 })).id);
    expect(await balance()).toBe(o.payAmount * M / 10);
  });

  it("rejects overspending, bad input and other people's orders", async () => {
    await expect(orders.createOrder(user.id, { kind: "package", packageId: pkgId, method: "balance" })).rejects.toThrow("Saldo tidak cukup");
    for (const qty of [0, -1, 1.5, 999, "x"]) await expect(orders.createOrder(user.id, { kind: "package", packageId: pkgId, qty })).rejects.toThrow();
    for (const amountIdr of [-5000, 1, 1e12, "x"]) await expect(orders.createOrder(user.id, { kind: "topup", amountIdr })).rejects.toThrow();
    await expect(orders.createGift(user.id, 5000)).rejects.toThrow("Saldo tidak cukup");
    const o = await orders.createOrder(user.id, { kind: "topup", amountIdr: 20000 });
    await expect(orders.cancelOrder(o.id, "someone-else")).rejects.toThrow();
    await expect(orders.claimOrder("someone-else", o.id)).rejects.toThrow();
  });

  it("lets a code be used once per customer and never past its limit", async () => {
    const code = await orders.createCode({ amountIdr: 5000, maxUses: 2 });
    await orders.redeemCode(user.id, code.toLowerCase());
    await expect(orders.redeemCode(user.id, code)).rejects.toThrow("sudah kamu pakai");
    expect(db.get(`SELECT usedCount AS n FROM storeCodes`).n).toBe(1); // the failed attempt rolled back
    expect(await balance()).toBe(5000 * M);
  });
});

describe("accounts", () => {
  it("does not accept a store session as an admin login, or the reverse", async () => {
    const token = await accounts.createSession(user.id);
    expect((await accounts.readSession(token)).id).toBe(user.id);
    expect(await dash.verifyDashboardAuthToken(token)).toBe(false);
    expect(await accounts.readSession(await dash.createDashboardAuthToken({ sub: user.id, aud: "store", tv: 1 }))).toBeNull();
  });

  it("signs out other sessions on password change", async () => {
    const token = await accounts.createSession(user.id);
    await expect(accounts.setPassword(user.id, "baru-12345", "salah")).rejects.toThrow();
    await accounts.setPassword(user.id, "baru-12345", "rahasia-123");
    expect(await accounts.readSession(token)).toBeNull();
    await expect(accounts.loginUser(user.email, "rahasia-123")).rejects.toThrow();
    expect((await accounts.loginUser(user.email.toUpperCase(), "baru-12345")).user.id).toBe(user.id);
  });

  it("scopes keys to their owner", async () => {
    const [k] = await accounts.listKeys(user.id);
    await expect(accounts.deleteKey("someone-else", k.id)).rejects.toThrow();
    await expect(accounts.updateKey("someone-else", k.id, { isActive: false })).rejects.toThrow();
  });

  it("keeps a key owned after a database export and import", async () => {
    await dbIndex.importDb(await dbIndex.exportDb());
    expect(await gate("smart")).toBe(402);
  });
});

describe("abuse", () => {
  it("bills a request whose key was deleted while it ran, and hides the key", async () => {
    await reports.adjustBalance(user.id, 1000);
    const [k] = await accounts.listKeys(user.id);
    await accounts.deleteKey(user.id, k.id);
    await use(key, "smart", 100, 0);
    expect(await balance()).toBe(1000 * M - 100 * 1000);
    expect(await accounts.listKeys(user.id)).toEqual([]);
    expect(await dbIndex.getApiKeys()).toEqual([]);
    expect(await gate("smart")).toBe(401);
    await expect(accounts.updateKey(user.id, k.id, { isActive: true })).rejects.toThrow();
    await dbIndex.importDb(await dbIndex.exportDb());
    expect(await accounts.listKeys(user.id)).toEqual([]);
  });

  it("really deletes operator keys", async () => {
    db.run(`INSERT INTO apiKeys(id, key, name, isActive, createdAt) VALUES('op', 'sk-op', 'hermes', 1, 'x')`);
    expect(await dbIndex.deleteApiKey("op")).toBe(true);
    expect(db.get(`SELECT id FROM apiKeys WHERE id = 'op'`)).toBeFalsy();
  });

  it("shares one rate limit across all keys of a customer", async () => {
    const second = (await accounts.createKey(user.id, "b")).key;
    const [a, b] = await Promise.all([dbIndex.getApiKeyLimits(key), dbIndex.getApiKeyLimits(second)]);
    expect(a.id).toBe(b.id);
    expect([a.rpm, a.concurrency]).toEqual([60, 5]);
  });

  it("forgives a small package overshoot, not a large one", async () => {
    const buy = async () => orders.confirmOrder((await orders.createOrder(user.id, { kind: "package", packageId: pkgId })).id);
    await buy();
    await use(key, "smart", 2000, 0);
    expect(await balance()).toBe(0);
    await buy();
    await use(key, "smart", 101_000, 0);
    expect(await balance()).toBe(-100_000 * 1000);
  });

  it("never adds fallback models the customer was not priced for", async () => {
    const ctx = await keyAccess.getKeyAccessContext(req("/v1/chat/completions", bearer(key)));
    expect(await keyAccess.filterAdapterModels(ctx, ["a/b", "gratis"], ["a/b"])).toEqual(["a/b"]);
  });

  it("refuses customer keys in multicore mode, where usage is not billed", async () => {
    Object.assign(process.env, { SQLITE_MULTICORE: "redis", WORKER_ROLE: "api" });
    try { expect(await gate("gratis")).toBe(503); } finally { delete process.env.SQLITE_MULTICORE; delete process.env.WORKER_ROLE; }
  });

  it("estimates and bills embeddings that report no usage", async () => {
    const { estimateEmbeddingUsage } = await import("../../src/sse/handlers/embeddings.js");
    expect(estimateEmbeddingUsage(["abcdef", "abc"]).prompt_tokens).toBe(3);
    expect(estimateEmbeddingUsage([[1, 2, 3], [4]]).prompt_tokens).toBe(4);
    await reports.adjustBalance(user.id, 1000);
    await usage.saveRequestUsage({ provider: "gemini", model: "x", requestedModel: "smart", apiKey: key, tokens: estimateEmbeddingUsage("abc") });
    expect(await balance()).toBe(1000 * M - 1000);
  });

  it("limits password guesses per account whatever the IP, and guesses made in parallel", async () => {
    vi.doMock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set() {}, delete() {} }) }));
    const { POST } = await import("../../src/app/api/store/[...path]/route.js");
    const login = (email) => POST(new Request("http://x/api/store/login", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: "salah-sekali" }) }),
      { params: Promise.resolve({ path: ["login"] }) }).then((r) => r.status);
    const codes = await Promise.all(Array.from({ length: 10 }, () => login(user.email)));
    expect(codes.filter((c) => c === 401)).toHaveLength(5);
    expect(codes.filter((c) => c === 429)).toHaveLength(5);
  });
});

describe("payment gateway", () => {
  const sign = (raw, t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${crypto.createHmac("sha256", "hook").update(`${t}.${raw}`).digest("hex")}`;
  let gateway, invoice;
  beforeEach(async () => {
    gateway = await import("@/lib/store/gateway.js");
    Object.assign(process.env, { BAYAR_API_KEY: "k", BAYAR_WEBHOOK_SECRET: "hook", BASE_URL: "https://shop.test" });
    vi.stubGlobal("fetch", vi.fn(async (url, init) => {
      if (init.method === "POST") {
        const b = JSON.parse(init.body);
        invoice = { id: "inv-1", order_id: b.order_id, status: "PENDING", base_amount: b.amount, payable_amount: b.amount - 7, qris_payload: "000201", expires_at: new Date(Date.now() + 900_000).toISOString() };
      }
      return new Response(JSON.stringify({ data: { invoice } }), { status: invoice ? 200 : 404 });
    }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    for (const k of ["BAYAR_API_KEY", "BAYAR_WEBHOOK_SECRET", "BASE_URL"]) delete process.env[k];
  });

  it("credits what was paid, once, and only after the gateway says PAID", async () => {
    const o = await orders.createOrder(user.id, { kind: "topup", amountIdr: 20000 });
    expect(o).toMatchObject({ status: "pending", gatewayId: "inv-1", payAmount: 19993 });
    await orders.settleFromGateway(o.id);
    expect(await balance()).toBe(0);
    invoice.status = "PAID";
    await Promise.all([orders.settleFromGateway(o.id), orders.settleFromGateway(o.id), orders.checkOrder(user.id, o.id)]);
    expect(await balance()).toBe(19993 * M);
  });

  it("ignores a paid invoice whose amount or id does not match", async () => {
    const o = await orders.createOrder(user.id, { kind: "topup", amountIdr: 20000 });
    const good = { ...invoice, status: "PAID" };
    for (const bad of [{ base_amount: 1 }, { payable_amount: 1 }, { id: "inv-2" }]) {
      invoice = { ...good, ...bad };
      await orders.settleFromGateway(o.id);
    }
    expect((await orders.getOrder(o.id)).status).toBe("pending");
  });

  it("still delivers when the money arrives after a cancel or an expiry", async () => {
    const o = await orders.createOrder(user.id, { kind: "package", packageId: pkgId });
    await orders.cancelOrder(o.id, user.id);
    invoice.status = "PAID";
    await orders.settleFromGateway(o.id);
    expect((await reports.customerSubs(user.id)).length).toBe(1);
  });

  it("leaves no payable order when the gateway is down", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    await expect(orders.createOrder(user.id, { kind: "topup", amountIdr: 20000 })).rejects.toMatchObject({ status: 503 });
    expect(await orders.listOrders({ userId: user.id, status: "pending" })).toEqual([]);
  });

  it("accepts only fresh, correctly signed callbacks", () => {
    expect(gateway.validSignature("{}", sign("{}"))).toBe(true);
    expect(gateway.validSignature("{ }", sign("{}"))).toBe(false);
    expect(gateway.validSignature("{}", sign("{}", Math.floor(Date.now() / 1000) - 301))).toBe(false);
    for (const h of [null, "", "t=1", "t=abc,v1=00", `t=${Math.floor(Date.now() / 1000)},v1=`]) expect(gateway.validSignature("{}", h)).toBe(false);
  });
});

describe("email links", () => {
  const mails = [];
  const token = () => mails.at(-1).url.split("#token=")[1];
  beforeEach(async () => {
    mails.length = 0;
    Object.assign(process.env, { SMTP_HOST: "x", SMTP_USER: "x", SMTP_PASS: "x", BASE_URL: "https://shop.test" });
    const nodemailer = (await import("nodemailer")).default;
    vi.spyOn(nodemailer, "createTransport").mockReturnValue({ sendMail: async (m) => { mails.push({ ...m, url: m.text.match(/https:\S+/)[0] }); } });
  });
  afterEach(() => { for (const k of ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "BASE_URL"]) delete process.env[k]; });

  it("verifies once and only then grants the welcome package", async () => {
    await config.setStoreConfig({ signupPackageId: pkgId });
    const u = await accounts.registerUser({ email: "baru@example.com", password: "rahasia-123" });
    expect(u.mustVerify).toBe(true);
    expect(await reports.customerSubs(u.id)).toEqual([]);
    await accounts.sendVerification(u);
    await accounts.verifyEmail(token());
    await accounts.verifyEmail(token());
    expect((await accounts.getUser(u.id)).mustVerify).toBe(false);
    expect((await reports.customerSubs(u.id)).length).toBe(1);
  });

  it("resets a password once, ends sessions, and says nothing about unknown addresses", async () => {
    await accounts.sendReset("tidak-ada@example.com");
    expect(mails).toEqual([]);
    const session = await accounts.createSession(user.id);
    await accounts.sendReset(user.email);
    const t = token();
    expect(await accounts.readSession(t)).toBeNull();
    await expect(accounts.verifyEmail(t)).rejects.toMatchObject({ status: 410 });
    await expect(accounts.resetPassword(session, "sandi-baru-1")).rejects.toMatchObject({ status: 410 });
    const both = await Promise.allSettled([accounts.resetPassword(t, "sandi-baru-1"), accounts.resetPassword(t, "sandi-baru-2")]);
    expect(both.filter((r) => r.status === "fulfilled").length).toBe(1);
    expect(await accounts.readSession(session)).toBeNull();
    await expect(accounts.resetPassword(t, "sandi-baru-3")).rejects.toMatchObject({ status: 410 });
  });

  it("kills a session created from a password checked before a reset", async () => {
    const { tokenVersion } = await accounts.loginUser(user.email, "rahasia-123");
    await accounts.sendReset(user.email);
    await accounts.resetPassword(token(), "sandi-baru-1");
    expect(await accounts.readSession(await accounts.createSession(user.id, tokenVersion))).toBeNull();
  });

  it("refuses an address that would add recipients", async () => {
    for (const email of ["a,b@example.com", "a<b@example.com>", "a@example.com,b@example.com"]) {
      await expect(accounts.registerUser({ email, password: "rahasia-123" })).rejects.toMatchObject({ status: 400 });
    }
  });
});

describe("weekly quota", () => {
  const sub = () => db.get(`SELECT * FROM subscriptions WHERE userId = ?`, [user.id]);
  it("stops at the week's share, falls back to balance, and refills", async () => {
    const id = await reports.savePackage({ name: "Mingguan", priceIdr: 1, tokenQuota: 1000, weeklyQuota: 100, durationDays: 30 });
    await reports.adjustBalance(user.id, 1);
    await orders.createOrder(user.id, { kind: "package", packageId: id, method: "balance" });
    await use(key, "smart", 100, 0);
    expect(await gate("smart")).toBe(429);
    await reports.adjustBalance(user.id, 10);
    expect(await gate("smart")).toBe("smart");
    await use(key, "smart", 50, 0);
    expect(await balance()).toBe(10 * M - 50 * 1000);
    expect(sub().tokensUsed).toBe(100);
    db.run(`UPDATE subscriptions SET startedAt = ? WHERE userId = ?`, [new Date(Date.now() - 8 * 86_400_000).toISOString(), user.id]);
    await use(key, "smart", 60, 0);
    expect(sub()).toMatchObject({ tokensUsed: 160, weekUsed: 60, weekIndex: 1 });
  });
  it("refuses a weekly share larger than the package", async () => {
    await expect(reports.savePackage({ name: "x", priceIdr: 1, tokenQuota: 10, weeklyQuota: 11, durationDays: 30 })).rejects.toMatchObject({ status: 400 });
  });
});

describe("images and videos", () => {
  let media, ctx;
  const ok = (body = { data: [{ url: "u" }] }, headers) => async () => new Response(JSON.stringify(body), { headers });
  const access = async (pathname, model) => {
    ctx = await keyAccess.getKeyAccessContext(req(pathname, bearer(key)));
    const res = await keyAccess.enforceKeyAccess(ctx, model);
    return res?.status ?? "open";
  };
  beforeEach(async () => {
    media = await import("../../src/sse/services/storeMedia.js");
    await reports.savePrice({ model: "gambar", kind: "image", unitIdr: 500 });
    await reports.savePrice({ model: "film", kind: "video", unitIdr: 5000, maxSeconds: 5 });
  });

  it("keeps each model on its own endpoint", async () => {
    await reports.adjustBalance(user.id, 10000);
    expect(await access("/v1/images/generations", "gambar")).toBe("open");
    expect(await access("/v1/videos/generations", "film")).toBe("open");
    expect(await access("/v1/chat/completions", "gambar")).toBe(400);
    expect(await access("/v1/images/generations", "smart")).toBe(400);
    for (const p of ["/v1/videos/edits", "/v1/videos/extensions", "/v1/images/edits"]) expect(await access(p, "film")).toBe(403);
  });

  it("does not let a text package pay for images", async () => {
    await reports.adjustBalance(user.id, 10000);
    await orders.createOrder(user.id, { kind: "package", packageId: pkgId, method: "balance" });
    expect(await access("/v1/images/generations", "gambar")).toBe(402);
  });

  it("charges one unit, gives it back on failure, and never sells the last one twice", async () => {
    await reports.adjustBalance(user.id, 500);
    await access("/v1/images/generations", "gambar");
    expect((await media.withReservedUnit(ctx, "image", "gambar", async () => new Response("", { status: 502 }))).status).toBe(502);
    await expect(media.withReservedUnit(ctx, "image", "gambar", async () => { throw new Error("x"); })).rejects.toThrow("x");
    expect(await balance()).toBe(500 * M);
    const both = await Promise.all([1, 2].map(() => media.withReservedUnit(ctx, "image", "gambar", ok())));
    expect(both.map((r) => r.status).sort()).toEqual([200, 402]);
    expect(await balance()).toBe(0);
    await usage.saveRequestUsage({ provider: "x", model: "gambar", apiKey: key, prepaid: true, tokens: { prompt_tokens: 9, completion_tokens: 9 } });
    expect(db.get(`SELECT COUNT(*) AS n FROM storeUsage`).n).toBe(1);
  });

  it("does not charge for an answer without an image", async () => {
    await reports.adjustBalance(user.id, 500);
    await access("/v1/images/generations", "gambar");
    expect((await media.withReservedUnit(ctx, "image", "gambar", ok({ data: [] }))).status).toBe(502);
    expect(await balance()).toBe(500 * M);
  });

  it("uses package units first and returns them", async () => {
    const id = await reports.savePackage({ name: "Gambar", kind: "image", priceIdr: 1, tokenQuota: 2, weeklyQuota: 1, durationDays: 30 });
    await reports.adjustBalance(user.id, 1);
    await orders.createOrder(user.id, { kind: "package", packageId: id, method: "balance" });
    await access("/v1/images/generations", "gambar");
    await media.withReservedUnit(ctx, "image", "gambar", async () => new Response("", { status: 500 }));
    expect(db.get(`SELECT tokensUsed, weekUsed FROM subscriptions WHERE packageId = ?`, [id])).toMatchObject({ tokensUsed: 0, weekUsed: 0 });
    await media.withReservedUnit(ctx, "image", "gambar", ok());
    expect(await access("/v1/images/generations", "gambar")).toBe(429);
  });

  it("refuses image sizes above the one it is priced for", async () => {
    await access("/v1/images/generations", "gambar");
    const status = (size) => media.storeMediaBody(ctx, "image", { model: "gambar", prompt: "p", size }).error?.status;
    expect([status("1024x1536"), status("auto"), status(undefined)]).toEqual([undefined, undefined, undefined]);
    expect([status("4096x4096"), status("4K"), status("1024x2048")]).toEqual([400, 400, 400]);
  });

  it("forwards only fields that cannot raise the cost", async () => {
    await access("/v1/videos/generations", "film");
    const body = (b) => media.storeMediaBody(ctx, "video", { model: "film", prompt: "p", ...b });
    expect(body({ duration: 6 }).error.status).toBe(400);
    expect(body({ duration: "5e0x" }).error.status).toBe(400);
    expect(body({ n: 2 }).error.status).toBe(400);
    expect(body({ aspect_ratio: "quota exceeded" }).error.status).toBe(400);
    expect(body({ resolution: "4k", image_url: "http://10.0.0.1/" }).body).toEqual({ model: "film", prompt: "p", duration: 5 });
  });

  it("ties a video job to its buyer and refunds a failure once, never after delivery", async () => {
    await reports.adjustBalance(user.id, 10000);
    await access("/v1/videos/generations", "film");
    ctx.videoProvider = "xai";
    const res = await media.withReservedUnit(ctx, "video", "film", ok({ request_id: "job1" }, { "x-9router-connection-id": "c1" }));
    expect(res.headers.get("x-9router-connection-id")).toBeNull();
    expect(await balance()).toBe(5000 * M);
    expect(await billing.getVideoJob("orang-lain", "job1")).toBeNull();
    const job = await billing.getVideoJob(user.id, "job1");
    expect(job).toMatchObject({ provider: "xai", connectionId: "c1" });
    for (let i = 0; i < 2; i++) await media.finishVideoPoll(job, await ok({ status: "failed" })());
    expect(await balance()).toBe(10000 * M);
    await media.withReservedUnit(ctx, "video", "film", ok({ request_id: "job2" }));
    const second = await billing.getVideoJob(user.id, "job2");
    await media.finishVideoPoll(second, await ok({ status: "done", video: { url: "u" } })());
    await media.finishVideoPoll(second, await ok({ status: "failed" })());
    expect(await balance()).toBe(5000 * M);
  });
});

describe("running requests", () => {
  const hold = (output, input = 1000) => billing.holdText({ userId: user.id, model: "smart", input, output });

  it("does not let parallel requests spend the same balance", async () => {
    await reports.adjustBalance(user.id, 10); // 10M micro: 1000 in (1M) + 1000 out (3M) twice, not three times
    const first = await hold(1000);
    expect(first).toMatchObject({ ok: true, maxOutput: null });
    expect((await hold(1000)).ok).toBe(true);
    expect((await hold(1000)).ok).toBe(true); // 2M left: input fits, the answer is capped
    expect((await hold(1000)).ok).toBe(false);
    first.release();
    expect((await hold(1000)).ok).toBe(true);
  });

  it("counts package tokens first, caps the answer, and leaves free models alone", async () => {
    expect((await billing.holdText({ userId: user.id, model: "gratis", input: 1e9, output: 0 })).ok).toBe(true);
    await reports.adjustBalance(user.id, 100);
    const plain = await hold(1_000_000);
    expect(plain.maxOutput).toBe(33_000);
    plain.release();
    await orders.confirmOrder((await orders.createOrder(user.id, { kind: "package", packageId: pkgId })).id); // 1000 tokens
    expect((await hold(1_000_000)).maxOutput).toBe(33_333);
  });

  it("removes what is billed outside tokens and keeps the customer's own tools", async () => {
    const own = { type: "function", function: { name: "f" } };
    const body = { model: "smart", service_tier: "priority", n: 4, mcp_servers: [{}], tools: [own, { type: "web_search_20250305", name: "web_search" }, { googleSearch: {} }, { name: "g", input_schema: {} }], tool_choice: { type: "web_search" } };
    keyAccess.limitStoreRequest(body);
    expect(body).toEqual({ model: "smart", tools: [own, { name: "g", input_schema: {} }] });
    const only = { tools: [{ type: "code_interpreter" }], tool_choice: "required" };
    keyAccess.limitStoreRequest(only);
    expect(only).toEqual({});
  });

  it("hides provider details from customers only", async () => {
    const res = (status, message) => new Response(JSON.stringify({ error: { message } }), { status, headers: { "retry-after": "9", "x-secret": "1" } });
    const shown = async (ctx, r) => { const o = await keyAccess.hideUpstreamError(ctx, r); return [o.status, (await o.json()).error.message, o.headers.get("x-secret")]; };
    expect(await shown(null, res(401, "openai key bad"))).toEqual([401, "openai key bad", "1"]);
    expect((await shown({ store: [] }, res(401, "openai key bad"))).join()).not.toMatch(/openai|401/);
    expect(await shown({ store: [] }, res(400, "[codex/gpt] [400]: messages too long"))).toEqual([400, "messages too long", null]);
    expect((await shown({ store: [] }, res(400, `[400]: ${JSON.stringify({ error: { message: "bad size" } })}`)))[1]).toBe("bad size");
    expect((await shown({ store: [] }, res(400, "No credentials for provider: codex")))[1]).not.toMatch(/codex/);
  });

  it("does not count a pasted picture as text", async () => {
    const { roughInputTokens } = await import("open-sse/utils/usageTracking.js");
    expect(roughInputTokens({ image_url: "data:image/png;base64," + "A".repeat(400_000) })).toBeLessThan(12_000);
    expect(roughInputTokens({ content: "a b ".repeat(10_000) })).toBeGreaterThan(9_000);
    expect(roughInputTokens({ data: "a b ".repeat(10_000) })).toBeGreaterThan(9_000); // text under a file's name still counts
  });
});

describe("counting what was delivered", () => {
  const enc = new TextEncoder();
  const streamUsage = async (events, { cut }) => {
    const { createPassthroughStreamWithLogger } = await import("open-sse/utils/stream.js");
    let seen;
    const t = createPassthroughStreamWithLogger("openai", null, "m", "c", 500, (_c, u) => { seen = u; }, null);
    const w = t.writable.getWriter();
    const r = t.readable.getReader();
    const reading = (async () => { try { while (!(await r.read()).done) { /* drain */ } } catch { /* cut */ } })();
    for (const e of events) await w.write(enc.encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`));
    if (cut) await r.cancel("client gone").catch(() => {}); else await w.close();
    await reading;
    await new Promise((ok) => setTimeout(ok, 20));
    return seen;
  };
  const claude = [
    { type: "message_start", message: { id: "x", usage: { input_tokens: 300, output_tokens: 1 } } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "x".repeat(8000) } },
  ];

  it("bills a customer's stream by the provider's own count and hides the usage chunk nobody asked for", async () => {
    const { createPassthroughStreamWithLogger } = await import("open-sse/utils/stream.js");
    const { mergeUsage } = await import("open-sse/utils/usageTracking.js");
    const run = async (sold, hide) => {
      let seen, out = "";
      const t = createPassthroughStreamWithLogger("openai", null, "m", "c", 500, (_c, u) => { seen = u; }, null, null, null, sold, hide);
      const w = t.writable.getWriter();
      const reading = (async () => { for await (const c of t.readable) out += new TextDecoder().decode(c); })();
      for (const e of [{ choices: [{ index: 0, delta: { content: "halo" } }] }, { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
        { choices: [], usage: { prompt_tokens: 36, completion_tokens: 5, total_tokens: 41 } }]) await w.write(enc.encode(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", ...e })}\n\n`));
      await w.write(enc.encode("data: [DONE]\n\n"));
      await w.close();
      await reading;
      return { seen, out };
    };
    const hidden = await run(true, true);
    expect(hidden.seen).toMatchObject({ prompt_tokens: 36, completion_tokens: 5 });
    expect(hidden.out).not.toContain("usage");
    expect(hidden.out).toContain('"stop"');
    expect((await run(true, false)).out).toContain('"prompt_tokens":36');
    expect(mergeUsage({ prompt_tokens: 2031, completion_tokens: 9, estimated: true }, { prompt_tokens: 36, completion_tokens: 5 })).toEqual({ prompt_tokens: 36, completion_tokens: 5 });
  });

  it("bills the text a customer got before hanging up, not the opening placeholder", async () => {
    const usage = await streamUsage(claude, { cut: true });
    expect(usage.output_tokens ?? usage.completion_tokens).toBeGreaterThanOrEqual(1900);
  });

  it("estimates a JSON answer without usage for customers only, and counts Gemini thinking", async () => {
    const { extractUsageFromResponse, usageOrEstimate } = await import("open-sse/handlers/chatCore/requestDetail.js");
    const answer = { choices: [{ message: { content: "x".repeat(4000) } }] };
    expect(usageOrEstimate(null, { sold: false, body: {}, answer })).toBeNull();
    expect(usageOrEstimate(null, { sold: true, body: {}, answer }).completion_tokens).toBeGreaterThanOrEqual(1000);
    expect(extractUsageFromResponse({ usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 10, thoughtsTokenCount: 90 } }).completion_tokens).toBe(100);
  });
});

describe("other abuse", () => {
  it("moves pages to the new address and leaves the API where it is", async () => {
    vi.stubEnv("OLD_PUBLIC_HOST", "lama.example");
    vi.stubEnv("BASE_URL", "https://baru.example/");
    const { movedTo } = await import("../../src/proxy.js");
    const get = (path, host = "lama.example", accept = "text/html") => movedTo(new Request(`https://x${path}`, { headers: { host, accept } }));
    expect(get("/akun?a=1")).toBe("https://baru.example/akun?a=1");
    expect(get("//evil.example/a")).toMatch(/^https:\/\/baru\.example\//);
    expect([get("/v1/models"), get("/api/store/me"), get("/akun", "baru.example"), get("/x.png", "lama.example", "image/*")]).toEqual([null, null, null, null]);
    vi.unstubAllEnvs();
  });

  it("delivers a package as it was when ordered", async () => {
    const o = await orders.createOrder(user.id, { kind: "package", packageId: pkgId });
    db.run(`UPDATE packages SET tokenQuota = 1 WHERE id = ?`, [pkgId]);
    await orders.confirmOrder(o.id);
    expect(db.get(`SELECT tokenQuota FROM subscriptions WHERE userId = ?`, [user.id]).tokenQuota).toBe(1000);
  });

  it("stops reading an oversized body", async () => {
    const { readText } = await import("@/lib/store/http.js");
    const post = (body) => new Request("http://x", { method: "POST", body });
    expect(await readText(post("halo é"), 100)).toBe("halo é");
    await expect(readText(post("a".repeat(101)), 100)).rejects.toMatchObject({ status: 413 });
  });
});
