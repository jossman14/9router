// Images, videos, speech and music bought with a customer key: paid for before the
// provider is called and given back when nothing is delivered.
import { errorResponse } from "open-sse/utils/error.js";
import { kieInput, kieSeconds, mediaModel } from "open-sse/providers/kie/index.js";
import { hideUpstreamError, PRIVATE_ERROR } from "./keyAccess.js";
import { refundMedia, reserveMedia, saveVideoJob, settleVideoJob } from "@/lib/store/billing.js";

// Only fields that cannot make this server fetch a URL, or raise the cost beyond what is charged.
const FIELDS = {
  image: ["model", "prompt", "size", "aspect_ratio", "style", "background", "output_format", "response_format"],
  video: ["model", "prompt", "duration", "aspect_ratio"],
  audio: ["model", "input", "voice", "response_format"],
  music: ["model", "prompt", "lyrics", "style", "instrumental"],
};

const VALUE = /^[\w:.-]{1,20}$/; // "1024x1024", "16:9", "b64_json"
const VOICE = /^[^/\\]{1,80}$/;
const MAX_SPEECH_CHARS = 5000;
const MAX_SONG_CHARS = 10_000;
const UNAVAILABLE = "Model ini sedang tidak tersedia. Pilih model lain.";

// One price per image, so a larger one must not cost more at the provider. Kie's size is pinned by its own table.
const MAX_IMAGE_SIDE = 1536;
const sizeAllowed = (size) => size === "auto" || (/^\d{2,4}x\d{2,4}$/.test(size) && size.split("x").every((n) => Number(n) <= MAX_IMAGE_SIDE));

/** The provider rejected the input, not the account. Locking the account for it would let one customer stop everyone. */
export const isCustomerMistake = (status) => [400, 413, 422].includes(status);

/**
 * A customer's failed request that says nothing about the account. Kie reports a rejected
 * prompt as a failed task (5xx): locking or retrying on it would let one customer stop
 * everyone, or pay for a second task.
 */
export const keepsAccount = (provider, status) => isCustomerMistake(status) || (provider === "kie" && status >= 500);

/** The task was started and paid for but took too long; another account would pay for it again. */
export const startedAnyway = (provider, status) => provider === "kie" && status === 504;

const pick = (body, kind) => Object.fromEntries(FIELDS[kind].filter((k) => body[k] !== undefined).map((k) => [k, body[k]]));
const refuse = (message, status = 400) => ({ error: errorResponse(status, message) });

/** What is wrong with the picked fields, or null. */
function invalidField(kind, out) {
  if (kind === "image" || kind === "video") {
    const bad = FIELDS[kind].slice(2).find((k) => out[k] !== undefined && !VALUE.test(String(out[k])));
    return bad ? `Nilai ${bad} tidak dikenal.` : null;
  }
  if (kind === "audio") {
    if (out.input.length > MAX_SPEECH_CHARS) return `input terlalu panjang (maksimal ${MAX_SPEECH_CHARS} karakter).`;
    if (out.voice !== undefined && !(typeof out.voice === "string" && VOICE.test(out.voice))) return "Nilai voice tidak dikenal.";
    return out.response_format === undefined || ["mp3", "json"].includes(out.response_format) ? null : "response_format harus mp3 atau json.";
  }
  for (const k of ["prompt", "lyrics", "style"]) {
    if (out[k] !== undefined && !(typeof out[k] === "string" && out[k].length <= MAX_SONG_CHARS)) return `${k} harus teks, maksimal ${MAX_SONG_CHARS} karakter.`;
  }
  return out.instrumental === undefined || typeof out.instrumental === "boolean" ? null : "instrumental harus true atau false.";
}

/**
 * The request to send on and the units it is billed for, or `{ error }`. Call after the
 * key gate has accepted `body.model`.
 */
export function storeMediaBody(ctx, kind, body) {
  const textKey = kind === "audio" ? "input" : "prompt";
  if (typeof body?.[textKey] !== "string" || !body[textKey].trim()) return refuse(`Isi ${textKey}.`);
  if (body.n !== undefined && Number(body.n) !== 1) return refuse("Satu permintaan menghasilkan satu hasil. Hapus n, atau isi 1.");
  const out = pick(body, kind);
  if (kind === "audio") out.input = out.input.trim(); // what is counted is what is sent
  const invalid = invalidField(kind, out);
  if (invalid) return refuse(invalid);

  const row = ctx.store.find((m) => m.model === body.model);
  const route = row.upstream || row.model;
  if (route.startsWith("kie/")) {
    const entry = mediaModel(route.slice(4));
    if (entry?.kind !== kind) return refuse(UNAVAILABLE, 503);
    const asked = body.duration ?? (kind === "video" ? body.seconds : undefined);
    if (!entry.seconds && asked !== undefined && (kind === "video" || kind === "music")) return refuse("Durasi model ini tidak bisa diatur. Hapus duration.");
    try {
      const seconds = kieSeconds(entry, asked);
      if (seconds === null) delete out.duration;
      else out.duration = seconds;
      kieInput(entry, { ...out, prompt: out[textKey] }); // refuses before any money moves
    } catch (e) {
      if (e.status !== 400) throw e;
      return refuse(e.message);
    }
    if (row.maxSeconds > 0 && out.duration > row.maxSeconds) return refuse(`duration paling lama ${row.maxSeconds} detik untuk model ini.`);
  } else if (kind === "image" && out.size !== undefined && !sizeAllowed(String(out.size))) {
    return refuse(`size harus "auto" atau paling besar ${MAX_IMAGE_SIDE}x${MAX_IMAGE_SIDE}.`);
  } else if (kind === "video") {
    const seconds = Number(body.duration ?? body.seconds ?? row.maxSeconds);
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > row.maxSeconds) return refuse(`duration harus 1–${row.maxSeconds} detik untuk model ini.`);
    out.duration = seconds;
  }

  const quantity = row.unitPer === "second" ? out.duration
    : row.unitPer === "1k" ? Math.max(1, Math.ceil([...out[textKey]].length / 1000))
      : 1;
  if (!Number.isInteger(quantity) || quantity < 1) return refuse(UNAVAILABLE, 503);
  return { body: out, quantity };
}

const NOUN = { image: "gambar", video: "video", audio: "audio", music: "musik" };

/** Runs `send` with `quantity` units paid. Any answer but a success gives them back. */
export async function withReservedUnit(ctx, kind, model, send, quantity = 1) {
  const usageId = await reserveMedia({ userId: ctx.ownerId, keyId: ctx.keyId, model, kind, quantity });
  if (!usageId) return errorResponse(402, "Paket atau saldo tidak cukup untuk permintaan ini. Isi ulang di halaman /beli.");
  let delivered = false;
  try {
    const response = await send();
    const nothing = () => errorResponse(502, `Penyedia tidak menghasilkan ${NOUN[kind]}. Kamu tidak dipotong.`);
    const result = !response.ok ? await hideUpstreamError(ctx, response)
      : kind === "video" || kind === "music" ? await registerJob(ctx, kind, usageId, response) || nothing()
        : await (kind === "audio" ? hasAudio : hasImage)(response) ? response : nothing();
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

async function hasAudio(response) {
  if (/^(audio\/|application\/octet-stream)/.test(response.headers.get("content-type") || "")) {
    return (await response.clone().arrayBuffer()).byteLength > 0;
  }
  const json = await response.clone().json().catch(() => null);
  return typeof json?.audio === "string" && json.audio.length > 0;
}

const statusOf = (json) => String(json?.status || "").toLowerCase();
const DONE = new Set(["completed", "succeeded", "done"]);
const FAILED = new Set(["failed", "error", "cancelled", "canceled", "expired"]);

const hasSong = (json) => !!json?.audio?.some?.((a) => a?.url);

/** Ties a new job to its buyer. Null when the provider started nothing that can deliver. */
async function registerJob(ctx, kind, usageId, response) {
  const json = await response.clone().json().catch(() => null);
  const headers = new Headers(response.headers);
  const connectionId = headers.get("x-9router-connection-id");
  headers.delete("x-9router-connection-id");
  const id = json?.request_id || json?.id;
  const done = DONE.has(statusOf(json));
  if (!id || FAILED.has(statusOf(json)) || (done && kind === "music" && !hasSong(json))) return null;
  if (!done) await saveVideoJob({ id, userId: ctx.ownerId, usageId, provider: ctx.videoProvider, connectionId });
  return new Response(response.body, { status: response.status, headers });
}

/** A poll answer: refund a failed job once, and hide which account ran it. */
export async function finishVideoPoll(job, response) {
  const json = await response.clone().json().catch(() => null);
  const status = statusOf(json);
  const failed = FAILED.has(status) || (DONE.has(status) && (json.video === null || ("audio" in json && !hasSong(json))));
  if (failed) await settleVideoJob(job, true);
  else if (DONE.has(status)) await settleVideoJob(job, false);
  const headers = new Headers(response.headers);
  headers.delete("x-9router-connection-id");
  // The provider's reason is shown, unless it is about the seller's own account.
  if (failed && PRIVATE_ERROR.test(JSON.stringify(json.error ?? ""))) {
    headers.delete("content-length");
    return new Response(JSON.stringify({ ...json, error: { message: "Pembuatan gagal di sisi layanan. Kamu tidak dipotong." } }), { status: response.status, headers });
  }
  return new Response(response.body, { status: response.status, headers });
}
