// What keeps a Kie answer from costing more than the customer pays.
import { expect, it, vi } from "vitest";
const { upstream } = vi.hoisted(() => ({ upstream: vi.fn() }));
vi.mock("open-sse/utils/proxyFetch.js", async (original) => ({ ...(await original()), proxyAwareFetch: upstream }));

import { KieExecutor } from "open-sse/executors/kie.js";
import { canonicalizeUsage } from "open-sse/utils/usageTracking.js";

const kie = new KieExecutor();
const run = (model, body, stream = false) => kie.execute({ model, body, stream, credentials: { apiKey: "k" } });
const answer = (text, init) => upstream.mockImplementation(async () => new Response(text, init));

it("hides what Kie charged, also when a chunk ends inside the field", async () => {
  const parts = ['data: {"choices":[{"delta":{"content":"a"}}],"credits_con', 'sumed":0.35,"id":"x"}\n\ndata: {"credits_consumed":1,"id":"y"}\n\n'];
  answer(new ReadableStream({ start(c) { for (const p of parts) c.enqueue(new TextEncoder().encode(p)); c.close(); } }), { headers: { "content-type": "text/event-stream" } });
  expect(await (await run("gemini-4-neon", { messages: [] }, true)).response.text())
    .toBe('data: {"choices":[{"delta":{"content":"a"}}],"id":"x"}\n\ndata: {"id":"y"}\n\n');
});

it("keeps a real error status", async () => {
  answer('{"error":{"type":"billing_error","message":"no"}}', { status: 402 });
  expect((await run("claude-opus-5", { messages: [] })).response.status).toBe(402);
});

it("sends only the client's own tools, a limit Gemini obeys and short cache writes", () => {
  const fn = (name) => ({ type: "function", function: { name } });
  const gemini = kie.transformRequest("gemini-4-neon", { messages: [], max_tokens: 50, tools: [fn("googleSearch"), fn("cuaca")] }, false, {});
  expect(gemini).toMatchObject({ max_completion_tokens: 50, tools: [fn("cuaca")] });
  expect(gemini).not.toHaveProperty("max_tokens");
  expect(kie.transformRequest("gemini-4-neon", { messages: [], tools: [fn("googleSearch")], tool_choice: "auto" }, false, {})).not.toHaveProperty("tools");
  const claude = kie.transformRequest("claude-opus-5", { messages: [], system: [{ type: "text", text: "s", cache_control: { type: "ephemeral", ttl: "1h" } }] }, false, {});
  expect(claude.system[0].cache_control).toEqual({ type: "ephemeral" });
});

it("refuses tools for the model that invents their results", async () => {
  expect((await run("gpt-5-2", { messages: [], tools: [{ type: "function" }] })).response.status).toBe(400);
});

it("counts Claude cache tokens once", () => {
  const usage = { input_tokens: 100, output_tokens: 5, cache_read_input_tokens: 1500 };
  expect(canonicalizeUsage(usage).prompt_tokens).toBe(1600);
  expect(canonicalizeUsage({ ...usage, prompt_tokens: 1600, completion_tokens: 5 })).toMatchObject({ prompt_tokens: 1600, cached_tokens: 1500 });
});
