import { describe, it, expect } from "vitest";
import { peekSseError } from "../../open-sse/handlers/chatCore/peekSseError.js";

const sse = (...frames) => new Response(new ReadableStream({
  start(c) { for (const f of frames) c.enqueue(new TextEncoder().encode(f)); c.close(); },
}), { status: 200, headers: { "content-type": "text/event-stream" } });

const SRBYTE_503 = 'data: {"error":{"message":"Koneksi terputus sebelum respons selesai. Mohon coba lagi.","type":"service_unavailable"}}\n\n';
const ROLE = 'data: {"choices":[{"index":0,"delta":{"role":"assistant","content":""}}]}\n\n';
const TEXT = 'data: {"choices":[{"index":0,"delta":{"content":"hi"}}]}\n\n';

describe("peekSseError", () => {
  it("reports an error frame sent before any output as 503", async () => {
    const r = await peekSseError(sse(": keepalive\n\n", ROLE, SRBYTE_503));
    expect(r.status).toBe(503);
    expect(r.error).toMatch(/Koneksi terputus/);
  });

  it("passes the stream through untouched once output started", async () => {
    const r = await peekSseError(sse(ROLE, TEXT, SRBYTE_503, "data: [DONE]\n\n"));
    expect(r.error).toBeUndefined();
    expect(await r.response.text()).toBe(ROLE + TEXT + SRBYTE_503 + "data: [DONE]\n\n");
  });

  it("treats a read failure before output as a 502", async () => {
    const res = new Response(new ReadableStream({ pull(c) { c.error(new Error("socket hang up")); } }));
    const r = await peekSseError(res);
    expect(r.status).toBe(502);
  });
});
