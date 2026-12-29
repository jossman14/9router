// What a store customer may call and how each request is paid for.
// Order of payment: free model → package tokens (soonest expiry first) → balance.
// Text is charged after the answer, by tokens. Media (images, video, speech, music)
// is reserved before the request and given back if it fails.
// No imports from the usage repo: it imports this file.
import crypto from "node:crypto";
import { mediaModel } from "open-sse/providers/kie/index.js";
import { getAdapter } from "../db/driver.js";
import { covers, packageTokens, packRates } from "./catalog.js";
import { getStoreConfig } from "./config.js";

export const MICRO = 1_000_000;
const WEEK_MS = 7 * 86_400_000;
const FORGIVEN_OVERSHOOT_TOKENS = 20_000;

const parseModels = (json) => {
  try { const a = JSON.parse(json || "[]"); return Array.isArray(a) ? a : []; } catch { return []; }
};

/**
 * Running packages of a customer, soonest expiry first. `available` is what can be
 * used right now (0 = this week's share is gone). Sync: runs inside the usage transaction.
 */
export function activeSubs(db, userId, now = new Date().toISOString()) {
  return db.all(
    `SELECT * FROM subscriptions WHERE userId = ? AND status = 'active' AND tokensUsed < tokenQuota
       AND (expiresAt IS NULL OR expiresAt > ?) ORDER BY COALESCE(expiresAt, '9999') ASC, createdAt ASC`,
    [userId, now]
  ).map((s) => {
    const start = Date.parse(s.startedAt);
    const week = Math.max(0, Math.floor((Date.parse(now) - start) / WEEK_MS));
    const weekUsed = s.weekIndex === week ? s.weekUsed : 0;
    const left = s.tokenQuota - s.tokensUsed;
    return {
      ...s, models: parseModels(s.allowedModels), weekIndex: week, weekUsed,
      weekResetsAt: s.weeklyQuota > 0 ? new Date(start + (week + 1) * WEEK_MS).toISOString() : null,
      available: s.weeklyQuota > 0 ? Math.max(0, Math.min(left, s.weeklyQuota - weekUsed)) : left,
    };
  });
}

function spend(db, sub, amount, at) {
  db.run(`UPDATE subscriptions SET tokensUsed = tokensUsed + ?, weekIndex = ?, weekUsed = ?, updatedAt = ? WHERE id = ?`,
    [amount, sub.weekIndex, sub.weekUsed + amount, at, sub.id]);
}

// A package pays per result, so never for a model sold by the second or by length.
const paysFor = (price, kind) => (sub) => sub.kind === kind && !price.unitPer && covers(sub.models, price);

/** Start of the current day in Jakarta (UTC+7), as a UTC ISO string. */
export function jakartaDayStart(now = Date.now()) {
  const offset = 7 * 3600_000;
  const day = 86_400_000;
  return new Date(Math.floor((now + offset) / day) * day - offset).toISOString();
}

const ENDPOINTS = {
  text: "/v1/chat/completions", image: "/v1/images/generations", video: "/v1/videos/generations",
  audio: "/v1/audio/speech", music: "/v1/audio/music",
};

/** The fewest units a request for a media model can be billed as. */
function minQuantity({ unitPer, upstream, model }) {
  const route = upstream || model;
  const seconds = unitPer === "second" && route.startsWith("kie/") ? mediaModel(route.slice(4))?.seconds : null;
  return seconds ? seconds.min ?? Math.min(...seconds.values) : 1;
}
const wib = (iso) => `${new Date(iso).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })} WIB`;

export async function getStoreAllowance(userId) {
  const db = await getAdapter();
  const user = db.get(`SELECT isActive, balanceMicro FROM users WHERE id = ?`, [userId]);
  const models = user?.isActive ? db.all(`SELECT * FROM storePrices WHERE isActive = 1 ORDER BY sortOrder, model`) : [];
  const deny = (status, code, message) => ({ ok: false, status, code, message });
  const { freeDailyRequests } = await getStoreConfig();

  return {
    models,
    check(requested, kind = "text") {
      if (!user?.isActive) return deny(403, "account_disabled", "Akun ini dinonaktifkan. Hubungi admin.");
      const price = models.find((m) => m.model === requested);
      if (!price) return deny(403, "model_not_available", `Model "${requested}" tidak ada di daftar model.`);
      if (price.kind !== kind) return deny(400, "wrong_endpoint", `Model "${requested}" dipakai lewat ${ENDPOINTS[price.kind]}.`);
      if (price.isFree) {
        const used = db.get(
          `SELECT COUNT(*) AS n FROM storeUsage u JOIN storePrices p ON p.model = u.model
            WHERE u.userId = ? AND u.createdAt >= ? AND p.isFree = 1`, [userId, jakartaDayStart()]).n;
        return used < freeDailyRequests ? { ok: true }
          : deny(429, "free_limit", `Jatah gratis ${freeDailyRequests} permintaan hari ini sudah habis.`);
      }
      const subs = activeSubs(db, userId).filter(paysFor(price, kind));
      if (subs.some((s) => s.available > 0)) return { ok: true };
      // An unpriced model is only usable through a package.
      if (kind === "text" ? Number(user.balanceMicro) > 0 && Number(user.balanceMicro) >= price.minIdr * MICRO && price.inputIdr + price.outputIdr > 0
        : price.unitIdr > 0 && Number(user.balanceMicro) >= price.unitIdr * minQuantity(price) * MICRO) return { ok: true };
      const next = subs.filter((s) => !s.expiresAt || s.weekResetsAt < s.expiresAt).map((s) => s.weekResetsAt).sort()[0];
      if (next) {
        return deny(429, "weekly_limit", `Kuota minggu ini sudah habis. Terisi lagi ${wib(next)}, atau isi saldo untuk lanjut sekarang.`);
      }
      return deny(402, "insufficient_balance", "Token paket atau saldo tidak cukup. Isi ulang di halaman /beli.");
    },
  };
}

// Text requests still running, per customer. In memory: one process serves all customer
// keys (multicore mode refuses them), and a restart ends the requests too.
const holds = (globalThis.__storeHolds ??= new Map()); // userId → Map(id → hold)
const HOLD_MS = 15 * 60_000;
const DEFAULT_OUTPUT_TOKENS = 8192;
const MAX_HELD_OUTPUT_TOKENS = 32_000;
const MIN_OUTPUT_TOKENS = 1024;
// Tried: these answer at full length whatever output limit is sent, so the balance must cover a long answer first.
const IGNORES_LIMIT = /^kie\/(gpt|grok|kimi|deepseek)-/;
const UNLIMITED_OUTPUT_TOKENS = 16_384;

/**
 * Set aside what a text request is expected to cost, on top of the customer's requests
 * that are still running. `maxOutput` is what they can afford (null = no need to cap).
 * The real charge still follows from the reported tokens.
 */
export async function holdText({ userId, model, input, output }) {
  const db = await getAdapter();
  const price = db.get(`SELECT * FROM storePrices WHERE model = ?`, [model]);
  if (!price || price.isFree) return { ok: true, maxOutput: null, release() {} };
  const mine = holds.get(userId) || new Map();
  for (const [id, h] of mine) if (h.until < Date.now()) mine.delete(id);

  let tokens = activeSubs(db, userId).filter(paysFor(price, "text")).reduce((n, s) => n + s.available, 0);
  let micro = Math.max(0, Number(db.get(`SELECT balanceMicro FROM users WHERE id = ?`, [userId])?.balanceMicro) || 0);
  const take = (count, rate, packRate) => {
    const need = count * packRate; // in package tokens
    if (need > tokens) micro -= count * rate * ((need - tokens) / need);
    tokens = Math.max(0, tokens - need);
  };
  for (const h of mine.values()) {
    const before = micro;
    take(h.input, h.inputIdr, h.packInput);
    take(h.output, h.outputIdr, h.packOutput);
    if (h.minMicro) micro = Math.min(micro, before - h.minMicro);
  }
  // An unpriced model is paid by packages only.
  if (price.inputIdr + price.outputIdr <= 0) micro = 0;
  if (tokens <= 0 && micro < price.minIdr * MICRO) return { ok: false };
  const [packInput, packOutput] = packRates(price);
  take(input, price.inputIdr, packInput);
  const affordable = micro < 0 ? 0 : Math.floor(tokens / packOutput) + (price.outputIdr > 0 ? Math.floor(micro / price.outputIdr) : micro > 0 ? MAX_HELD_OUTPUT_TOKENS : 0);
  const unlimited = IGNORES_LIMIT.test(price.upstream || model);
  if (micro < 0 || affordable < (unlimited ? UNLIMITED_OUTPUT_TOKENS : 1)) return { ok: false };

  const wanted = unlimited ? Math.max(output || 0, UNLIMITED_OUTPUT_TOKENS) : output || DEFAULT_OUTPUT_TOKENS;
  // Without a balance the overshoot must stay within what is forgiven, or a package customer ends up in debt.
  const least = micro > 0 ? MIN_OUTPUT_TOKENS : Math.min(MIN_OUTPUT_TOKENS, affordable + Math.floor((FORGIVEN_OVERSHOOT_TOKENS * 0.9) / packOutput));
  const maxOutput = affordable < (output || MAX_HELD_OUTPUT_TOKENS) ? Math.max(least, affordable) : null;
  const id = crypto.randomUUID();
  mine.set(id, { input, output: Math.min(wanted, maxOutput ?? wanted, MAX_HELD_OUTPUT_TOKENS), inputIdr: price.inputIdr, outputIdr: price.outputIdr, packInput, packOutput, minMicro: price.minIdr * MICRO, until: Date.now() + HOLD_MS });
  holds.set(userId, mine);
  return { ok: true, maxOutput, release() { mine.delete(id); if (!mine.size && holds.get(userId) === mine) holds.delete(userId); } };
}

/**
 * Charge one finished request. Synchronous and called inside saveRequestUsage's
 * transaction. No-op for keys that were not sold to a customer.
 * holdText estimated this cost beforehand; if the real one is higher, the debt stays
 * on the balance and blocks the next request.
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
    price = db.get(`SELECT * FROM storePrices WHERE kind = 'text' ORDER BY inputIdr + outputIdr DESC LIMIT 1`) || { inputIdr: 0, outputIdr: 0 };
  }

  const need = packageTokens(price, promptTokens, completionTokens);
  let left = need; // package tokens still to be paid
  let costMicro = 0;
  if (!price.isFree) {
    const subs = activeSubs(db, key.ownerId, at).filter(paysFor(price, "text"));
    for (const s of subs) {
      if (left <= 0) break;
      const take = Math.min(left, s.available);
      if (take > 0) spend(db, s, take, at);
      left -= take;
    }
    if (left > 0) {
      // Rp per 1M tokens × tokens = micro-rupiah, exactly. Split by the unpaid share.
      const full = promptTokens * price.inputIdr + completionTokens * price.outputIdr;
      costMicro = Math.max(Math.round((full * left) / need), left === need ? (price.minIdr || 0) * MICRO : 0);
      const balance = Number(db.get(`SELECT balanceMicro FROM users WHERE id = ?`, [key.ownerId])?.balanceMicro) || 0;
      // The last request of a package may overshoot it a little; do not put a package-only customer in debt for that.
      if (subs.length && balance <= 0 && left <= FORGIVEN_OVERSHOOT_TOKENS) costMicro = 0;
      if (costMicro > 0) db.run(`UPDATE users SET balanceMicro = balanceMicro - ? WHERE id = ?`, [costMicro, key.ownerId]);
    }
  }
  db.run(
    `INSERT INTO storeUsage(userId, keyId, model, promptTokens, completionTokens, packageTokens, costMicro, createdAt) VALUES(?, ?, ?, ?, ?, ?, ?, ?)`,
    [key.ownerId, key.id, price.model || model || "unknown", promptTokens, completionTokens, price.isFree ? 0 : need - left, costMicro, at]
  );
}

/**
 * Pay for one media result up front. `quantity` is what a balance pays for (seconds,
 * thousands of characters, or 1); a package pays one unit per result.
 * Returns the usage id, or null when nothing covers it.
 */
export async function reserveMedia({ userId, keyId, model, kind, quantity = 1 }) {
  if (!Number.isSafeInteger(quantity) || quantity < 1) return null;
  const db = await getAdapter();
  return db.transaction(() => {
    const at = new Date().toISOString();
    const price = db.get(`SELECT * FROM storePrices WHERE model = ? AND kind = ? AND isActive = 1`, [model, kind]);
    if (!price) return null;
    const sub = activeSubs(db, userId, at).find((s) => paysFor(price, kind)(s) && s.available > 0);
    const costMicro = sub ? 0 : price.unitIdr * quantity * MICRO;
    if (sub) spend(db, sub, 1, at);
    else if (!costMicro || db.run(`UPDATE users SET balanceMicro = balanceMicro - ? WHERE id = ? AND balanceMicro >= ?`, [costMicro, userId, costMicro]).changes !== 1) return null;
    db.run(`INSERT INTO storeUsage(userId, keyId, model, units, subId, costMicro, createdAt) VALUES(?, ?, ?, 1, ?, ?, ?)`, [userId, keyId, model, sub?.id || null, costMicro, at]);
    return Number(db.get(`SELECT last_insert_rowid() AS id`).id);
  });
}

/** Undo a reservation. Deleting the row is what makes a second call do nothing. */
export async function refundMedia(usageId) {
  const db = await getAdapter();
  db.transaction(() => {
    const row = db.get(`SELECT * FROM storeUsage WHERE id = ? AND units > 0`, [usageId]);
    if (!row || db.run(`DELETE FROM storeUsage WHERE id = ?`, [usageId]).changes !== 1) return;
    if (row.costMicro) db.run(`UPDATE users SET balanceMicro = balanceMicro + ? WHERE id = ?`, [row.costMicro, row.userId]);
    if (row.subId) {
      const sub = db.get(`SELECT startedAt, weekIndex FROM subscriptions WHERE id = ?`, [row.subId]);
      const sameWeek = sub && Math.floor((Date.parse(row.createdAt) - Date.parse(sub.startedAt)) / WEEK_MS) === sub.weekIndex;
      db.run(`UPDATE subscriptions SET tokensUsed = MAX(0, tokensUsed - 1), weekUsed = MAX(0, weekUsed - ?) WHERE id = ?`, [sameWeek ? 1 : 0, row.subId]);
    }
  });
}

export async function saveVideoJob({ id, userId, usageId, provider, connectionId }) {
  const db = await getAdapter();
  db.run(`INSERT OR IGNORE INTO storeJobs(id, userId, usageId, provider, connectionId, createdAt) VALUES(?, ?, ?, ?, ?, ?)`,
    [String(id), userId, usageId, provider, connectionId || null, new Date().toISOString()]);
}

export async function getVideoJob(userId, id) {
  const db = await getAdapter();
  return db.get(`SELECT * FROM storeJobs WHERE id = ? AND userId = ?`, [String(id), userId]) || null;
}

/** First final status wins: a job that delivered a video cannot be refunded when it later expires upstream. */
export async function settleVideoJob(job, failed) {
  const db = await getAdapter();
  if (db.run(`UPDATE storeJobs SET settled = 1 WHERE id = ? AND settled = 0`, [job.id]).changes === 1 && failed) await refundMedia(job.usageId);
}

/** The only way a balance changes outside metered usage. Throws on a repeated (kind, refId). */
export function postLedger(db, { userId, kind, refId, amountMicro, note = "" }) {
  db.run(
    `INSERT INTO storeLedger(id, userId, kind, refId, amountMicro, note, createdAt) VALUES(?, ?, ?, ?, ?, ?, ?)`,
    [crypto.randomUUID(), userId, kind, refId, amountMicro, String(note).slice(0, 200), new Date().toISOString()]
  );
  if (amountMicro) db.run(`UPDATE users SET balanceMicro = balanceMicro + ? WHERE id = ?`, [amountMicro, userId]);
}
