// A 200 application/json reply to a streaming request without an error envelope
// must still be piped — the envelope check reads the body first, and piping that
// consumed body threw "ReadableStream is locked" (combo then fell through).
import { describe, it, expect, vi } from "vitest";

vi.mock("../../open-sse/handlers/chatCore/requestDetail.js", async (orig) => ({
  ...(await orig()),
  saveRequestDetail: () => Promise.resolve(),
}));

const { handleStreamingResponse } = await import("../../open-sse/handlers/chatCore/streamingHandler.js");

describe("handleStreamingResponse with a JSON body", () => {
  it("does not throw on a non-error JSON body", async () => {
    const providerResponse = new Response(
      JSON.stringify({ id: "x", object: "chat.completion", choices: [{ index: 0, message: { role: "assistant", content: "hi" }, finish_reason: "stop" }] }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
    const result = await handleStreamingResponse({
      providerResponse, provider: "openai", model: "m", sourceFormat: "openai", targetFormat: "openai",
      body: { messages: [] }, stream: true, requestStartTime: Date.now(), streamController: {},
    });
    expect(result.success).toBe(true);
    expect(result.response.body.locked).toBe(false);
  });

  it("still rejects an embedded error envelope", async () => {
    const providerResponse = new Response(JSON.stringify({ error: { message: "boom" } }), {
      status: 200, headers: { "content-type": "application/json" },
    });
    const result = await handleStreamingResponse({
      providerResponse, provider: "openai", model: "m", sourceFormat: "openai", targetFormat: "openai",
      body: { messages: [] }, stream: true, requestStartTime: Date.now(), streamController: {},
    });
    expect(result.success).toBe(false);
    expect(result.response.status).toBe(502);
  });
});

describe("chatCore stream flag", () => {
  it("forwards the resolved stream flag when the client omits it", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("../../open-sse/handlers/chatCore.js", import.meta.url), "utf8");
    expect(src).toMatch(/targetFormat === FORMATS\.OPENAI && translatedBody\.stream === undefined\) translatedBody\.stream = stream/);
  });
});
