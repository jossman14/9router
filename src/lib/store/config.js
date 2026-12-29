// Store settings live in kv (scope "store") so they never ride along with the
// dashboard settings blob that every gateway request loads.
import { getAdapter } from "../db/driver.js";

export const DEFAULTS = {
  open: true,             // accept registrations and orders
  storeName: "Setrum",
  payInstructions: "",    // bank account etc., shown on an unpaid order
  qrisImage: "",          // data:image/... of a static QRIS
  contact: "",            // WhatsApp/Telegram/email shown to customers
  announcement: "",
  minTopupIdr: 10000,
  freeDailyRequests: 50,  // per customer, on models marked free
  signupPackageId: "",    // package granted on registration; empty = none
  referralPct: 0,         // of a referred customer's first paid order
  loyaltyMinIdr: 0,       // lifetime spend that unlocks loyaltyPct
  loyaltyPct: 0,
  maxKeys: 10,
  sellOwn: false,         // sell the ollama_cloud models
  sellMoyra: false,       // resell, at cost plus markupPct
  sellKenari: false,
  sellKie: false,
  markupPct: 25,
};

const INT_LIMITS = {
  minTopupIdr: [1000, 10_000_000], freeDailyRequests: [0, 100_000], referralPct: [0, 50],
  loyaltyMinIdr: [0, 1_000_000_000], loyaltyPct: [0, 50], maxKeys: [1, 100], markupPct: [0, 300],
};
const TEXT_LIMITS = { storeName: 60, payInstructions: 1000, contact: 200, announcement: 500, signupPackageId: 60 };
const MAX_QRIS_CHARS = 700_000;

/** This site's own address, for links in emails and payment callbacks. Never taken from the Host header. */
export const publicUrl = () => (process.env.BASE_URL || "").replace(/\/$/, "");

// Checked here and in the shop, so an order is never created without a way to pay it.
export const manualPay = (cfg) => !!(cfg.qrisImage || cfg.payInstructions);

export const KINDS = ["text", "image", "video", "audio", "music"];

export class StoreError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function getStoreConfig() {
  const db = await getAdapter();
  const row = db.get(`SELECT value FROM kv WHERE scope = 'store' AND key = 'config'`);
  return { ...DEFAULTS, ...(row ? JSON.parse(row.value) : {}) };
}

export async function setStoreConfig(input) {
  const next = await getStoreConfig();
  for (const [k, max] of Object.entries(TEXT_LIMITS)) {
    if (input[k] !== undefined) next[k] = String(input[k]).trim().slice(0, max);
  }
  for (const [k, [min, max]] of Object.entries(INT_LIMITS)) {
    if (input[k] === undefined) continue;
    const n = Number(input[k]);
    if (!Number.isInteger(n) || n < min || n > max) throw new StoreError(`${k} harus bilangan bulat ${min}–${max}`);
    next[k] = n;
  }
  for (const k of ["open", "sellOwn", "sellMoyra", "sellKenari", "sellKie"]) if (input[k] !== undefined) next[k] = input[k] === true;
  if (input.qrisImage !== undefined) {
    const img = String(input.qrisImage);
    if (img && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(img)) throw new StoreError("Gambar QRIS harus PNG, JPG, atau WebP");
    if (img.length > MAX_QRIS_CHARS) throw new StoreError("Gambar QRIS maksimal 500 KB");
    next.qrisImage = img;
  }
  const db = await getAdapter();
  db.run(`INSERT INTO kv(scope, key, value) VALUES('store', 'config', ?) ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value`, [JSON.stringify(next)]);
  return next;
}
