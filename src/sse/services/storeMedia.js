// Images and videos bought with a customer key: one paid unit per request, reserved
// before the provider is called and given back when nothing is delivered.
import { errorResponse } from "open-sse/utils/error.js";
import { hideUpstreamError } from "./keyAccess.js";
import { refundMedia, reserveMedia, saveVideoJob, settleVideoJob } from "@/lib/store/billing.js";

// Only fields that cannot raise the cost of a unit or make this server fetch a URL.
const FIELDS = {
  image: ["model", "prompt", "size", "aspect_ratio", "style", "background", "output_format", "response_format"],
  video: ["model", "prompt", "duration", "aspect_ratio"],
};

const VALUE = /^[\w:.-]{1,20}$/; // "1024x1024", "16:9", "b64_json"

// One price per image, so a larger one must not cost more at the provider.
const MAX_IMAGE_SIDE = 1536;
const sizeAllowed = (size) => size === "auto" || (/^\d{2,4}x\d{2,4}$/.test(size) && size.split("x").every((n) => Number(n) <= MAX_IMAGE_SIDE));

/** The provider rejected the input, not the account. Locking the account for it would let one customer stop everyone. */
export const isCustomerMistake = (status) => [400, 413, 422].includes(status);

const pick = (body, kind) => Object.fromEntries(FIELDS[kind].filter((k) => body[k] !== undefined).map((k) => [k, body[k]]));

/** The request to send on, or `{ error }`. Call after the key gate has accepted `body.model`. */
export function storeMediaBody(ctx, kind, body) {
  if (typeof body?.prompt !== "string" || !body.prompt.trim()) return { error: errorResponse(400, "Isi prompt.") };
  if (body.n !== undefined && Number(body.n) !== 1) return { error: errorResponse(400, "Satu permintaan menghasilkan satu gambar. Hapus n, atau isi 1.") };
  const out = pick(body, kind);
  const bad = FIELDS[kind].slice(2).find((k) => out[k] !== undefined && !VALUE.test(String(out[k])));
  if (bad) return { error: errorResponse(400, `Nilai ${bad} tidak dikenal.`) };
  if (kind === "image" && out.size !== undefined && !sizeAllowed(String(out.size))) return { error: errorResponse(400, `size harus "auto" atau paling besar ${MAX_IMAGE_SIDE}x${MAX_IMAGE_SIDE}.`) };
  if (kind === "video") {
    const { maxSeconds } = ctx.store.find((m) => m.model === body.model);
    const seconds = Number(body.duration ?? body.seconds ?? maxSeconds);
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > maxSeconds) return { error: errorResponse(400, `duration harus 1–${maxSeconds} detik untuk model ini.`) };
    out.duration = seconds;
  }
  return { body: out };
}

/** Runs `send` with one unit reserved. Any answer but a success gives the unit back. */
export async function withReservedUnit(ctx, kind, model, send) {
  const usageId = await reserveMedia({ userId: ctx.ownerId, keyId: ctx.keyId, model, kind });
  if (!usageId) return errorResponse(402, "Paket atau saldo tidak cukup untuk satu hasil. Isi ulang di halaman /beli.");
  let delivered = false;
  try {
    const response = await send();
    const result = !response.ok ? await hideUpstreamError(ctx, response)
      : kind === "video" ? await registerVideo(ctx, usageId, response)
        : await hasImage(response) ? response : errorResponse(502, "Penyedia tidak menghasilkan gambar. Kamu tidak dipotong.");
    delivered = result.ok;
    return result;
  } finally {
    if (!delivered) await refundMedia(usageId);
  }
}

async function hasImage(response) {
  if (/^image\//.test(response.headers.get("content-type") || "")) return true;
  const json = await response.clone().json().catch(() => null);
  return !!json?.data?.some?.((d) => d?.url || d?.b64_json);
}

const statusOf = (json) => String(json?.status || "").toLowerCase();
const DONE = new Set(["completed", "succeeded", "done"]);
const FAILED = new Set(["failed", "error", "cancelled", "canceled", "expired"]);

async function registerVideo(ctx, usageId, response) {
  const json = await response.clone().json().catch(() => null);
  const headers = new Headers(response.headers);
  const connectionId = headers.get("x-9router-connection-id");
  headers.delete("x-9router-connection-id");
  const id = json?.request_id || json?.id;
  if (!id || FAILED.has(statusOf(json))) return errorResponse(502, "Penyedia tidak menghasilkan video. Kamu tidak dipotong.");
  if (!DONE.has(statusOf(json))) await saveVideoJob({ id, userId: ctx.ownerId, usageId, provider: ctx.videoProvider, connectionId });
  return new Response(response.body, { status: response.status, headers });
}

/** A poll answer: refund a failed job once, and hide which account ran it. */
export async function finishVideoPoll(job, response) {
  const json = await response.clone().json().catch(() => null);
  const status = statusOf(json);
  if (FAILED.has(status) || (DONE.has(status) && json.video === null)) await settleVideoJob(job, true);
  else if (DONE.has(status)) await settleVideoJob(job, false);
  const headers = new Headers(response.headers);
  headers.delete("x-9router-connection-id");
  return new Response(response.body, { status: response.status, headers });
}
