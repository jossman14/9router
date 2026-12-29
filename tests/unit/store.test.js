import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "store-test-"));
process.env.DATA_DIR = dir;
process.env.JWT_SECRET = "store-test-secret";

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
  for (const t of ["users", "apiKeys", "packages", "subscriptions", "orders", "storeLedger", "storePrices", "storeUsage", "storeCodes", "usageHistory"]) db.run(`DELETE FROM ${t}`);
  db.run(`DELETE FROM kv WHERE scope = 'store'`);
  await config.setStoreConfig({ payInstructions: "BCA 123" });
  user = await accounts.registerUser({ email: `u${++n}@example.com`, password: "rahasia-123" });
  key = (await accounts.createKey(user.id, "a")).key;
  await reports.savePrice({ model: "smart", inputIdr: 1000, outputIdr: 3000 });
  await reports.savePrice({ model: "gratis", isFree: true });
  pkgId = await reports.savePackage({ name: "Hemat", priceIdr: 10000, tokenQuota: 1000, durationDays: 30 });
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
    for (const p of ["/v1/images/generations", "/v1/audio/speech", "/v1/search", "/v1/web/fetch", "/v1beta/models", "/v1beta/models/smart:generateContent", "/v1/systemone"]) expect(await gate("smart", p)).toBe(403);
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
    expect((await accounts.loginUser(user.email.toUpperCase(), "baru-12345")).id).toBe(user.id);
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
