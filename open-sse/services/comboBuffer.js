import { extractEmbeddedBodyError } from "../utils/error.js";

// Hold a combo member's SSE answer until it finishes, so a mid-stream failure
// (srbyte "Koneksi terputus ..." after 200 chars) can fail over to the next member
// instead of reaching the client as a half answer. Clients see the full answer
// at once instead of token by token.
export const BUFFER_MAX_MS = 90_000; // under Hermes' 120s inactivity / 180s stale timers
export const BUFFER_MAX_BYTES = 16 * 1024 * 1024;

function errorOf(evt) {
  if (!evt || typeof evt !== "object") return null;
  if (evt.type === "error") return evt.error?.message || evt.message || "upstream error event";
  if (evt.type === "response.failed") return evt.response?.error?.message || "response.failed";
  return extractEmbeddedBodyError(evt);
}

function statusOf(evt) {
  const err = evt?.error || evt?.response?.error || {};
  const code = Number(err.code ?? err.status);
  if (code >= 400 && code <= 599) return code;
  if (/rate.?limit/i.test(`${err.type} ${err.code}`)) return 429;
  return 503;
}

/**
 * Read `response` (SSE) to the end.
 * → { ok: false, error, status }    error frame or broken stream: fail over
 * → { ok: true, response }          complete answer, replayed from memory
 * → { ok: true, response, live }    too slow/large: buffered head + live rest
 * ponytail: one pass over lines; a frame split across chunks is handled by keeping the tail.
 */
export async function bufferComboStream(response, { maxMs = BUFFER_MAX_MS, maxBytes = BUFFER_MAX_BYTES } = {}) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const chunks = [];
  let bytes = 0;
  let tail = "";
  let timer;
  const deadline = new Promise((res) => { timer = setTimeout(res, maxMs); });
  let pending = null;

  try {
    while (true) {
      pending = reader.read();
      let r;
      try { r = await Promise.race([pending, deadline]); } catch (e) {
        return { ok: false, status: 502, error: `upstream stream broke mid-answer: ${e?.message || e}` };
      }
      if (!r) return { ok: true, live: true, response: replay(response, chunks, reader, pending) };
      pending = null;
      if (r.done) break;
      chunks.push(r.value);
      bytes += r.value.byteLength;
      const text = tail + decoder.decode(r.value, { stream: true });
      const lines = text.split("\n");
      tail = lines.pop();
      for (const line of lines) {
        const t = line.trim();
        if (!t.startsWith("data:")) continue;
        const data = t.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        let evt;
        try { evt = JSON.parse(data); } catch { continue; }
        const message = errorOf(evt);
        if (message) {
          reader.cancel().catch(() => {});
          return { ok: false, status: statusOf(evt), error: String(message).slice(0, 500) };
        }
      }
      if (bytes > maxBytes) return { ok: true, live: true, response: replay(response, chunks, reader, null) };
    }
  } finally {
    clearTimeout(timer);
  }
  return { ok: true, response: replay(response, chunks, null, null) };
}

function replay(response, chunks, reader, pending) {
  let first = pending;
  const body = new ReadableStream({
    start(c) {
      for (const ch of chunks) c.enqueue(ch);
      if (!reader) c.close();
    },
    async pull(c) {
      const r = await (first || reader.read());
      first = null;
      if (r.done) c.close(); else c.enqueue(r.value);
    },
    cancel(reason) { return reader?.cancel(reason); },
  });
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}
