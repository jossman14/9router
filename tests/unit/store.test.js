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
  db.run(`UPDATE storePrices SET packInput = 1, packOutput = 1`);
  pkgId = await reports.savePackage({ name: "Hemat", priceIdr: 10000, tokenQuota: 1000, durationDays: 30 });
});

describe("reseller", () => {
  const offer = (id, prefix, input, output, min = 0) => ({ id, upstream: `${prefix}/${id}`, label: id, input, output, min });
  it("sells at cost plus markup through the cheaper provider, under one name", async () => {
    const { buildRows } = await import("@/lib/store/reseller.js");
    const rows = buildRows([offer("gpt-6.1-sol", "a", 1000, 5000, 185), offer("gpt-6-1-sol", "b", 40000, 200000), offer("x-uncensored", "a", 1, 1), offer("gratis:free", "b", 0, 0)], [], 25);
    expect(rows).toMatchObject([{ model: "gpt-6-1-sol", upstream: "a/gpt-6.1-sol", inputIdr: 1250, outputIdr: 6250, minIdr: 232, balanceOnly: 1 }]);
  });
  it("prefers a provider without a minimum when a normal request falls below it", async () => {
    const { buildRows } = await import("@/lib/store/reseller.js");
    expect(buildRows([offer("s", "a", 100, 100, 185), offer("s", "b", 200, 200)], [], 0)[0].upstream).toBe("b/s");
  });
  it("serves the seller's own model first and lets packages pay for it", async () => {
    const { buildRows } = await import("@/lib/store/reseller.js");
    expect(buildRows([offer("ds-4-1", "a", 1000, 2000, 185)], [{ id: "ds-4.1", upstream: "own/ds-4.1", input: 4000, output: 8000 }], 25))
      .toMatchObject([{ model: "ds-4-1", upstream: "own/ds-4.1", inputIdr: 5000, outputIdr: 10000, minIdr: 0, balanceOnly: 0 }]);
    const twin = [{ id: "ds-4.1", twin: true, upstream: "own/ds-4.1", input: 4000, output: 8000 }];
    expect(buildRows([offer("ds-4-1", "a", 1000, 2000)], twin, 25)).toMatchObject([{ upstream: "a/ds-4-1", balanceOnly: 1 }]);
    expect(buildRows([], twin, 25)).toMatchObject([{ upstream: "own/ds-4.1", balanceOnly: 0 }]);
  });
  it("prices every Ollama model by its own row, at the peak rate", async () => {
    const { ownOffers } = await import("@/lib/store/stock.js");
    const row = (...cells) => `<tr class="x">${cells.map((c) => `<td class="y"><span>${c}</span>\n</td>`).join("")}</tr>`;
    const html = `<table><tr><th>Model</th><th>Input</th><th>Cached</th><th>Output</th></tr>${row("ds", "$0.30", "$0.006", "$1.20")}${row("ds (Off-Peak)", "$0.15", "$0.003", "$0.60")}${row("oss:20b", "$0.07", "$0.03", "$0.30")}${row("embed", "$0.24", "–", "–")}${row("a", "$1", "$1", "$2")}${row("b", "$1", "$1", "$2")}${row("c", "$1", "$1", "$2")}</table>`;
    expect(ownOffers(["ds", "ds:1214", "oss:20b", "embed", "baru"], html)).toEqual([{ id: "ds", twin: true, input: 0.3, output: 1.2 }, { id: "ds:1214", twin: false, input: 0.3, output: 1.2 }, { id: "oss:20b", twin: false, input: 0.07, output: 0.3 }]);
    expect(() => ownOffers(["ds"], "<p>halaman baru</p>")).toThrow("not understood");
  });
  it("holds back a package that is larger than the stock", async () => {
    const { stockFor } = await import("@/lib/store/orders.js");
    const stock = { tokens: 100, prefix: "own" };
    expect(stockFor({ kind: "text" }, [{ upstream: "own/a" }], stock)).toBe(100);
    expect(stockFor({ kind: "text" }, [{ upstream: "kie/b" }], stock)).toBe(Infinity);
    expect(stockFor({ kind: "text" }, [{ upstream: "own/a" }], { ...stock, tokens: null })).toBe(0);
  });
  it("does not count the seller's own free package as sold, and stops selling what is not there", async () => {
    const stock = await import("@/lib/store/stock.js");
    expect(stock.estimate({ included: { balance_usd: 28.5, allowance_usd: 57 } })).toMatchObject({ tokens: 150e6, share: 0.5 });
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
  it("counts the stock in package tokens, without credit bought at full price", async () => {
    const { estimate } = await import("@/lib/store/stock.js");
    expect(estimate({ included: { balance_usd: 19 }, purchased: { balance_usd: 50 } })).toMatchObject({ tokens: 100e6, share: null });
    expect(estimate({})).toBeNull();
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
    for (const p of ["/v1/images/edits", "/v1/audio/transcriptions", "/v1/search", "/v1/web/fetch", "/v1beta/models", "/v1beta/models/smart:generateContent", "/v1/systemone"]) expect(await gate("smart", p)).toBe(403);
    for (const p of ["/v1/audio/speech", "/v1/audio/music"]) expect(await gate("smart", p)).toBe(400);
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

  it("splits a day's tokens by model", async () => {
    await reports.adjustBalance(user.id, 50000);
    await reports.savePrice({ model: "kecil", inputIdr: 10, outputIdr: 10 });
    await use(key, "smart", 300, 100);
    await use(key, "smart", 50, 50);
    await use(key, "kecil", 20, 5);
    const { days, totals } = await reports.customerUsage(user.id, 7);
    expect(days).toHaveLength(1);
    expect(days[0]).toMatchObject({ tokens: 525, models: { smart: 500, kecil: 25 } });
    expect(totals.tokens).toBe(525);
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

  it("wants a long answer covered when the model ignores output limits", async () => {
    db.run(`UPDATE storePrices SET upstream = 'kie/gpt-6-sol' WHERE model = 'smart'`);
    await reports.adjustBalance(user.id, 50); // 3 rupiah per 1000 output tokens
    expect((await hold(1, 100)).ok).toBe(true); // asking for one token still holds a long answer
    expect((await hold(1, 100)).ok).toBe(false);
    db.run(`UPDATE storePrices SET upstream = NULL WHERE model = 'smart'`);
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

// A shop name that differs from the model that answers it, as the price sync or the seller would set it.
const sell = async (model, upstream, price) => {
  await reports.savePrice({ model, ...price });
  db.run(`UPDATE storePrices SET upstream = ?, balanceOnly = 1 WHERE model = ?`, [upstream, model]);
};
const rows = (where = "1") => db.all(`SELECT * FROM storePrices WHERE ${where} ORDER BY model`);
const spent = () => db.get(`SELECT COUNT(*) AS n FROM storeUsage`).n;

describe("kie media through the handlers", () => {
  const calls = { image: [], video: [], tts: [] };
  let answer, video, image, tts;
  const send = (path, body, k = key) => new Request(`http://x${path}`, { method: "POST", headers: { ...bearer(k), "content-type": "application/json" }, body: JSON.stringify(body) });
  const poll = (path, id, k = key) => video.handleVideoGet(new Request(`http://x${path}/${id}`, { headers: bearer(k) }), id);
  const ok = (body) => ({ success: true, response: new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }) });
  const fail = (status, message) => ({ success: false, status, error: message, response: new Response(JSON.stringify({ error: { message } }), { status }) });
  const connection = () => db.get(`SELECT data FROM providerConnections WHERE provider = 'kie'`).data;

  beforeAll(async () => {
    vi.doMock("open-sse/handlers/videoCore.js", async (load) => {
      const real = await load();
      return { ...real, getVideoConfig: (p) => (p === "kie" ? { baseUrl: "https://kie.test" } : real.getVideoConfig(p)),
        handleVideoProxyCore: async (o) => { calls.video.push(o); return answer(o); } };
    });
    vi.doMock("open-sse/handlers/imageGenerationCore.js", () => ({ handleImageGenerationCore: async (o) => { calls.image.push(o); return answer(o); } }));
    vi.doMock("open-sse/handlers/ttsCore.js", () => ({ handleTtsCore: async (o) => { calls.tts.push(o); return answer(o); } }));
    video = await import("../../src/sse/handlers/videoGeneration.js");
    image = await import("../../src/sse/handlers/imageGeneration.js");
    tts = await import("../../src/sse/handlers/tts.js");
  });
  afterAll(() => { for (const m of ["videoCore", "imageGenerationCore", "ttsCore"]) vi.doUnmock(`open-sse/handlers/${m}.js`); });

  beforeEach(async () => {
    for (const k of Object.keys(calls)) calls[k].length = 0;
    db.run(`DELETE FROM providerConnections`);
    await dbIndex.createProviderConnection({ provider: "kie", authType: "apikey", name: "kie", apiKey: "kie-test" });
    await sell("film", "kie/wan-2-7", { kind: "video", unitIdr: 1000, unitPer: "second", maxSeconds: 15 });
    await sell("gambar", "kie/seedream-5-5", { kind: "image", unitIdr: 400 });
    await sell("suara", "kie/elevenlabs-v4", { kind: "audio", unitIdr: 900, unitPer: "1k" });
    await sell("lagu", "kie/suno-v6", { kind: "music", unitIdr: 1200 });
    await reports.adjustBalance(user.id, 10_000);
  });

  it("works with the real Kie adapters: job, song, picture and speech", async () => {
    const cores = [["videoCore", "handleVideoProxyCore"], ["imageGenerationCore", "handleImageGenerationCore"], ["ttsCore", "handleTtsCore"]];
    const real = {};
    for (const [file, name] of cores) real[name] = (await vi.importActual(`open-sse/handlers/${file}.js`))[name];
    const tasks = [];
    let state = "success";
    const json = (body) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    vi.stubGlobal("fetch", vi.fn(async (url, init) => {
      const u = String(url);
      if (u.endsWith("/createTask")) { tasks.push(JSON.parse(init.body)); return json({ code: 200, data: { taskId: `t${tasks.length}` } }); }
      if (u.includes("/recordInfo")) {
        const id = new URL(u).searchParams.get("taskId");
        const { model } = tasks[id.slice(1) - 1];
        const file = `https://files.test/${id}.mp3`;
        return json({ code: 200, data: { model, state, failMsg: "prompt rejected", resultJson: JSON.stringify({ resultUrls: [file] }) } });
      }
      return new Response("mp3", { headers: { "content-type": "audio/mpeg" } });
    }));
    try {
      answer = (o) => real[o.modelInfo ? "handleImageGenerationCore" : o.input !== undefined ? "handleTtsCore" : "handleVideoProxyCore"](o);
      const music = await video.handleVideoCreate(send("/v1/audio/music", { model: "lagu", prompt: "p" }), "generations");
      expect([music.status, (await music.json()).id]).toEqual([200, "t1"]);
      const song = await (await poll("/v1/audio/music", "t1")).json();
      expect([song.status, song.audio[0].url]).toEqual(["completed", "https://files.test/t1.mp3"]);
      expect(await balance()).toBe(8800 * M);

      await video.handleVideoCreate(send("/v1/videos/generations", { model: "film", prompt: "p", duration: 3 }), "generations");
      state = "fail";
      expect((await (await poll("/v1/videos", "t2")).json()).status).toBe("failed");
      expect(await balance()).toBe(8800 * M);
      expect(tasks[1].input).toMatchObject({ prompt: "p", duration: 3 });

      state = "success";
      const [picture, speech] = await Promise.all([
        image.handleImageGeneration(send("/v1/images/generations", { model: "gambar", prompt: "p", size: "1024x1024" })),
        tts.handleTts(send("/v1/audio/speech", { model: "suara", input: "halo" })),
      ]);
      expect([picture.status, speech.status, speech.headers.get("content-type")]).toEqual([200, 200, "audio/mp3"]);
      expect(await balance()).toBe(7500 * M);
    } finally {
      vi.unstubAllGlobals();
    }
  }, 20_000);

  it("charges seconds, forwards what it charged, and refunds exactly that on failure", async () => {
    answer = () => ok({ id: "v1", request_id: "v1", status: "queued" });
    const res = await video.handleVideoCreate(send("/v1/videos/generations", { model: "film", prompt: "p", duration: "8", resolution: "4k", image_url: "http://10.0.0.1/" }), "generations");
    expect(res.status).toBe(200);
    expect(calls.video[0]).toMatchObject({ provider: "kie" });
    expect(JSON.parse(calls.video[0].rawBody)).toEqual({ model: "wan-2-7", prompt: "p", duration: 8 });
    expect(await balance()).toBe(2000 * M);
    expect(db.get(`SELECT units, costMicro, model FROM storeUsage`)).toEqual({ units: 1, costMicro: 8000 * M, model: "film" });
    answer = () => ok({ id: "v1", status: "failed", error: { message: "Credits insufficient" } });
    const failed = await (await poll("/v1/videos", "v1")).json();
    expect(failed.error.message).not.toMatch(/credit/i);
    await poll("/v1/videos", "v1");
    expect(await balance()).toBe(10_000 * M);
    expect(spent()).toBe(0);
  });

  it("charges the default length when none is asked for", async () => {
    answer = () => ok({ id: "v2", status: "queued" });
    await video.handleVideoCreate(send("/v1/videos/generations", { model: "film", prompt: "p" }), "generations");
    expect(JSON.parse(calls.video[0].rawBody).duration).toBe(5);
    expect(await balance()).toBe(5000 * M);
  });

  it("refuses a length it cannot pay for, and one the model or the price does not allow", async () => {
    const create = (duration) => video.handleVideoCreate(send("/v1/videos/generations", { model: "film", prompt: "p", duration }), "generations").then((r) => r.status);
    expect(await create(11)).toBe(402); // one second is affordable, eleven are not
    for (const bad of [1, 16, 2.5, "abc", -5]) expect(await create(bad)).toBe(400);
    db.run(`UPDATE storePrices SET maxSeconds = 4 WHERE model = 'film'`);
    expect(await create(5)).toBe(400);
    expect(await create(undefined)).toBe(400); // the model's default is above the seller's limit
    expect(calls.video).toEqual([]);
    expect([await balance(), spent()]).toEqual([10_000 * M, 0]);
    db.run(`UPDATE users SET balanceMicro = 1500000000 WHERE id = ?`, [user.id]);
    expect(await create(2)).toBe(402); // the shortest clip costs Rp2.000
  });

  it("charges speech per started 1000 characters and routes it by the price row", async () => {
    answer = () => ({ success: true, response: new Response("mp3", { headers: { "content-type": "audio/mpeg" } }) });
    const res = await tts.handleTts(send("/v1/audio/speech", { model: "suara", input: `  ${"😀".repeat(1001)}  `, voice: "Sarah", speed: 9, instructions: "x" }));
    expect(res.status).toBe(200);
    expect(calls.tts[0]).toMatchObject({ provider: "kie", model: "elevenlabs-v4", input: "😀".repeat(1001), responseFormat: "mp3" });
    expect(calls.tts[0].options ?? {}).not.toHaveProperty("speed");
    expect(await balance()).toBe((10_000 - 1800) * M);
    for (const bad of [{ voice: "nobody" }, { response_format: "wav" }, { input: "a".repeat(5001) }, { input: " " }]) {
      expect((await tts.handleTts(send("/v1/audio/speech", { model: "suara", input: "halo", ...bad }))).status).toBe(400);
    }
    expect((await tts.handleTts(send("/v1/audio/speech?response_format=flac", { model: "suara", input: "halo" }))).status).toBe(400);
    expect(calls.tts).toHaveLength(1);
    expect(spent()).toBe(1);
  });

  it("refunds speech that fails or comes back empty, without locking the account for a customer's request", async () => {
    const say = () => tts.handleTts(send("/v1/audio/speech", { model: "suara", input: "halo" }));
    for (const bad of [() => ({ success: true, response: new Response("", { headers: { "content-type": "audio/mpeg" } }) }),
      () => ok({ code: 500, msg: "x" }), () => fail(400, "text rejected"), () => fail(502, "Kie gagal memproses: policy")]) {
      answer = bad;
      expect((await say()).status).toBeGreaterThanOrEqual(400);
    }
    expect(connection()).not.toContain("modelLock_");
    answer = () => fail(429, "kie rate limit");
    const res = await say();
    expect([res.status, (await res.json()).error.message]).toEqual([429, expect.not.stringMatching(/kie/i)]);
    expect(connection()).toContain("modelLock_elevenlabs-v4"); // that model only
    expect(connection()).not.toContain("modelLock___all");
    expect([await balance(), spent()]).toEqual([10_000 * M, 0]);
  });

  it("draws with the model behind the shop's name, at any shape Kie supports", async () => {
    answer = () => ok({ data: [{ url: "u" }] });
    const res = await image.handleImageGeneration(send("/v1/images/generations", { model: "gambar", prompt: "p", aspect_ratio: "21:9" }));
    expect(res.status).toBe(200);
    expect(calls.image[0]).toMatchObject({ modelInfo: { provider: "kie", model: "seedream-5-5" }, body: { model: "kie/seedream-5-5", aspect_ratio: "21:9" } });
    expect(await balance()).toBe(9600 * M);
    expect((await image.handleImageGeneration(send("/v1/images/generations", { model: "gambar", prompt: "p", size: "4096x2048" }))).status).toBe(200);
    expect((await image.handleImageGeneration(send("/v1/images/generations", { model: "gambar", prompt: "p", aspect_ratio: "7:1" }))).status).toBe(400);
    answer = () => fail(502, "boom");
    expect((await image.handleImageGeneration(send("/v1/images/generations", { model: "gambar", prompt: "p" }))).status).toBe(502);
    expect(await balance()).toBe(9200 * M);
  });

  it("sells music as a job only its buyer can poll, and refunds a failure once", async () => {
    answer = () => ok({ id: "m1", request_id: "m1", status: "queued" });
    expect((await video.handleVideoCreate(send("/v1/audio/music", { model: "lagu", prompt: "p", style: "jazz, slow", instrumental: true, max_mode: true }), "generations")).status).toBe(200);
    expect(JSON.parse(calls.video[0].rawBody)).toEqual({ model: "suno-v6", prompt: "p", style: "jazz, slow", instrumental: true });
    expect(await balance()).toBe(8800 * M);
    const other = await accounts.registerUser({ email: "lain@example.com", password: "rahasia-123" });
    const otherKey = (await accounts.createKey(other.id, "b")).key;
    expect((await poll("/v1/audio/music", "m1", otherKey)).status).toBe(404);
    expect(calls.video).toHaveLength(1);
    answer = () => ok({ id: "m1", status: "completed", audio: [] });
    await poll("/v1/audio/music", "m1");
    await poll("/v1/audio/music", "m1");
    expect([await balance(), spent()]).toEqual([10_000 * M, 0]);

    answer = () => ok({ id: "m2", status: "queued" });
    await video.handleVideoCreate(send("/v1/audio/music", { model: "lagu", prompt: "p" }), "generations");
    answer = () => ok({ id: "m2", status: "completed", audio: [{ url: "u" }] });
    await poll("/v1/audio/music", "m2");
    answer = () => ok({ id: "m2", status: "failed" });
    await poll("/v1/audio/music", "m2");
    expect(await balance()).toBe(8800 * M);
  });

  it("keeps a model on its own endpoint and never sends a refused request upstream", async () => {
    const status = async (path, model) => (await video.handleVideoCreate(send(path, { model, prompt: "p" }), "generations")).status;
    expect([await status("/v1/videos/generations", "lagu"), await status("/v1/audio/music", "film"), await status("/v1/videos/generations", "kie/wan-2-7")]).toEqual([400, 400, 403]);
    answer = () => fail(422, "prompt rejected");
    expect(await status("/v1/videos/generations", "film")).toBe(422);
    expect(connection()).not.toContain("modelLock_");
    expect(calls.video).toHaveLength(1);
    expect([await balance(), spent()]).toEqual([10_000 * M, 0]);
  });

  it("leaves an operator's request as it was", async () => {
    db.run(`INSERT INTO apiKeys(id, key, name, isActive, createdAt) VALUES('op', 'sk-op', 'hermes', 1, 'x')`);
    answer = () => ok({ id: "o1", status: "queued" });
    await video.handleVideoCreate(send("/v1/videos/generations", { model: "kie/wan-2-7", prompt: "p", duration: 99, extra: 1 }, "sk-op"), "generations");
    expect(JSON.parse(calls.video[0].rawBody)).toEqual({ model: "wan-2-7", prompt: "p", duration: 99, extra: 1 });
    expect(spent()).toBe(0);
  });
});

describe("kie price list", () => {
  const price = (modelDescription, usdPrice, creditUnit, interfaceType) => ({ modelDescription, usdPrice: String(usdPrice), creditUnit, interfaceType });
  const chat = (name, side, usd, unit = "per million tokens") => price(`${name}, chat, ${side}`, usd, unit, "chat");
  const PRICES = [
    chat("Claude-Opus-4-8", "Input", 2), chat("Claude-Opus-4-8", "Cache Writes", 2.5), chat("Claude-Opus-4-8", "Cached Input", 0.2), chat("Claude-Opus-4-8", "output", 10, "per 1M tokens"),
    chat("Gemini 3.1 Pro", "Input", 0.5), chat("Gemini 3.1 Pro", "Output", 3.5), chat("Unlisted 9", "Input", 1), chat("Unlisted 9", "Output", 1),
    price("seedream 5.5, Text to image, 1.5K", 0.02, "per image", "image"),
    price("wan 2.7 video, text-to-video, 720p", 0.08, "per second", "video"),
    price("Elevenlabs Text to Speech, v4", 0.05, "per 1000 characters", "music"),
    price("Suno, Generate Music", 0.06, "per request", "music"),
    price("kling 2.6, text-to-video, without audio-5.0s", 0.3, "per second", "video"), // unit changed: not sold
    price("something new, 1K", 0.01, "per image", "image"),
  ];
  let reseller, registry, saved, credits, broken, requests;
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

  beforeAll(async () => {
    reseller = await import("@/lib/store/reseller.js");
    registry = (await import("open-sse/providers/index.js")).PROVIDER_MODELS;
    saved = registry.kie;
  });
  beforeEach(async () => {
    registry.kie = [{ id: "claude-opus-4-8", name: "Claude Opus 4.8" }, { id: "gemini-3-1-pro", name: "Gemini 3.1 Pro" }, { id: "unpriced", name: "x" }];
    db.run(`DELETE FROM providerConnections`);
    db.run(`DELETE FROM providerNodes`);
    db.run(`DELETE FROM storePrices`);
    delete globalThis.__storeReseller?.refused;
    await dbIndex.createProviderConnection({ provider: "kie", authType: "apikey", name: "kie", apiKey: "kie-test" });
    await config.setStoreConfig({ sellKie: true, markupPct: 25 });
    [credits, broken, requests] = [2000, null, []];
    vi.stubGlobal("fetch", vi.fn(async (url, init) => {
      requests.push(url);
      if (url.includes("moyra")) {
        return broken === "moyra" ? json({}, 500) : json({ fx: { usd_idr: 16000 }, models: [{ id: "moy-1", name: "M", capabilities: ["chat"], pricing: { input: 1, output: 2 } }] });
      }
      if (url.includes("/jobs/recordInfo")) return json(url.endsWith("lost") ? { code: 404, msg: "gone" } : { code: 200, data: { state: url.endsWith("bad") ? "fail" : "generating" } });
      if (url.endsWith("/chat/completions")) return json({});
      if (url.endsWith("/chat/credit")) return json(broken === "credit" ? { code: 401, msg: "no" } : { code: 200, data: credits });
      const { pageNum } = JSON.parse(init.body);
      if (broken === "page" && pageNum === 3) return json({ code: 500, msg: "busy" });
      return json({ code: 200, data: { pages: 5, records: PRICES.filter((_, i) => i % 5 === pageNum - 1) } });
    }));
  });
  afterEach(() => vi.unstubAllGlobals());
  afterAll(() => { registry.kie = saved; });

  it("refunds a failed job nobody asked about, once", async () => {
    const at = new Date(Date.now() - 2 * 3600_000).toISOString();
    db.run(`UPDATE users SET balanceMicro = 0 WHERE id = ?`, [user.id]);
    for (const id of ["lost", "bad", "busy"]) {
      db.run(`INSERT INTO storeUsage(userId, keyId, model, units, costMicro, createdAt) VALUES(?, 'k', 'suno-v6', 1, 700, ?)`, [user.id, at]);
      db.run(`INSERT INTO storeJobs(id, userId, usageId, provider, createdAt) VALUES(?, ?, ?, 'kie', ?)`, [id, user.id, db.get(`SELECT last_insert_rowid() AS id`).id, at]);
    }
    await reseller.syncPrices();
    await reseller.syncPrices();
    expect(Number(db.get(`SELECT balanceMicro FROM users WHERE id = ?`, [user.id]).balanceMicro)).toBe(700);
    expect(db.all(`SELECT id FROM storeJobs WHERE settled = 0 AND provider = 'kie' AND createdAt = ?`, [at]).map((j) => j.id).sort()).toEqual(["busy", "lost"]);
  });

  it("lists chat and media at cost plus markup", async () => {
    await reseller.syncPrices();
    expect(rows().map((r) => r.model)).toEqual(["claude-opus-4-8", "elevenlabs-v4", "gemini-3-1-pro", "seedream-5-5", "suno-v6", "suno-v6-1", "suno-v6-1-wild", "suno-v6-mini", "suno-v6-wild", "wan-2-7"]);
    const by = Object.fromEntries(rows().map((r) => [r.model, r]));
    expect(by["claude-opus-4-8"]).toMatchObject({ kind: "text", upstream: "kie/claude-opus-4-8", costInputIdr: 40_000, inputIdr: 50_000, outputIdr: 200_000, balanceOnly: 1, auto: 1 });
    expect(by["wan-2-7"]).toMatchObject({ kind: "video", upstream: "kie/wan-2-7", unitIdr: 1600, unitPer: "second", maxSeconds: 15, costInputIdr: 1280, balanceOnly: 1, isActive: 1 });
    expect(by["seedream-5-5"]).toMatchObject({ kind: "image", unitIdr: 400, unitPer: "", maxSeconds: 0 });
    expect(by["elevenlabs-v4"]).toMatchObject({ kind: "audio", unitIdr: 1000, unitPer: "1k" });
    expect(by["suno-v6"]).toMatchObject({ kind: "music", unitIdr: 1200, unitPer: "" });
    expect(await reseller.resellerState()).toMatchObject({ rate: 16000, providers: { kie: { status: "ok", models: 10, creditUsd: 10 } } });
    const shown = (await reports.publicPrices()).find((p) => p.model === "wan-2-7");
    expect(Object.keys(shown).sort()).toEqual(["balanceOnly", "exampleRatio", "exampleSeconds", "inputIdr", "isFree", "kind", "label", "maxSeconds", "minIdr", "model", "outputIdr", "packInput", "packOutput", "unitIdr", "unitPer"]);
  });

  it("keeps a price set by hand but follows what the model costs", async () => {
    await reseller.syncPrices();
    db.run(`UPDATE storePrices SET auto = 0, inputIdr = 77, packInput = NULL, costInputIdr = 1 WHERE model = 'claude-opus-4-8'`);
    await reseller.syncPrices();
    expect(rows().find((r) => r.model === "claude-opus-4-8")).toMatchObject({ auto: 0, inputIdr: 77, costInputIdr: 40_000, packInput: 39.48 });
  });

  it("sells only media the credit covers, nothing when it is gone", async () => {
    credits = 40; // US$0.20: not five seconds of Wan (US$0.40)
    await reseller.syncPrices();
    expect(rows("isActive = 1").map((r) => r.model)).toContain("seedream-5-5");
    expect(rows("model = 'wan-2-7'")).toEqual([]);
    credits = 19;
    await reseller.syncPrices();
    expect(rows("isActive = 1")).toEqual([]);
    expect((await reseller.resellerState()).providers.kie).toMatchObject({ status: "empty", creditUsd: 0.095, models: 0 });
  });

  it("keeps the old prices when any part of the sync fails, and leaves the seller's rows alone", async () => {
    await reseller.syncPrices();
    await reports.savePrice({ model: "wan-2-7", kind: "video", unitIdr: 9999 }); // a form without unitPer or maxSeconds
    expect(rows("model = 'wan-2-7'")[0]).toMatchObject({ auto: 0, unitPer: "second", maxSeconds: 15, upstream: "kie/wan-2-7" });
    for (const part of ["page", "credit"]) {
      broken = part;
      await reseller.syncPrices();
      expect((await reseller.resellerState()).providers.kie.status).toBe("failed");
      expect(rows("isActive = 1")).toHaveLength(10);
    }
    broken = null;
    credits = 0;
    await reseller.syncPrices();
    expect(rows("isActive = 1").map((r) => [r.model, r.unitIdr])).toEqual([["wan-2-7", 9999]]);
    credits = 2000;
    await reseller.syncPrices();
    expect(rows("model = 'wan-2-7'")[0].unitIdr).toBe(9999);
    expect(rows("isActive = 1")).toHaveLength(10);
  });

  it("takes a source off sale when it is switched off, even while it fails", async () => {
    await dbIndex.createProviderNode({ type: "openai-compatible", name: "moyra", prefix: "moy", baseUrl: "https://moyra.ai.id/v1", apiType: "chat", id: "openai-compatible-chat-moy" });
    await dbIndex.createProviderConnection({ provider: "openai-compatible-chat-moy", authType: "apikey", name: "moy", apiKey: "m" });
    await config.setStoreConfig({ sellMoyra: true });
    await reseller.syncPrices();
    expect(rows("model = 'moy-1' AND isActive = 1")).toHaveLength(1);
    broken = "moyra";
    await reseller.syncPrices();
    expect(rows("model = 'moy-1' AND isActive = 1")).toHaveLength(1); // no answer: prices stay
    expect(rows("kind = 'video' AND isActive = 1")).toHaveLength(1); // the last rate still prices Kie
    await config.setStoreConfig({ sellMoyra: false });
    await reseller.syncPrices();
    expect(rows("model = 'moy-1' AND isActive = 1")).toEqual([]);
    broken = "page";
    await config.setStoreConfig({ sellKie: false });
    await reseller.syncPrices();
    expect(rows("isActive = 1")).toEqual([]);
  });

  it("keeps a hidden model hidden and current, and brings it back only when its source offers it", async () => {
    await reseller.syncPrices();
    const row = (m) => rows(`model = '${m}'`)[0];
    await reseller.setOnSale("suno-v6", false);
    await config.setStoreConfig({ markupPct: 50 });
    await reseller.syncPrices();
    expect(row("suno-v6")).toMatchObject({ isActive: 0, hidden: 1, auto: 1, unitIdr: 1440 });
    await reseller.setOnSale("suno-v6", true);
    expect(row("suno-v6")).toMatchObject({ isActive: 1, hidden: 0, unitIdr: 1440 });
    await reports.savePrice({ model: "suno-v6", kind: "music", unitIdr: 5 });
    await reseller.followSource("suno-v6");
    expect(row("suno-v6")).toMatchObject({ isActive: 1, auto: 1, unitIdr: 1440 });
    await reseller.setOnSale("suno-v6", false);
    await config.setStoreConfig({ sellKie: false });
    await expect(reseller.setOnSale("suno-v6", true)).rejects.toThrow("Nyalakan dulu sumbernya");
    expect(row("suno-v6").isActive).toBe(0);
    await expect(reseller.setOnSale("nope", true)).rejects.toThrow("tidak ditemukan");
  });

  it("writes down the Kie balance and works out the pace", async () => {
    const { creditHistory, kieCredit } = await import("@/lib/store/kieCredit.js");
    db.run(`DELETE FROM storeCredit`);
    const now = Date.parse("2026-12-29T05:00:00Z");
    const h = creditHistory([[10, "2026-12-25T05:00:00Z"], [8, "2026-12-27T18:00:00Z"], [28, "2026-12-28T01:00:00Z"], [26, "2026-12-29T04:00:00Z"]].map(([usd, at]) => ({ usd, at })), now);
    expect(h).toMatchObject({ usd: 26, perDay: 1, daysLeft: 26, topups: [{ usd: 20 }] });
    expect(h.days).toHaveLength(14);
    expect(h.days.filter((d) => d.usd)).toEqual([{ key: "2026-12-28", usd: 2 }, { key: "2026-12-29", usd: 2 }]); // Jakarta days
    for (const c of [2000, 2000, 2000, 1000]) { credits = c; await reseller.syncPrices(); }
    expect(db.all(`SELECT usd FROM storeCredit ORDER BY id`).map((r) => r.usd)).toEqual([10, 10, 5]);
    expect(await kieCredit()).toMatchObject({ connected: true, failed: false, usd: 5, perDay: 5 });
    db.run(`UPDATE storeCredit SET at = '2026-01-01T00:00:00Z' WHERE usd = 5`);
    broken = "credit";
    expect(await kieCredit()).toMatchObject({ failed: true, usd: 5 });
    expect(creditHistory([])).toMatchObject({ usd: null, daysLeft: null, topups: [] });
  });

  it("goes off sale when Kie says the credit is gone, without a sync for every refusal", async () => {
    await reseller.syncPrices();
    requests.length = 0;
    const asked = () => requests.filter((u) => u.endsWith("/chat/credit")).length;
    await reseller.noteRefusal("kie/wan-2-7", "[402]: Credits insufficient"); // credit is fine: one clip was too dear
    await reseller.noteRefusal("kie/wan-2-7", "[402]: Credits insufficient");
    expect(asked()).toBe(1);
    expect(rows("isActive = 1")).toHaveLength(10);
    delete globalThis.__storeReseller.refused;
    credits = 0;
    await reseller.noteRefusal("kie/wan-2-7", "Credits insufficient");
    expect(rows("isActive = 1")).toEqual([]);
  });

  it("runs on the hour when Kie is the only source", async () => {
    globalThis.__storeReseller.next = 0;
    await reseller.syncPricesIfDue();
    await globalThis.__storeReseller.running;
    expect(rows("isActive = 1")).toHaveLength(10);
  });

  it("validates units and keeps packages to what they can pay for", async () => {
    for (const bad of [{ kind: "image", unitPer: "second" }, { kind: "video", unitPer: "1k", maxSeconds: 5 }, { kind: "audio", unitPer: "second" },
      { kind: "music", unitPer: "second" }, { kind: "video", maxSeconds: 61 }, { kind: "video" }, { kind: "film" }]) {
      await expect(reports.savePrice({ model: "x", unitIdr: 1, ...bad })).rejects.toMatchObject({ status: 400 });
    }
    for (const kind of ["audio", "music"]) await expect(reports.savePackage({ name: "x", kind, priceIdr: 1, tokenQuota: 1, durationDays: 1 })).rejects.toMatchObject({ status: 400 });
  });
});

describe("package tokens per model", () => {
  const RATE = 18_000;
  const own = [["murah", 0.05, 0.2], ["mahal", 1.4, 4.4], ["output-mahal", 0.01, 15]].map(([id, input, output]) => ({ id, upstream: `own/${id}`, input: input * RATE, output: output * RATE }));

  it("never costs the seller more than the package tokens are worth", async () => {
    const { buildRows } = await import("@/lib/store/reseller.js");
    const { packageCostIdr, packageTokens, modelTokens } = await import("@/lib/store/catalog.js");
    const resold = [{ id: "titipan", upstream: "kie/titipan", label: "", input: 2 * RATE, output: 9 * RATE, min: 100 }];
    const rows = buildRows(resold, own, 25, RATE);
    expect(rows).toHaveLength(4);
    for (const r of rows) {
      const share = r.balanceOnly ? 1 : 1 / 3; // what a dollar of list price really costs
      for (const [input, output] of [[1e6, 0], [0, 1e6], [3e6, 1e6], [1, 1]]) {
        const cost = ((r.costInputIdr - 1) * input + (r.costOutputIdr - 1) * output) / 1e6 * share;
        expect(packageCostIdr(packageTokens(r, input, output), RATE)).toBeGreaterThanOrEqual(cost);
      }
    }
    const [cheap, dear] = ["murah", "mahal"].map((m) => rows.find((r) => r.model === m));
    expect(dear).toMatchObject({ packInput: 7.37, packOutput: 23.16 });
    expect(modelTokens(cheap, 25e6)).toBeGreaterThan(10 * modelTokens(dear, 25e6));
    // A request that is billed at a minimum uses at least that much of the package.
    const kie = rows.find((r) => r.model === "titipan");
    expect(packageCostIdr(packageTokens(kie, 1, 1), RATE)).toBeGreaterThanOrEqual(100);
    // No exchange rate or no known cost: go by the price instead of 1:1.
    expect(buildRows([], own, 25)[0].packInput).toBeUndefined();
    expect(packageTokens({ inputIdr: 20_000, outputIdr: 60_000 }, 1, 1)).toBe(80);
  });

  it("shows a readable name for a model without a label", async () => {
    const { modelName } = await import("@/lib/store/catalog.js");
    const names = { "glm-5-4": "GLM 5.4", "deepseek-v4-1-flash-1017": "DeepSeek V4.1 Flash 1017", "deepseek-v4-pro-0813": "DeepSeek V4 Pro 0813", "gpt-oss-20b": "GPT OSS 20B", "kimi-k2-7-code": "Kimi K2.7 Code", "occ/beam": "Beam", "gpt-4o-mini": "GPT 4o Mini", "o3-pro": "o3 Pro" };
    for (const [model, name] of Object.entries(names)) expect(modelName({ model, label: model.includes("glm") ? model : "" })).toBe(name);
    expect(modelName({ model: "x-1", label: "Pilihan toko" })).toBe("Pilihan toko");
  });

  it("counts what a customer has left in tokens of each model", async () => {
    const { tokensLeft } = await import("@/lib/store/catalog.js");
    const model = { model: "m", kind: "text", inputIdr: 1000, outputIdr: 5000, minIdr: 0, packInput: 2, packOutput: 6 }; // 3:1 → ×3, Rp2.000 per 1M
    const sub = { usable: true, kind: "text", tokenQuota: 30e6, tokensUsed: 6e6, weeklyQuota: 0, weekUsed: 0, allowedModels: [] };
    expect(tokensLeft(model, [sub], 5000)).toEqual({ pack: 8e6, balance: 2.5e6 });
    expect(tokensLeft(model, [{ ...sub, weeklyQuota: 5e6, weekUsed: 2e6 }], 0)).toEqual({ pack: 1e6, balance: 0 });
    // Ended, used up, for pictures, or for another model: not usable here.
    for (const other of [{ usable: false }, { tokensUsed: 31e6 }, { kind: "image" }, { allowedModels: ["lain"] }]) expect(tokensLeft(model, [{ ...sub, ...other }], -5).pack).toBe(0);
    expect(tokensLeft({ ...model, balanceOnly: true, minIdr: 100 }, [sub], 99)).toEqual({ pack: 0, balance: 0 });
  });

  it("deducts and holds the weighted amount, and charges the rest to the balance", async () => {
    db.run(`UPDATE storePrices SET packInput = 2, packOutput = 5 WHERE model = 'smart'`);
    await orders.confirmOrder((await orders.createOrder(user.id, { kind: "package", packageId: pkgId })).id); // 1000 package tokens
    const held = await billing.holdText({ userId: user.id, model: "smart", input: 250, output: 5000 });
    expect(held.maxOutput).toBe(1024); // 500 left / 5 = 100, never capped below the minimum
    held.release();
    // A dear model: the answer is cut where the overshoot is still forgiven.
    db.run(`UPDATE storePrices SET packOutput = 100 WHERE model = 'smart'`);
    const dear = await billing.holdText({ userId: user.id, model: "smart", input: 10, output: 5000 });
    expect(dear.maxOutput * 100 - 980).toBeLessThan(20_000);
    dear.release();
    db.run(`UPDATE storePrices SET packOutput = 5 WHERE model = 'smart'`);
    const used = () => db.get(`SELECT tokensUsed FROM subscriptions WHERE userId = ? AND packageId = ?`, [user.id, pkgId]).tokensUsed;
    const charge = (promptTokens, completionTokens) => billing.chargeStoreUsage(db, { apiKey: key, model: "smart", promptTokens, completionTokens, at: new Date().toISOString() });
    charge(100, 60);
    expect(used()).toBe(500);
    await reports.adjustBalance(user.id, 100);
    const before = db.get(`SELECT balanceMicro FROM users WHERE id = ?`, [user.id]).balanceMicro;
    charge(250, 100); // needs 1000, half is left: half of 250 × 1000 + 100 × 3000
    expect(used()).toBe(1000);
    expect(before - db.get(`SELECT balanceMicro FROM users WHERE id = ?`, [user.id]).balanceMicro).toBe(275_000);
    expect(db.get(`SELECT packageTokens FROM storeUsage ORDER BY id DESC LIMIT 1`).packageTokens).toBe(500);
  });
});
