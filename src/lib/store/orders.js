// Packages, orders, redeem codes and gifts. Anything that moves money or grants
// tokens happens in one transaction and is idempotent.
import crypto from "node:crypto";
import { getAdapter } from "../db/driver.js";
import { MICRO, postLedger } from "./billing.js";
import { createInvoice, gatewayOn, invoiceByOrder } from "./gateway.js";
import { getStoreConfig, manualPay, StoreError } from "./config.js";
import { paidFromBalance, usableModels } from "./catalog.js";
import { getStock } from "./stock.js";

const ORDER_TTL_MS = 24 * 3600_000;
const GATEWAY_GRACE_MS = 10 * 60_000; // a payment made in the last seconds still needs time to arrive
const GATEWAY_CHECK_MS = 10_000;
const NO_MODELS = "Belum bisa dibeli: model untuk ini belum dijual.";
const MAX_PENDING = 5;
const MAX_QTY = 20;
const MAX_TOPUP_IDR = 50_000_000;
const UNIQUE_SUFFIX_MAX = 499;
const MAX_REFERRAL_IDR = 100_000; // per referred person; two accounts of one person should not make it a standing discount
const nowIso = () => new Date().toISOString();
const rupiah = (n) => `Rp${Number(n).toLocaleString("id-ID")}`;

const rowToPackage = (r) => r && ({ ...r, isActive: !!r.isActive, allowedModels: JSON.parse(r.allowedModels || "[]") });

export async function listPackages({ all = false } = {}) {
  const db = await getAdapter();
  return db.all(`SELECT * FROM packages ${all ? "" : "WHERE isActive = 1 AND priceIdr > 0"} ORDER BY sortOrder, priceIdr`).map(rowToPackage);
}

/** Tokens left for a package paid from the seller's own allowance; Infinity when it does not use that, or nobody knows. */
export const stockFor = (pkg, usable, stock) =>
  (pkg.kind || "text") === "text" && stock.tokens !== null && usable.some((p) => p.upstream?.startsWith(`${stock.prefix}/`)) ? stock.tokens : Infinity;

/** What the shop shows: `usable` = some model accepts it, `maxQty` = how many the stock covers now. */
export async function packagesOnSale() {
  const [packages, stock, db] = await Promise.all([listPackages(), getStock(), getAdapter()]);
  const prices = db.all(`SELECT * FROM storePrices WHERE isActive = 1`);
  return packages.map((p) => {
    const usable = usableModels(prices, p);
    return { ...p, usable: usable.length > 0, maxQty: Math.min(MAX_QTY, Math.floor(stockFor(p, usable, stock) / p.tokenQuota)) };
  });
}

/** Sync; call inside a transaction. `pkg` is a raw packages row. */
export function grantPackage(db, { userId, pkg, qty, orderId }) {
  const at = nowIso();
  const expiresAt = new Date(Date.now() + pkg.durationDays * 86_400_000).toISOString();
  db.run(
    `INSERT INTO subscriptions(id, userId, packageId, packageName, tokenQuota, tokensUsed, kind, weeklyQuota, allowedModels, rpm, maxKeys, status, orderId, startedAt, expiresAt, createdAt, updatedAt) VALUES(?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
    [crypto.randomUUID(), userId, pkg.id, pkg.name, pkg.tokenQuota * qty, pkg.kind || "text", (pkg.weeklyQuota || 0) * qty, pkg.allowedModels || "[]", pkg.rpm, pkg.maxKeys, orderId, at, expiresAt, at, at]
  );
}

function lifetimeSpend(db, userId) {
  return Number(db.get(`SELECT COALESCE(SUM(payAmount), 0) AS n FROM orders WHERE userId = ? AND status = 'paid' AND method = 'transfer'`, [userId]).n) || 0;
}

export async function loyaltyDiscount(userId) {
  const cfg = await getStoreConfig();
  if (!cfg.loyaltyPct || !cfg.loyaltyMinIdr) return 0;
  return lifetimeSpend(await getAdapter(), userId) >= cfg.loyaltyMinIdr ? cfg.loyaltyPct : 0;
}

/** Unpaid orders lapse with their QRIS, or after a day; not once the customer says they have paid by hand. */
function expireOrders(db) {
  db.run(`UPDATE orders SET status = 'expired', updatedAt = ? WHERE status = 'pending' AND claimedAt IS NULL AND createdAt < ?`,
    [nowIso(), new Date(Date.now() - ORDER_TTL_MS).toISOString()]);
  db.run(`UPDATE orders SET status = 'expired', updatedAt = ? WHERE status = 'pending' AND gatewayExpiresAt < ?`,
    [nowIso(), new Date(Date.now() - GATEWAY_GRACE_MS).toISOString()]);
}

export async function createOrder(userId, { kind, packageId, qty = 1, amountIdr, method = "transfer" }) {
  const cfg = await getStoreConfig();
  if (!cfg.open) throw new StoreError("Pembelian sedang ditutup", 403);
  if (!["package", "topup"].includes(kind)) throw new StoreError("Jenis pesanan tidak dikenal");
  if (!["transfer", "balance"].includes(method)) throw new StoreError("Cara bayar tidak dikenal");
  if (kind === "topup" && method === "balance") throw new StoreError("Saldo tidak bisa diisi dari saldo");
  const auto = method === "transfer" && gatewayOn();
  if (method === "transfer" && !auto && !manualPay(cfg)) {
    throw new StoreError("Cara pembayaran belum disiapkan penjual. Hubungi admin.", 503);
  }
  const db = await getAdapter();
  const discount = await loyaltyDiscount(userId);
  const stock = kind === "package" ? await getStock() : null;
  const id = crypto.randomUUID();
  const at = nowIso();

  db.transaction(() => {
    expireOrders(db);
    let pkg = null;
    let count = 1;
    let base;
    if (kind === "package") {
      pkg = db.get(`SELECT * FROM packages WHERE id = ? AND isActive = 1 AND priceIdr > 0`, [String(packageId || "")]);
      if (!pkg) throw new StoreError("Paket tidak ditemukan", 404);
      const usable = usableModels(db.all(`SELECT * FROM storePrices WHERE isActive = 1`), rowToPackage(pkg));
      if (!usable.length) throw new StoreError(NO_MODELS, 409);
      count = Number(qty);
      if (!Number.isInteger(count) || count < 1 || count > MAX_QTY) throw new StoreError(`Jumlah harus 1–${MAX_QTY}`);
      if (pkg.tokenQuota * count > stockFor(pkg, usable, stock)) throw new StoreError("Persediaan token tidak cukup untuk paket ini. Pilih jumlah lebih kecil, atau isi saldo.", 409);
      base = Math.round((pkg.priceIdr * count * (100 - discount)) / 100);
    } else {
      if (!db.all(`SELECT * FROM storePrices WHERE isActive = 1`).some(paidFromBalance)) throw new StoreError(NO_MODELS, 409);
      base = Number(amountIdr);
      if (!Number.isInteger(base) || base < cfg.minTopupIdr || base > MAX_TOPUP_IDR) {
        throw new StoreError(`Isi saldo ${rupiah(cfg.minTopupIdr)} sampai ${rupiah(MAX_TOPUP_IDR)}`);
      }
    }

    const insert = (status, payAmount, paidAt) => db.run(
      `INSERT INTO orders(id, userId, tier, status, kind, method, packageId, packageName, terms, qty, amountIdr, payAmount, paidAt, createdBy, createdAt, updatedAt) VALUES(?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'customer', ?, ?)`,
      [id, userId, status, kind, method, pkg?.id || null, pkg?.name || "Isi saldo", pkg && JSON.stringify(pkg), count, base, payAmount, paidAt, at, at]
    );

    if (method === "balance") {
      const cost = base * MICRO;
      // Conditional debit: the balance cannot be spent twice.
      if (Number(db.get(`SELECT balanceMicro FROM users WHERE id = ?`, [userId]).balanceMicro) < cost) throw new StoreError("Saldo tidak cukup", 402);
      insert("paid", base, at);
      postLedger(db, { userId, kind: "purchase", refId: id, amountMicro: -cost, note: `${pkg.name} × ${count}` });
      grantPackage(db, { userId, pkg, qty: count, orderId: id });
      return;
    }

    if (db.get(`SELECT COUNT(*) AS n FROM orders WHERE userId = ? AND status = 'pending'`, [userId]).n >= MAX_PENDING) {
      throw new StoreError(`Masih ada ${MAX_PENDING} pesanan belum dibayar. Batalkan salah satu dulu.`);
    }
    if (auto) return insert("pending", base, null);
    const taken = new Set(db.all(`SELECT payAmount FROM orders WHERE status = 'pending' AND payAmount > ? AND payAmount <= ?`, [base, base + UNIQUE_SUFFIX_MAX]).map((r) => r.payAmount));
    const free = Array.from({ length: UNIQUE_SUFFIX_MAX }, (_, i) => base + i + 1).filter((n) => !taken.has(n));
    if (!free.length) throw new StoreError("Terlalu banyak pesanan dengan nominal ini. Coba lagi nanti.", 503);
    insert("pending", free[crypto.randomInt(free.length)], null);
  });
  if (auto) await attachInvoice(db, id);
  return getOrder(id);
}

async function attachInvoice(db, id) {
  const { amountIdr } = await getOrder(id);
  try {
    const inv = await createInvoice(id, amountIdr);
    db.run(`UPDATE orders SET gatewayId = ?, payAmount = ?, gatewayExpiresAt = ?, updatedAt = ? WHERE id = ?`,
      [String(inv.id), inv.payable_amount, new Date(inv.expires_at).toISOString(), nowIso(), id]);
  } catch (e) {
    db.run(`UPDATE orders SET status = 'cancelled', updatedAt = ? WHERE id = ? AND status = 'pending'`, [nowIso(), id]);
    throw e;
  }
}

/**
 * Ask the gateway whether an order was paid, and complete it if so. A late payment
 * also completes an order that lapsed or was cancelled here: the money has arrived.
 */
export async function settleFromGateway(id) {
  const order = await getOrder(id);
  if (!order?.gatewayId || order.status === "paid") return;
  const inv = await invoiceByOrder(id);
  if (inv?.status !== "PAID" || String(inv.id) !== order.gatewayId || inv.base_amount !== order.amountIdr || inv.payable_amount !== order.payAmount) return;
  try {
    await completeOrder(id, ["pending", "expired", "cancelled"]);
  } catch (e) {
    if ((await getOrder(id)).status !== "paid") throw e; // else the webhook and a page check met; one of them won
  }
}

const lastCheck = new Map(); // order id → time; keeps an open page from hammering the gateway

/** The customer's page is waiting for this order. */
export async function checkOrder(userId, id) {
  const own = async () => (await listOrders({ userId })).find((o) => o.id === id);
  const order = await own();
  if (!order) throw new StoreError("Pesanan tidak ditemukan", 404);
  const now = Date.now();
  if (order.status !== "pending" || now - (lastCheck.get(id) || 0) < GATEWAY_CHECK_MS) return order;
  if (lastCheck.size > 1000) lastCheck.clear();
  lastCheck.set(id, now);
  await settleFromGateway(id).catch((e) => console.error("[store] order check:", e.message)); // the webhook still completes it
  return own();
}

export async function getOrder(id) {
  const db = await getAdapter();
  return db.get(`SELECT * FROM orders WHERE id = ?`, [id]);
}

export async function listOrders({ userId, status, limit = 100 } = {}) {
  const db = await getAdapter();
  expireOrders(db);
  const where = [];
  const params = [];
  if (userId) { where.push("o.userId = ?"); params.push(userId); }
  if (status) { where.push("o.status = ?"); params.push(status); }
  return db.all(
    `SELECT o.*, u.email, u.name AS userName FROM orders o LEFT JOIN users u ON u.id = o.userId
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY o.createdAt DESC LIMIT ?`, [...params, limit])
    .map(({ terms, ...o }) => ({ ...o, payLeftSec: o.gatewayExpiresAt ? Math.max(0, Math.round((Date.parse(o.gatewayExpiresAt) - Date.now()) / 1000)) : null }));
}

export async function claimOrder(userId, id, note) {
  const db = await getAdapter();
  const res = db.run(`UPDATE orders SET claimedAt = ?, note = ?, updatedAt = ? WHERE id = ? AND userId = ? AND status = 'pending' AND gatewayId IS NULL`,
    [nowIso(), String(note || "").trim().slice(0, 200), nowIso(), id, userId]);
  if (!res.changes) throw new StoreError("Pesanan tidak bisa dikonfirmasi", 409);
}

export async function cancelOrder(id, userId = null) {
  const db = await getAdapter();
  const res = db.run(`UPDATE orders SET status = 'cancelled', updatedAt = ? WHERE id = ? AND status = 'pending'${userId ? " AND userId = ?" : ""}`,
    userId ? [nowIso(), id, userId] : [nowIso(), id]);
  if (!res.changes) throw new StoreError("Pesanan tidak bisa dibatalkan", 409);
}

/** Admin saw the money. */
export const confirmOrder = (id) => completeOrder(id, ["pending", "expired"]);

async function completeOrder(id, from) {
  const cfg = await getStoreConfig();
  const db = await getAdapter();
  db.transaction(() => {
    const at = nowIso();
    const res = db.run(`UPDATE orders SET status = 'paid', paidAt = ?, updatedAt = ? WHERE id = ? AND status IN (${from.map(() => "?").join(", ")})`, [at, at, id, ...from]);
    // Only the call that flips the status grants anything.
    if (res.changes !== 1) throw new StoreError("Pesanan sudah diproses atau tidak ada", 409);
    const o = db.get(`SELECT * FROM orders WHERE id = ?`, [id]);
    // Orders written by the earlier SaaS build have no payAmount.
    const paid = o.payAmount || o.amountIdr;
    if (o.kind === "topup") {
      postLedger(db, { userId: o.userId, kind: "topup", refId: id, amountMicro: paid * MICRO, note: "Isi saldo" });
    } else {
      // What was on sale when they ordered, even if the package has changed since.
      const pkg = o.terms ? JSON.parse(o.terms) : db.get(`SELECT * FROM packages WHERE id = ?`, [o.packageId]);
      if (!pkg) throw new StoreError("Paket pesanan ini sudah dihapus", 409);
      grantPackage(db, { userId: o.userId, pkg, qty: o.qty || 1, orderId: id });
    }
    const { referredBy } = db.get(`SELECT referredBy FROM users WHERE id = ?`, [o.userId]) || {};
    // refId is the referred customer, so a referrer earns once per person.
    if (referredBy && cfg.referralPct && !db.get(`SELECT id FROM storeLedger WHERE kind = 'referral' AND refId = ?`, [o.userId])) {
      postLedger(db, { userId: referredBy, kind: "referral", refId: o.userId, amountMicro: Math.min(MAX_REFERRAL_IDR * MICRO, Math.round((paid * MICRO * cfg.referralPct) / 100)), note: "Bonus referral" });
    }
  });
  return getOrder(id);
}

// ---- Redeem codes and gifts

const newCode = () => crypto.randomBytes(10).toString("hex").toUpperCase().match(/.{5}/g).join("-");

export async function createCode({ amountIdr = 0, packageId = null, maxUses = 1, days = 0, createdBy = "admin" }) {
  const amount = Number(amountIdr);
  const uses = Number(maxUses);
  const validDays = Number(days);
  if (!Number.isInteger(amount) || amount < 0 || amount > MAX_TOPUP_IDR) throw new StoreError("Nominal tidak valid");
  if (!Number.isInteger(uses) || uses < 1 || uses > 10_000) throw new StoreError("Jumlah pemakaian 1–10.000");
  if (!Number.isInteger(validDays) || validDays < 0 || validDays > 3650) throw new StoreError("Masa berlaku tidak valid");
  const db = await getAdapter();
  if (packageId && !db.get(`SELECT id FROM packages WHERE id = ?`, [packageId])) throw new StoreError("Paket tidak ditemukan", 404);
  if (!amount && !packageId) throw new StoreError("Isi nominal atau pilih paket");
  const code = newCode();
  db.run(`INSERT INTO storeCodes(code, amountIdr, packageId, maxUses, usedCount, createdBy, expiresAt, createdAt) VALUES(?, ?, ?, ?, 0, ?, ?, ?)`,
    [code, amount, packageId || null, uses, createdBy, validDays ? new Date(Date.now() + validDays * 86_400_000).toISOString() : null, nowIso()]);
  return code;
}

/** Turn part of a balance into a one-use code for someone else. */
export async function createGift(userId, amountIdr) {
  const amount = Number(amountIdr);
  if (!Number.isInteger(amount) || amount < 1000 || amount > MAX_TOPUP_IDR) throw new StoreError("Hadiah minimal Rp1.000");
  const db = await getAdapter();
  const code = newCode();
  db.transaction(() => {
    if (Number(db.get(`SELECT balanceMicro FROM users WHERE id = ?`, [userId]).balanceMicro) < amount * MICRO) throw new StoreError("Saldo tidak cukup", 402);
    postLedger(db, { userId, kind: "gift", refId: code, amountMicro: -amount * MICRO, note: `Hadiah ${code}` });
    db.run(`INSERT INTO storeCodes(code, amountIdr, maxUses, usedCount, createdBy, createdAt) VALUES(?, ?, 1, 0, ?, ?)`, [code, amount, userId, nowIso()]);
  });
  return code;
}

export async function redeemCode(userId, input) {
  const code = String(input || "").trim().toUpperCase().slice(0, 40);
  const db = await getAdapter();
  return db.transaction(() => {
    const res = db.run(`UPDATE storeCodes SET usedCount = usedCount + 1 WHERE code = ? AND usedCount < maxUses AND (expiresAt IS NULL OR expiresAt > ?)`, [code, nowIso()]);
    if (res.changes !== 1) throw new StoreError("Kode salah, sudah habis, atau kedaluwarsa", 404);
    const row = db.get(`SELECT * FROM storeCodes WHERE code = ?`, [code]);
    const refId = `${code}:${userId}`;
    if (db.get(`SELECT id FROM storeLedger WHERE kind = 'code' AND refId = ?`, [refId])) throw new StoreError("Kode ini sudah kamu pakai", 409);
    const pkg = row.packageId ? db.get(`SELECT * FROM packages WHERE id = ?`, [row.packageId]) : null;
    if (row.packageId && !pkg) throw new StoreError("Paket untuk kode ini sudah tidak ada", 409);
    postLedger(db, { userId, kind: "code", refId, amountMicro: row.amountIdr * MICRO, note: pkg ? `Kode paket ${pkg.name}` : "Tukar kode" });
    if (pkg) grantPackage(db, { userId, pkg, qty: 1, orderId: null });
    return { amountIdr: row.amountIdr, packageName: pkg?.name || null };
  });
}
