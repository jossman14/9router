// Read models for the customer area plus the admin's own writes (prices, packages, balance).
import { mediaModel } from "open-sse/providers/kie/index.js";
import crypto from "node:crypto";
import { getAdapter } from "../db/driver.js";
import { activeSubs, jakartaDayStart, MICRO, postLedger } from "./billing.js";
import { KINDS, StoreError } from "./config.js";

const nowIso = () => new Date().toISOString();
const UNIT_PER = { video: "second", music: "second", audio: "1k" }; // besides "" (per result)
const PACKAGE_KINDS = ["text", "image", "video"]; // speech and music are paid from the balance

function int(value, min, max, label) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new StoreError(`${label} harus bilangan bulat ${min.toLocaleString("id-ID")}–${max.toLocaleString("id-ID")}`);
  return n;
}

function kindOf(value) {
  if (!KINDS.includes(value)) throw new StoreError("Jenis harus teks, gambar, video, suara, atau musik");
  return value;
}

export async function listPrices({ all = false } = {}) {
  const db = await getAdapter();
  return db.all(`SELECT * FROM storePrices ${all ? "" : "WHERE isActive = 1"} ORDER BY sortOrder, balanceOnly, model`)
    .map((p) => ({ ...p, isFree: !!p.isFree, isActive: !!p.isActive, balanceOnly: !!p.balanceOnly, auto: !!p.auto, hidden: !!p.hidden }));
}

/** The price list as anyone may see it: no cost, no provider. */
/** A ratio and length the model accepts, for the code samples. */
function example({ kind, maxSeconds, upstream }) {
  const entry = upstream?.startsWith("kie/") ? mediaModel(upstream.slice(4)) : null;
  if (!entry) return { exampleSeconds: maxSeconds || null, exampleRatio: kind === "video" ? "16:9" : kind === "image" ? "1:1" : null };
  const ratios = Object.keys(entry.ratio?.values || {});
  return { exampleSeconds: entry.seconds?.default ?? null, exampleRatio: ["16:9", "1:1"].find((r) => ratios.includes(r)) || null };
}

export const publicPrices = async () => (await listPrices()).map((p) => {
  const { model, label, kind, inputIdr, outputIdr, minIdr, unitIdr, unitPer, maxSeconds, isFree, balanceOnly, packInput, packOutput } = p;
  return { model, label, kind, inputIdr, outputIdr, minIdr, unitIdr, unitPer: unitPer || "", maxSeconds, isFree, balanceOnly, packInput, packOutput, ...example(p) };
});

export async function savePrice({ model, label, inputIdr, outputIdr, isFree, isActive = true, sortOrder = 0, kind = "text", unitIdr = 0, unitPer, maxSeconds }) {
  const media = kindOf(kind) !== "text";
  const id = String(model || "").trim();
  if (!id || id.length > 120) throw new StoreError("Nama model wajib diisi");
  const db = await getAdapter();
  const old = db.get(`SELECT kind, unitPer, maxSeconds, upstream FROM storePrices WHERE model = ?`, [id]);
  const same = old?.kind === kind ? old : null;
  // A form that leaves these out must not turn a per-second price into a per-video one.
  const per = media ? String(unitPer ?? same?.unitPer ?? "") : "";
  if (per && per !== UNIT_PER[kind]) throw new StoreError("Satuan harga tidak cocok dengan jenis model");
  const kie = (old?.upstream || id).startsWith("kie/"); // some Kie models have no length to choose
  const seconds = kind === "video" || per === "second"
    ? int((maxSeconds ?? same?.maxSeconds) || 0, kie && !per ? 0 : 1, kie || kind === "music" ? 600 : 60, "Durasi maksimal") : 0;
  db.run(
    `INSERT INTO storePrices(model, label, inputIdr, outputIdr, isFree, isActive, sortOrder, updatedAt, kind, unitIdr, unitPer, maxSeconds, balanceOnly) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(model) DO UPDATE SET label = excluded.label, inputIdr = excluded.inputIdr, outputIdr = excluded.outputIdr,
       isFree = excluded.isFree, isActive = excluded.isActive, sortOrder = excluded.sortOrder, updatedAt = excluded.updatedAt,
       kind = excluded.kind, unitIdr = excluded.unitIdr, unitPer = excluded.unitPer, maxSeconds = excluded.maxSeconds, auto = 0,
       balanceOnly = CASE WHEN storePrices.upstream IS NULL THEN excluded.balanceOnly ELSE storePrices.balanceOnly END`, // edited by hand: the price sync leaves it alone
    [id, String(label || "").trim().slice(0, 80), int((!media && inputIdr) || 0, 0, 10_000_000, "Harga input"), int((!media && outputIdr) || 0, 0, 10_000_000, "Harga output"),
      isFree && !media ? 1 : 0, isActive ? 1 : 0, int(sortOrder || 0, -1000, 1000, "Urutan"), nowIso(),
      kind, int((media && unitIdr) || 0, 0, 10_000_000, "Harga per satuan"), per, seconds,
      !media && !isFree && !inputIdr && !outputIdr ? 1 : 0]); // no price to go by: only a package that names it pays for it
}

export async function deletePrice(model) {
  const db = await getAdapter();
  db.run(`DELETE FROM storePrices WHERE model = ?`, [String(model || "")]);
}

export async function savePackage(input) {
  const name = String(input.name || "").trim().slice(0, 60);
  if (!name) throw new StoreError("Nama paket wajib diisi");
  const models = Array.isArray(input.allowedModels) ? [...new Set(input.allowedModels.map((m) => String(m).trim()).filter(Boolean))] : [];
  const kind = kindOf(input.kind || "text");
  if (!PACKAGE_KINDS.includes(kind)) throw new StoreError("Paket hanya untuk teks, gambar, atau video. Suara dan musik dibayar dari saldo.");
  const quota = int(input.tokenQuota, 1, 1_000_000_000_000, kind === "text" ? "Token" : "Jumlah");
  const values = [name, String(input.description || "").trim().slice(0, 300), int(input.priceIdr, 0, 100_000_000, "Harga"),
    quota, kind, int(input.weeklyQuota || 0, 0, quota, "Kuota mingguan"), JSON.stringify(models), int(input.durationDays, 1, 3650, "Masa aktif"),
    input.isActive === false ? 0 : 1, int(input.sortOrder || 0, -1000, 1000, "Urutan"), nowIso()];
  const db = await getAdapter();
  if (input.id) {
    const res = db.run(`UPDATE packages SET name = ?, description = ?, priceIdr = ?, tokenQuota = ?, kind = ?, weeklyQuota = ?, allowedModels = ?, durationDays = ?, isActive = ?, sortOrder = ?, updatedAt = ? WHERE id = ?`, [...values, input.id]);
    if (!res.changes) throw new StoreError("Paket tidak ditemukan", 404);
    return input.id;
  }
  const id = crypto.randomUUID();
  db.run(`INSERT INTO packages(name, description, priceIdr, tokenQuota, kind, weeklyQuota, allowedModels, durationDays, isActive, sortOrder, updatedAt, id, createdAt) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [...values, id, nowIso()]);
  return id;
}

export async function customerSubs(userId) {
  const db = await getAdapter();
  const running = new Map(activeSubs(db, userId).map((s) => [s.id, s]));
  return db.all(`SELECT * FROM subscriptions WHERE userId = ? ORDER BY createdAt DESC LIMIT 50`, [userId])
    .map((s) => ({ id: s.id, name: s.packageName, tokenQuota: s.tokenQuota, tokensUsed: s.tokensUsed, expiresAt: s.expiresAt,
      startedAt: s.startedAt, allowedModels: JSON.parse(s.allowedModels || "[]"), usable: running.has(s.id),
      kind: s.kind, weeklyQuota: s.weeklyQuota, weekUsed: running.get(s.id)?.weekUsed || 0, weekResetsAt: running.get(s.id)?.weekResetsAt || null }));
}

export async function customerLedger(userId) {
  const db = await getAdapter();
  return db.all(`SELECT id, kind, amountMicro, note, createdAt FROM storeLedger WHERE userId = ? ORDER BY createdAt DESC LIMIT 100`, [userId]);
}

export async function customerUsage(userId, days) {
  const span = int(days, 1, 90, "Rentang hari");
  const db = await getAdapter();
  const from = new Date(Date.parse(jakartaDayStart()) - (span - 1) * 86_400_000).toISOString();
  // Rows are UTC; shift by 7h so days match the customer's calendar (WIB).
  const rows = db.all(`SELECT u.model, u.promptTokens, u.completionTokens, u.packageTokens, u.units, u.costMicro, u.createdAt, k.name AS keyName
    FROM storeUsage u LEFT JOIN apiKeys k ON k.id = u.keyId WHERE u.userId = ? AND u.createdAt >= ? ORDER BY u.id DESC LIMIT 20000`, [userId, from]);
  const byDay = {};
  const byModel = {};
  for (const r of rows) {
    const day = new Date(Date.parse(r.createdAt) + 7 * 3600_000).toISOString().slice(0, 10);
    for (const [map, key] of [[byDay, day], [byModel, r.model]]) {
      const b = (map[key] ||= { key, requests: 0, tokens: 0, packageTokens: 0, units: 0, costMicro: 0 });
      b.requests += 1;
      b.tokens += r.promptTokens + r.completionTokens;
      b.packageTokens += r.packageTokens || 0;
      b.units += r.units;
      b.costMicro += r.costMicro;
    }
    const split = (byDay[day].models ||= {});
    split[r.model] = (split[r.model] || 0) + r.promptTokens + r.completionTokens;
  }
  // Added up by the database: the rows above stop at the limit.
  const totals = db.get(`SELECT COUNT(*) AS requests, COALESCE(SUM(promptTokens + completionTokens), 0) AS tokens, COALESCE(SUM(packageTokens), 0) AS packageTokens, COALESCE(SUM(costMicro), 0) AS costMicro
    FROM storeUsage WHERE userId = ? AND createdAt >= ?`, [userId, from]);
  return {
    totals,
    days: Object.values(byDay).sort((a, b) => a.key.localeCompare(b.key)),
    models: Object.values(byModel).sort((a, b) => b.tokens - a.tokens),
    recent: rows.slice(0, 50),
  };
}

// ---- Admin

export async function salesOverview() {
  const db = await getAdapter();
  const wib = new Date(Date.now() + 7 * 3600_000);
  const month = new Date(Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), 1) - 7 * 3600_000).toISOString();
  const one = (sql, params = []) => Number(db.get(sql, params)?.n) || 0;
  return {
    toCheck: one(`SELECT COUNT(*) AS n FROM orders WHERE status = 'pending' AND claimedAt IS NOT NULL`),
    revenueIdr: one(`SELECT SUM(CASE WHEN payAmount > 0 THEN payAmount ELSE amountIdr END) AS n FROM orders WHERE status = 'paid' AND method = 'transfer' AND COALESCE(paidAt, updatedAt) >= ?`, [month]),
    customers: one(`SELECT COUNT(*) AS n FROM users`),
    balanceIdr: Math.round(one(`SELECT SUM(balanceMicro) AS n FROM users WHERE balanceMicro > 0`) / MICRO),
    openTickets: one(`SELECT COUNT(*) AS n FROM storeTickets WHERE status = 'open'`),
    modelsOnSale: one(`SELECT COUNT(*) AS n FROM storePrices WHERE isActive = 1`),
  };
}

export async function listCustomers(query = "") {
  const db = await getAdapter();
  const like = `%${String(query).trim().toLowerCase().replace(/[%_]/g, "")}%`;
  return db.all(
    `SELECT u.id, u.email, u.name, u.isActive, u.balanceMicro, u.createdAt, u.emailVerifiedAt,
       (SELECT COALESCE(SUM(tokenQuota - tokensUsed), 0) FROM subscriptions s WHERE s.userId = u.id AND s.kind = 'text' AND s.status = 'active' AND s.tokensUsed < s.tokenQuota AND (s.expiresAt IS NULL OR s.expiresAt > ?)) AS tokensLeft
     FROM users u WHERE u.email LIKE ? OR LOWER(COALESCE(u.name, '')) LIKE ? ORDER BY u.createdAt DESC LIMIT 200`, [nowIso(), like, like])
    .map((u) => ({ ...u, isActive: !!u.isActive }));
}

export async function setCustomerActive(id, isActive) {
  const db = await getAdapter();
  // Bumping tokenVersion signs a disabled customer out everywhere.
  const res = db.run(`UPDATE users SET isActive = ?, tokenVersion = tokenVersion + 1, updatedAt = ? WHERE id = ?`, [isActive ? 1 : 0, nowIso(), id]);
  if (!res.changes) throw new StoreError("Pelanggan tidak ditemukan", 404);
}

export async function adjustBalance(userId, amountIdr, note) {
  const amount = int(amountIdr, -50_000_000, 50_000_000, "Nominal");
  if (!amount) throw new StoreError("Nominal tidak boleh nol");
  const db = await getAdapter();
  db.transaction(() => {
    if (!db.get(`SELECT id FROM users WHERE id = ?`, [userId])) throw new StoreError("Pelanggan tidak ditemukan", 404);
    postLedger(db, { userId, kind: "adjust", refId: crypto.randomUUID(), amountMicro: amount * MICRO, note: note || "Penyesuaian admin" });
  });
}

export async function listCodes() {
  const db = await getAdapter();
  return db.all(`SELECT c.*, p.name AS packageName FROM storeCodes c LEFT JOIN packages p ON p.id = c.packageId WHERE c.createdBy = 'admin' ORDER BY c.createdAt DESC LIMIT 200`);
}

export async function revokeCode(code) {
  const db = await getAdapter();
  db.run(`UPDATE storeCodes SET maxUses = usedCount WHERE code = ?`, [String(code || "")]);
}
