// What a store customer may call and how each request is paid for.
// Order of payment: free model → package tokens (soonest expiry first) → balance.
// No imports from the usage repo: it imports this file.
import { getAdapter } from "../db/driver.js";
import { getStoreConfig } from "./config.js";

export const MICRO = 1_000_000;
const FORGIVEN_OVERSHOOT_TOKENS = 20_000;

const parseModels = (json) => {
  try { const a = JSON.parse(json || "[]"); return Array.isArray(a) ? a : []; } catch { return []; }
};

/** Usable packages of a customer, soonest expiry first. Sync: runs inside the usage transaction. */
export function activeSubs(db, userId, now = new Date().toISOString()) {
  return db.all(
    `SELECT * FROM subscriptions WHERE userId = ? AND status = 'active' AND tokensUsed < tokenQuota
       AND (expiresAt IS NULL OR expiresAt > ?) ORDER BY COALESCE(expiresAt, '9999') ASC, createdAt ASC`,
    [userId, now]
  ).map((s) => ({ ...s, models: parseModels(s.allowedModels) }));
}

const covers = (sub, model) => sub.models.length === 0 || sub.models.includes(model);

/** Start of the current day in Jakarta (UTC+7), as a UTC ISO string. */
export function jakartaDayStart(now = Date.now()) {
  const offset = 7 * 3600_000;
  const day = 86_400_000;
  return new Date(Math.floor((now + offset) / day) * day - offset).toISOString();
}

export async function getStoreAllowance(userId) {
  const db = await getAdapter();
  const user = db.get(`SELECT isActive, balanceMicro FROM users WHERE id = ?`, [userId]);
  const models = user?.isActive ? db.all(`SELECT * FROM storePrices WHERE isActive = 1 ORDER BY sortOrder, model`) : [];
  const deny = (status, code, message) => ({ ok: false, status, code, message });
  const { freeDailyRequests } = await getStoreConfig();

  return {
    models,
    check(requested) {
      if (!user?.isActive) return deny(403, "account_disabled", "Akun ini dinonaktifkan. Hubungi admin.");
      const price = models.find((m) => m.model === requested);
      if (!price) return deny(403, "model_not_available", `Model "${requested}" tidak ada di katalog.`);
      if (price.isFree) {
        const used = db.get(
          `SELECT COUNT(*) AS n FROM storeUsage u JOIN storePrices p ON p.model = u.model
            WHERE u.userId = ? AND u.createdAt >= ? AND p.isFree = 1`, [userId, jakartaDayStart()]).n;
        return used < freeDailyRequests ? { ok: true }
          : deny(429, "free_limit", `Jatah gratis ${freeDailyRequests} permintaan hari ini sudah habis.`);
      }
      if (activeSubs(db, userId).some((s) => covers(s, requested))) return { ok: true };
      // An unpriced model is only usable through a package.
      if (Number(user.balanceMicro) > 0 && price.inputIdr + price.outputIdr > 0) return { ok: true };
      return deny(402, "insufficient_balance", "Token paket atau saldo tidak cukup. Isi ulang di halaman /beli.");
    },
  };
}

/**
 * Charge one finished request. Synchronous and called inside saveRequestUsage's
 * transaction. No-op for keys that were not sold to a customer.
 * ponytail: the gate checks before and this charges after, so parallel requests can
 * overrun by what they were already running; the debt stays on the balance and blocks
 * the next request. Reserve up front if that overrun ever costs real money.
 */
export function chargeStoreUsage(db, { apiKey, model, promptTokens, completionTokens, at }) {
  if (!apiKey) return;
  const key = db.get(`SELECT id, ownerId FROM apiKeys WHERE key = ?`, [apiKey]);
  if (!key?.ownerId) return;
  const total = promptTokens + completionTokens;
  if (total <= 0) return;

  let price = db.get(`SELECT * FROM storePrices WHERE model = ?`, [model || ""]);
  if (!price) {
    // The gate only lets listed models through, so this means the row was deleted
    // mid-request. Charge the dearest listed rate rather than give it away.
    console.error(`[store] no price for "${model}", charging the highest listed price`);
    price = db.get(`SELECT * FROM storePrices ORDER BY inputIdr + outputIdr DESC LIMIT 1`) || { inputIdr: 0, outputIdr: 0 };
  }

  let left = total;
  let costMicro = 0;
  if (!price.isFree) {
    const subs = activeSubs(db, key.ownerId, at).filter((s) => covers(s, model));
    for (const s of subs) {
      if (left <= 0) break;
      const take = Math.min(left, s.tokenQuota - s.tokensUsed);
      db.run(`UPDATE subscriptions SET tokensUsed = tokensUsed + ?, updatedAt = ? WHERE id = ?`, [take, at, s.id]);
      left -= take;
    }
    if (left > 0) {
      // Rp per 1M tokens × tokens = micro-rupiah, exactly. Split by the unpaid share.
      const full = promptTokens * price.inputIdr + completionTokens * price.outputIdr;
      costMicro = Math.round((full * left) / total);
      const balance = Number(db.get(`SELECT balanceMicro FROM users WHERE id = ?`, [key.ownerId])?.balanceMicro) || 0;
      // The last request of a package may overshoot it a little; do not put a package-only customer in debt for that.
      if (subs.length && balance <= 0 && left <= FORGIVEN_OVERSHOOT_TOKENS) costMicro = 0;
      if (costMicro > 0) db.run(`UPDATE users SET balanceMicro = balanceMicro - ? WHERE id = ?`, [costMicro, key.ownerId]);
    }
  }
  db.run(
    `INSERT INTO storeUsage(userId, keyId, model, promptTokens, completionTokens, packageTokens, costMicro, createdAt) VALUES(?, ?, ?, ?, ?, ?, ?, ?)`,
    [key.ownerId, key.id, price.model || model || "unknown", promptTokens, completionTokens, price.isFree ? 0 : total - left, costMicro, at]
  );
}

/** The only way a balance changes outside metered usage. Throws on a repeated (kind, refId). */
export function postLedger(db, { userId, kind, refId, amountMicro, note = "" }) {
  db.run(
    `INSERT INTO storeLedger(id, userId, kind, refId, amountMicro, note, createdAt) VALUES(?, ?, ?, ?, ?, ?, ?)`,
    [crypto.randomUUID(), userId, kind, refId, amountMicro, String(note).slice(0, 200), new Date().toISOString()]
  );
  if (amountMicro) db.run(`UPDATE users SET balanceMicro = balanceMicro + ? WHERE id = ?`, [amountMicro, userId]);
}
