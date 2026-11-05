import { extractEmbeddedBodyError } from "../../utils/error.js";

// Stop peeking after this many bytes; past that, the stream is clearly flowing.
const PEEK_MAX_BYTES = 64 * 1024;

// True when an SSE event carries output the client must see (so we can no
// longer swap providers without duplicating text).
function hasOutput(evt) {
  const choices = evt?.choices;
  if (!Array.isArray(choices)) return true; // non-OpenAI shapes: first event commits
  return choices.some((c) => {
    const d = c?.delta || c?.message || {};
    return Boolean(d.content || d.reasoning_content || d.reasoning || d.tool_calls?.length || c?.finish_reason);
  });
}

function statusFromError(evt) {
  const err = evt?.error || {};
  const code = Number(err.code ?? err.status);
  if (code >= 400 && code <= 599) return code;
  if (/unavailable|overload/i.test(`${err.type} ${err.code}`)) return 503;
  if (/rate.?limit/i.test(`${err.type} ${err.code}`)) return 429;
  return 502;
}

/**
 * Read the start of an SSE stream until the first event with real output.
 * If the upstream sends an error event before that (HTTP 200 + error frame,
 * e.g. srbyte "Koneksi terputus ..."), report it so the caller can fail over
 * instead of forwarding the error to the client.
 *
 * Returns { error, status } on an early error, else { response } — a fresh
 * Response that replays the peeked bytes and then the rest of the stream.
 * ponytail: errors after output has started still go to the client; a combo
 * can't splice two providers into one answer.
 */
export async function peekSseError(response, timeoutMs = 30000) {
  if (!response?.body) return { response };
  let timer;
  const timeout = new Promise((res) => { timer = setTimeout(res, timeoutMs); });
  let pending = null; // a read still in flight when the peek gave up waiting
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const chunks = [];
  let text = "";
  let bytes = 0;
  let pos = 0;
  let done = false;

  scan: while (bytes < PEEK_MAX_BYTES) {
    pending = reader.read();
    let r;
    try { r = await Promise.race([pending, timeout]); } catch (e) {
      clearTimeout(timer);
      return { error: `upstream stream failed before output: ${e?.message || e}`.slice(0, 500), status: 502 };
    }
    if (!r) break; // slow upstream: stop peeking, let the pipe's stall timer take over
    pending = null;
    if (r.done) { done = true; break; }
    chunks.push(r.value);
    bytes += r.value.byteLength;
    text += decoder.decode(r.value, { stream: true });

    let nl;
    while ((nl = text.indexOf("\n", pos)) !== -1) {
      const line = text.slice(pos, nl).trim();
      pos = nl + 1;
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") break scan;
      let evt;
      try { evt = JSON.parse(data); } catch { continue; }
      const message = extractEmbeddedBodyError(evt);
      if (message) {
        clearTimeout(timer);
        reader.cancel().catch(() => {});
        return { error: String(message).slice(0, 500), status: statusFromError(evt) };
      }
      if (hasOutput(evt)) break scan;
    }
  }

  clearTimeout(timer);
  const replay = new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(c);
      if (done) controller.close();
    },
    async pull(controller) {
      if (done) return;
      const r = await (pending || reader.read());
      pending = null;
      if (r.done) { done = true; controller.close(); } else controller.enqueue(r.value);
    },
    cancel(reason) { return reader.cancel(reason); },
  });
  return {
    response: new Response(replay, { status: response.status, statusText: response.statusText, headers: response.headers }),
  };
}
