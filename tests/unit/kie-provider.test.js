import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { upstream, saveRequestUsage, handleVideoGet } = vi.hoisted(() => ({
  upstream: vi.fn(),
  saveRequestUsage: vi.fn(async () => {}),
  handleVideoGet: vi.fn(async () => new Response("{}")),
}));
vi.mock("@/lib/usageDb.js", () => ({
  trackPendingRequest: vi.fn(),
  appendRequestLog: vi.fn(async () => {}),
  saveRequestDetail: vi.fn(async () => {}),
  saveRequestUsage,
}));
vi.mock("@/sse/handlers/videoGeneration.js", () => ({ handleVideoGet, handleVideoCreate: vi.fn() }));
vi.mock("@/lib/requestLog.js", () => ({ withRequestLog: (kind, handler) => handler }));
vi.mock("open-sse/utils/proxyFetch.js", async (original) => ({ ...(await original()), proxyAwareFetch: upstream }));

import { getExecutor } from "open-sse/executors/index.js";
import { kieFormat } from "open-sse/providers/registry/kie.js";
import { getModelSupportedFormats, getModelTargetFormat } from "open-sse/config/providerModels.js";
import { PROVIDERS, PROVIDER_MODELS } from "open-sse/providers/index.js";
import { checkKieKey, kieStatus } from "open-sse/providers/kie/client.js";
import { handleImageGenerationCore } from "open-sse/handlers/imageGenerationCore.js";
import { handleVideoProxyCore } from "open-sse/handlers/videoCore.js";
import { handleTtsCore } from "open-sse/handlers/ttsCore.js";
import { handleChatCore } from "open-sse/handlers/chatCore.js";
import "../translator/registerAll.js";
import { GET as getMusic } from "@/app/api/v1/audio/music/[id]/route.js";

const credentials = { apiKey: "test-key-123456" };
const kie = getExecutor("kie");
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const sse = (text) => new Response(text, { headers: { "Content-Type": "text/event-stream" } });
const run = (model, body = {}, stream = false) => kie.execute({ model, body: { model, ...body }, stream, credentials });

beforeEach(() => upstream.mockReset());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("kie chat", () => {
  it.each([
    ["claude-opus-4-8", "claude", "/anthropic/v1/messages"],
    ["grok-4-7", "openai-responses", "/grok/v1/responses"],
    ["gpt-6-sol", "openai-responses", "/openai/v1/responses"],
    ["kimi-k3", "openai-responses", "/openai/v1/responses"],
    ["deepseek-v4-1-flash", "openai-responses", "/openai/v1/responses"],
    ["gpt-5-2", "openai", "/gpt-5-2/v1/chat/completions"],
    ["gemini-3-1-pro", "openai", "/gemini-3.1-pro/v1/chat/completions"],
    ["gemini-3-pro", "openai", "/gemini-3-pro/v1/chat/completions"],
    ["gemini-4-neon", "openai", "/gemini-4-neon-openai/v1/chat/completions"],
  ])("routes %s", (model, format, path) => {
    expect(kieFormat(model)).toBe(format);
    expect(getModelTargetFormat("kie", model)).toBe(format);
    expect(getModelSupportedFormats("kie", model)).toEqual([format]);
    expect(kie.buildUrl(model)).toBe(`https://api.kie.ai${path}`);
  });

  it("keeps the family format for hand-added ids and refuses ids that change the path", () => {
    expect(getModelTargetFormat("kie", "claude-opus-9")).toBe("claude");
    expect(() => kie.buildUrl("../api/v1/jobs/createTask?x=")).toThrow(/Model tidak dikenal/);
    expect(PROVIDERS.kie.transports.map((t) => t.format)).toEqual(["openai-responses"]);
    expect(PROVIDER_MODELS.kie.find((m) => m.id === "suno-v6").kind).toBe("music");
    expect(PROVIDER_MODELS.kie.find((m) => m.id === "elevenlabs-v4").kind).toBe("tts");
  });

  it("shapes requests per family", () => {
    const claude = kie.transformRequest("claude-fable-5-2", { top_p: 0.5, tool_choice: { type: "any" } }, false, credentials);
    expect(claude).toMatchObject({ stream: false, tool_choice: { type: "auto" } });
    expect(claude.top_p).toBeUndefined();
    expect(kie.buildHeaders(credentials, false, "", "claude-fable-5-2", claude)).toMatchObject({
      Authorization: "Bearer test-key-123456",
      "anthropic-version": "2023-06-01",
    });
    expect(kie.transformRequest("gpt-6-sol", { stream: true, reasoning: { effort: "minimal" } }, false, credentials))
      .toMatchObject({ stream: true, reasoning: { effort: "low" } });
    expect(kie.transformRequest("gemini-4-neon", { reasoning_effort: "max" }, true, credentials))
      .toMatchObject({ stream: true, reasoning_effort: "xhigh", stream_options: { include_usage: true } });
  });

  it.each([
    [{ code: 500, msg: "boom" }, 502],
    [{ code: 433, msg: "sub-key limit" }, 402],
    [{ code: 402, msg: "no credits" }, 402],
    [{ code: 422, msg: "bad input" }, 400],
    [{ code: 455, msg: "maintenance" }, 503],
    [{ error: { type: "rate_limit_error", message: "slow down" } }, 429],
  ])("turns a 200 answer %j into %i", async (body, status) => {
    upstream.mockResolvedValue(json(body));
    const { response } = await run("gpt-6-sol");
    expect(response.status).toBe(status);
    expect((await response.json()).error.message).toBe(body.msg || body.error.message);
  });

  it("catches an error sent as the first SSE event", async () => {
    upstream.mockResolvedValue(sse('data: {"code":429,"msg":"too many"}\n\n'));
    const { response } = await run("gemini-4-neon", {}, true);
    expect(response.status).toBe(429);
  });

  it("passes a live stream through without waiting for its end", async () => {
    let controller;
    const body = new ReadableStream({ start(c) { controller = c; } });
    upstream.mockResolvedValue(new Response(body, { headers: { "Content-Type": "text/event-stream" } }));
    const first = 'event: response.created\ndata: {"type":"response.created","response":{"error":null,"output":[]}}\n\n';
    const last = 'data: {"type":"response.completed"}\n\n';
    const pending = run("gpt-6-sol", {}, true);
    controller.enqueue(new TextEncoder().encode(first));
    const { response } = await pending; // resolves while the stream is still open
    controller.enqueue(new TextEncoder().encode(last));
    controller.close();
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(first + last);
  });

  it("leaves a normal JSON answer alone", async () => {
    const answer = { choices: [{ message: { content: "hi" } }], usage: { prompt_tokens: 1, completion_tokens: 1 } };
    upstream.mockResolvedValue(json(answer));
    const { response } = await run("gpt-5-2");
    expect(await response.json()).toEqual(answer);
  });

  it("checks a key with the credit balance, reading the code in the body", async () => {
    expect(await checkKieKey("k", async () => json({ code: 200, data: 12 }))).toEqual({ valid: true, error: null });
    expect(await checkKieKey("k", async () => json({ code: 401, msg: "no" }))).toEqual({ valid: false, error: "Invalid API key" });
    expect(kieStatus(505)).toBe(503);
  });
});

const events = (...list) => sse(list.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""));
const UPSTREAM_ANSWERS = {
  claude: () => json({
    id: "m1", type: "message", role: "assistant", model: "x", content: [{ type: "text", text: "ok" }],
    stop_reason: "end_turn", usage: { input_tokens: 11, output_tokens: 7 },
  }),
  openai: () => json({
    id: "c1", object: "chat.completion", choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
    usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
  }),
  "openai-responses": () => events(
    { type: "response.created", response: { id: "r1", object: "response", output: [] } },
    { type: "response.output_item.done", output_index: 0, item: { type: "message", role: "assistant", content: [{ type: "output_text", text: "ok" }] } },
    { type: "response.completed", response: { id: "r1", object: "response", status: "completed", usage: { input_tokens: 11, output_tokens: 7, total_tokens: 18 } } },
  ),
};

describe("kie chat through chatCore", () => {
  it.each(["claude-sonnet-5", "gemini-4-neon", "gpt-6-sol"])("answers %s and records real usage", async (model) => {
    saveRequestUsage.mockClear();
    upstream.mockResolvedValue(UPSTREAM_ANSWERS[kieFormat(model)]());
    const body = { model: `kie/${model}`, stream: false, messages: [{ role: "user", content: "hi" }] };
    const result = await handleChatCore({
      body,
      modelInfo: { provider: "kie", model },
      credentials: { ...credentials },
      clientRawRequest: { endpoint: "/v1/chat/completions", headers: {}, body },
    });
    expect((await result.response.json()).choices[0].message.content).toContain("ok");
    const [url, options] = upstream.mock.calls[0];
    expect(url).toBe(kie.buildUrl(model));
    expect(JSON.parse(options.body).model).toBe(model);
    await vi.waitFor(() => expect(saveRequestUsage).toHaveBeenCalled());
    expect(saveRequestUsage.mock.calls[0][0].tokens).toMatchObject({ completion_tokens: 7 });
  });
});

it("polls /v1/audio/music with Kie unless told otherwise", async () => {
  await getMusic(new Request("http://x/api/v1/audio/music/t1"), { params: Promise.resolve({ id: "t1" }) });
  expect(new URL(handleVideoGet.mock.calls[0][0].url).searchParams.get("provider")).toBe("kie");
  expect(handleVideoGet.mock.calls[0][1]).toBe("t1");
});

// Answers createTask with a task id, then each poll with the next state.
function kieTasks(...states) {
  const fetchMock = vi.fn(async (url) => {
    if (url.endsWith("/jobs/createTask")) return json({ code: 200, data: { taskId: "t1" } });
    if (url.includes("/jobs/recordInfo")) return json({ code: 200, data: states.length > 1 ? states.shift() : states[0] });
    return new Response("FILE", { headers: { "Content-Type": "audio/mpeg" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
const done = (...urls) => ({ state: "success", resultJson: JSON.stringify({ resultUrls: urls }) });

async function settle(promise, ms = 5000) {
  await vi.advanceTimersByTimeAsync(ms);
  return promise;
}

const image = (body = {}) => handleImageGenerationCore({
  body: { prompt: "kucing", ...body },
  modelInfo: { provider: "kie", model: "nano-banana-2" },
  credentials,
});

describe("kie image", () => {
  beforeEach(() => vi.useFakeTimers());

  it("waits for the task and returns urls", async () => {
    const fetchMock = kieTasks({ state: "generating" }, done("https://x.test/a.png"));
    const result = await settle(image());
    expect((await result.response.json()).data).toEqual([{ url: "https://x.test/a.png" }]);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ model: "nano-banana-2", input: { prompt: "kucing" } });
  });

  it("returns b64_json when asked", async () => {
    kieTasks(done("https://x.test/a.png"));
    const result = await settle(image({ response_format: "b64_json" }));
    expect((await result.response.json()).data).toEqual([{ b64_json: Buffer.from("FILE").toString("base64") }]);
  });

  it("fails on a failed task and on a result without https urls", async () => {
    kieTasks({ state: "fail", failMsg: "ditolak" });
    expect(await settle(image())).toMatchObject({ success: false, status: 502 });
    kieTasks(done("http://x.test/a.png"));
    expect(await settle(image())).toMatchObject({ success: false, status: 502 });
  });

  it("answers 504 after 95 s", async () => {
    kieTasks({ state: "waiting" });
    const result = await settle(image(), 95001);
    expect(result).toMatchObject({ success: false, status: 504 });
    expect(result.error).toContain("95 detik");
  });

  it("refuses more than one image and input images before spending anything", async () => {
    const fetchMock = kieTasks(done("https://x.test/a.png"));
    expect(await image({ n: 2 })).toMatchObject({ status: 400 });
    expect(await image({ image: "https://x.test/in.png" })).toMatchObject({ status: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

const create = (body) => handleVideoProxyCore({
  provider: "kie", action: "generations", rawBody: JSON.stringify(body), contentType: "application/json", credentials,
});
const poll = (requestId = "t1") => handleVideoProxyCore({ provider: "kie", requestId, credentials });
const answer = async (data) => {
  vi.stubGlobal("fetch", vi.fn(async () => json({ code: 200, data })));
  return (await poll()).response.json();
};

describe("kie video and music", () => {
  it("creates a job", async () => {
    const fetchMock = kieTasks();
    const result = await create({ model: "veo-3-1-lite", prompt: "ombak", aspect_ratio: "9:16" });
    expect(await result.response.json()).toEqual({ id: "t1", request_id: "t1", status: "queued" });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ model: "veo-3-1", input: { prompt: "ombak", aspect_ratio: "9:16", duration: 8 } });
  });

  it("reports an error sent with HTTP 200 and a create without a task id", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ code: 402, msg: "Credits insufficient" })));
    expect(await create({ model: "suno-v6", prompt: "lagu" })).toMatchObject({ success: false, status: 402 });
    vi.stubGlobal("fetch", vi.fn(async () => json({ code: 200, data: {} })));
    expect(await create({ model: "suno-v6", prompt: "lagu" })).toMatchObject({ success: false, status: 502 });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>oops</html>")));
    expect(await create({ model: "suno-v6", prompt: "lagu" })).toMatchObject({ success: false, status: 502 });
  });

  it("rejects a bad request without calling Kie", async () => {
    const fetchMock = kieTasks();
    expect(await create({ model: "nano-banana-2", prompt: "x" })).toMatchObject({ status: 400 });
    expect(await create({ model: "veo-3-1-lite", prompt: "x", duration: 60 })).toMatchObject({ status: 400 });
    expect(await create({ model: "veo-3-1-lite", prompt: "x", image_url: "https://x.test/a.png" })).toMatchObject({ status: 400 });
    expect(await poll("a&b=c")).toMatchObject({ status: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps every task state", async () => {
    expect(await answer({ state: "queuing" })).toEqual({ id: "t1", status: "queued" });
    expect(await answer({ state: "something-new" })).toEqual({ id: "t1", status: "in_progress" });
    expect(await answer({ ...done("https://x.test/v.mp4"), model: "veo-3-1" }))
      .toEqual({ id: "t1", status: "completed", video: { url: "https://x.test/v.mp4" } });
    expect(await answer({
      state: "success",
      model: "ai-music-api/generate",
      response: { data: [{ audio_url: "https://x.test/s.mp3", stream_audio_url: "https://x.test/live", title: "Lagu", duration: 61.5 }] },
    })).toEqual({ id: "t1", status: "completed", audio: [{ url: "https://x.test/s.mp3", title: "Lagu", duration: 61.5 }] });
    expect(await answer({ state: "fail", failMsg: "sensitive" })).toMatchObject({ status: "failed", error: { message: "Pembuatan gagal: sensitive" } });
    expect(await answer({ state: "success", resultJson: "{}" })).toMatchObject({ status: "failed" });
  });

  it("does not report a poll 404 as an account failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ code: 404, msg: "not found" })));
    expect(await poll()).toMatchObject({ success: false, status: 400 });
  });
});

const speak = (options = {}, model = "elevenlabs-v4") => handleTtsCore({
  provider: "kie", model, input: "Halo", credentials, responseFormat: "json", options,
});

describe("kie speech", () => {
  beforeEach(() => vi.useFakeTimers());

  it("returns the audio", async () => {
    const fetchMock = kieTasks(done("https://x.test/a.mp3"));
    const result = await settle(speak({ voice: "sarah" }));
    expect(await result.response.json()).toMatchObject({ audio: Buffer.from("FILE").toString("base64"), format: "mp3" });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).input).toEqual({ text: "Halo", voice: "EXAVITQu4vr4xnSDxMaL" });
  });

  it("keeps the status of a refusal", async () => {
    kieTasks(done("https://x.test/a.mp3"));
    expect(await speak({ voice: "nobody" })).toMatchObject({ success: false, status: 400 });
    vi.stubGlobal("fetch", vi.fn(async () => json({ code: 429, msg: "slow" })));
    expect(await speak()).toMatchObject({ success: false, status: 429 });
  });
});
