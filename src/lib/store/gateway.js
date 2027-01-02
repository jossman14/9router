// QRIS through the Nusawangsa payment gateway (bayar.nusawangsa.com, see its docs/INTEGRASI.md).
// Off until BAYAR_API_KEY and BAYAR_WEBHOOK_SECRET are set; orders are then confirmed by hand.
import crypto from "node:crypto";
import { publicUrl, StoreError } from "./config.js";

const TIMEOUT_MS = 8000;
const SIGNATURE_MAX_AGE_SEC = 300;

export const gatewayOn = () => !!(process.env.BAYAR_API_KEY && process.env.BAYAR_WEBHOOK_SECRET && publicUrl());

async function call(path, init = {}) {
  const send = () => fetch(`${process.env.BAYAR_GATEWAY_URL || "https://bayar.nusawangsa.com"}/v1${path}`, {
    ...init, signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "content-type": "application/json", "x-api-key": process.env.BAYAR_API_KEY },
  });
  // One retry on a network error. Safe: invoices are idempotent per order_id.
  return send().catch(send);
}

const invoiceOf = async (res) => (await res.json().catch(() => null))?.data?.invoice || null;

export async function createInvoice(orderId, amountIdr) {
  let status = 0;
  try {
    const res = await call("/invoices", { method: "POST", body: JSON.stringify({ order_id: orderId, amount: amountIdr, callback_url: `${publicUrl()}/api/store/bayar` }) });
    status = res.status;
    const invoice = await invoiceOf(res);
    if (res.ok && invoice?.qris_payload && Number.isSafeInteger(invoice.payable_amount)) return invoice;
  } catch (e) {
    console.error("[store] gateway:", e.message);
  }
  console.error(`[store] gateway refused invoice for ${orderId} (HTTP ${status})`);
  throw new StoreError("QRIS sedang tidak bisa dibuat. Coba lagi sebentar.", 503);
}

/** The gateway's own record: the only thing that proves an order was paid. */
export async function invoiceByOrder(orderId) {
  const res = await call(`/invoices/by-order/${encodeURIComponent(orderId)}`);
  if (res.status === 404) return null;
  const invoice = await invoiceOf(res);
  if (!res.ok || !invoice) throw new Error(`gateway HTTP ${res.status}`);
  return invoice;
}

/** The full QRIS card (ASPI bulletin 3/III/2021). Never crop it or put a logo on it. */
export async function qrPng(gatewayId) {
  const res = await call(`/invoices/${encodeURIComponent(gatewayId)}/qris.png`);
  if (!res.ok) throw new StoreError("Gambar QRIS gagal dimuat. Muat ulang halaman ini.", 502);
  return res.arrayBuffer();
}

/** `X-Gateway-Signature: t=<unix>,v1=<hmac>` over `<t>.<raw body>`. */
export function validSignature(rawBody, header, now = Date.now()) {
  const secret = process.env.BAYAR_WEBHOOK_SECRET;
  const parts = Object.fromEntries(String(header || "").split(",").map((p) => p.trim().split("=")));
  const ts = Number(parts.t);
  if (!secret || !parts.t || !Number.isFinite(ts) || Math.abs(now / 1000 - ts) > SIGNATURE_MAX_AGE_SEC) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${parts.t}.${rawBody}`).digest();
  const given = Buffer.from(String(parts.v1 || ""), "hex");
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}
