import { describe, it, expect } from "vitest";
import { bufferComboStream } from "../../open-sse/services/comboBuffer.js";
import { handleComboChat } from "../../open-sse/services/combo.js";

const enc = new TextEncoder();
const sse = (...frames) => new Response(new ReadableStream({
  start(c) { for (const f of frames) c.enqueue(enc.encode(f)); c.close(); },
}), { status: 200, headers: { "content-type": "text/event-stream" } });

const TEXT = (t) => `data: {"choices":[{"index":0,"delta":{"content":"${t}"}}]}\n\n`;
const DROP = 'data: {"error":{"message":"Koneksi terputus sebelum respons selesai. Mohon coba lagi. (srbyte.id)","type":"service_unavailable"}}\n\n';
const DONE = "data: [DONE]\n\n";
const log = { info() {}, warn() {}, debug() {}, error() {} };

describe("bufferComboStream", () => {
  it("flags an error frame that arrives after text", async () => {
    const r = await bufferComboStream(sse(TEXT("half an "), TEXT("answer"), DROP));
    expect(r.ok).toBe(false);
    expect(r.status).toBe(503);
    expect(r.error).toMatch(/Koneksi terputus/);
  });

  it("replays a complete answer byte for byte", async () => {
    const r = await bufferComboStream(sse(TEXT("a"), TEXT("b"), DONE));
    expect(r.ok).toBe(true);
    expect(await r.response.text()).toBe(TEXT("a") + TEXT("b") + DONE);
  });

  it("treats a broken connection mid-answer as a failure", async () => {
    let n = 0;
    const res = new Response(new ReadableStream({
      pull(c) { if (n++ === 0) c.enqueue(enc.encode(TEXT("x"))); else c.error(new Error("socket hang up")); },
    }), { headers: { "content-type": "text/event-stream" } });
    const r = await bufferComboStream(res);
    expect(r).toMatchObject({ ok: false, status: 502 });
  });

  it("passes through live once the time limit is hit", async () => {
    let c;
    const res = new Response(new ReadableStream({ start(ctrl) { c = ctrl; c.enqueue(enc.encode(TEXT("slow"))); } }), { headers: { "content-type": "text/event-stream" } });
    const r = await bufferComboStream(res, { maxMs: 50 });
    expect(r).toMatchObject({ ok: true, live: true });
    c.enqueue(enc.encode(DONE)); c.close();
    expect(await r.response.text()).toBe(TEXT("slow") + DONE);
  });
});

describe("combo failover on mid-stream drop", () => {
  it("moves to the next member when the first one breaks mid-answer", async () => {
    const calls = [];
    const res = await handleComboChat({
      body: { messages: [{ role: "user", content: "hi" }], stream: true },
      models: ["a/m1", "b/m2"],
      handleSingleModel: async (_b, m) => { calls.push(m); return m === "a/m1" ? sse(TEXT("half"), DROP) : sse(TEXT("full answer"), DONE); },
      log, comboName: "t-buffer", comboStrategy: "fallback", bufferStream: true,
    });
    expect(calls).toEqual(["a/m1", "b/m2"]);
    expect(await res.text()).toContain("full answer");
  });

  it("does not buffer when disabled", async () => {
    const calls = [];
    const res = await handleComboChat({
      body: { messages: [{ role: "user", content: "hi" }], stream: true },
      models: ["a/m1", "b/m2"],
      handleSingleModel: async (_b, m) => { calls.push(m); return sse(TEXT("half"), DROP); },
      log, comboName: "t-nobuffer", comboStrategy: "fallback", bufferStream: false,
    });
    expect(calls).toEqual(["a/m1"]);
    expect(await res.text()).toContain("Koneksi terputus");
  });
});
