import { DefaultExecutor } from "./default.js";
import { kieFormat } from "../providers/registry/kie.js";
import { kieStatus } from "../providers/kie/client.js";
import { getCapabilitiesForModel } from "../providers/capabilities.js";
import { ANTHROPIC_API_VERSION } from "../providers/shared.js";
import { STREAM_STALL_TIMEOUT_MS } from "../config/runtimeConfig.js";
import { buildErrorBody, extractEmbeddedBodyError } from "../utils/error.js";

const HOST = "https://api.kie.ai";
const GEMINI_PATHS = { "gemini-3-1-pro": "gemini-3.1-pro", "gemini-3-pro": "gemini-3-pro" };

function chatPath(model) {
  // The id lands in the URL path: never let it point somewhere else on the host.
  if (!/^[a-z0-9]+([.-][a-z0-9]+)*$/i.test(model)) throw new Error(`Model tidak dikenal: ${model}`);
  const format = kieFormat(model);
  if (format === "claude") return "/anthropic/v1/messages";
  if (format === "openai-responses") return model.startsWith("grok-") ? "/grok/v1/responses" : "/openai/v1/responses";
  if (model === "gpt-5-2") return "/gpt-5-2/v1/chat/completions";
  return `/${GEMINI_PATHS[model] || `${model}-openai`}/v1/chat/completions`;
}

// Effort levels differ by family, and none of them can switch reasoning off.
function clampEffort(model, effort) {
  if (effort === "none" || effort === "minimal") return "low";
  if (model === "gpt-5-2") return effort === "low" ? "low" : "high";
  if (model.startsWith("kimi-") && (effort === "xhigh" || effort === "max")) return "high";
  if ((model.startsWith("grok-") || model.startsWith("gemini-")) && effort === "max") return "xhigh";
  return effort;
}

// Kie reports failures with HTTP 200: {"code":4xx|5xx,"msg":…}, as JSON or as the first SSE event.
function findFailure(text) {
  const head = text.trimStart();
  let json;
  try {
    json = JSON.parse(head.startsWith("{") ? head : /^data:(.*)$/m.exec(head)?.[1]);
  } catch {
    return null;
  }
  if (!json || json.choices?.length || json.content?.length || json.output?.length) return null;
  if (Number(json.code) && Number(json.code) !== 200) {
    return { status: kieStatus(json.code), message: json.msg || json.message || `Kie error ${json.code}` };
  }
  const message = extractEmbeddedBodyError(json);
  if (!message) return null;
  const { code, status, type } = json.error;
  const label = `${type} ${code}`;
  const named = /rate.?limit/i.test(label) ? 429 : /overload|unavailable/i.test(label) ? 503
    : /authentication/i.test(label) ? 401 : /invalid_request/i.test(label) ? 400 : 502;
  const numeric = Number(code ?? status);
  return { status: numeric >= 400 ? kieStatus(numeric) : named, message };
}

// Reads only up to the first SSE event (a JSON body is read whole); the stream itself passes through.
async function unwrapKie(response) {
  if (!response?.body) return response;
  if (!response.ok) { // a real error status: keep it, except Kie's own codes
    const status = response.status < 500 ? kieStatus(response.status) : response.status;
    return new Response(response.body, { status: [455, 505].includes(status) ? 503 : status, headers: response.headers });
  }
  const [head, body] = response.body.tee();
  const reader = head.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let timer;
  const stalled = new Promise((resolve) => { timer = setTimeout(resolve, STREAM_STALL_TIMEOUT_MS); });
  while (text.length < 1e6) {
    const chunk = await Promise.race([reader.read(), stalled]);
    if (!chunk || chunk.done) break;
    text += decoder.decode(chunk.value, { stream: true });
    if (!text.trimStart().startsWith("{") && /^data:.*\n/m.test(text)) break;
  }
  clearTimeout(timer);
  reader.cancel().catch(() => {});

  const failure = findFailure(text);
  if (!failure) return new Response(body.pipeThrough(hideCost()), { status: response.status, statusText: response.statusText, headers: response.headers });
  body.cancel().catch(() => {});
  return new Response(JSON.stringify(buildErrorBody(failure.status, String(failure.message).slice(0, 500))), {
    status: failure.status,
    headers: { "Content-Type": "application/json" },
  });
}

// Kie adds what the account paid to every answer; a client has no business seeing it. Works on whole lines.
function hideCost() {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const strip = (s) => s.replace(/,\s*"credits_consumed":\s*[\d.eE+-]+|"credits_consumed":\s*[\d.eE+-]+\s*,?/g, "");
  let tail = "";
  return new TransformStream({
    transform(chunk, controller) {
      tail += decoder.decode(chunk, { stream: true });
      const end = tail.lastIndexOf("\n") + 1;
      if (!end) return;
      controller.enqueue(encoder.encode(strip(tail.slice(0, end))));
      tail = tail.slice(end);
    },
    flush(controller) {
      tail += decoder.decode();
      if (tail) controller.enqueue(encoder.encode(strip(tail)));
    },
  });
}

// Function tools and Kie's hosted ones exclude each other; and these names would run a paid search there.
function clientTools(model, tools) {
  const kinds = model.startsWith("gpt-") ? ["function", "custom"] : ["function"];
  const safe = tools.filter((t) => t?.type !== "function" || !/^(googleSearch|web_search)$/.test(t.function?.name ?? t.name));
  const own = safe.filter((t) => kinds.includes(t?.type));
  return own.length ? own : safe.length ? safe : undefined;
}

export class KieExecutor extends DefaultExecutor {
  constructor() {
    super("kie");
  }

  buildUrl(model) {
    return `${HOST}${chatPath(model)}`;
  }

  buildHeaders(credentials, stream, url, model, body) {
    const headers = super.buildHeaders(credentials, stream, url, model, body);
    if (kieFormat(model) === "claude") headers["anthropic-version"] = ANTHROPIC_API_VERSION;
    return headers;
  }

  transformRequest(model, body, stream, credentials) {
    const out = { ...super.transformRequest(model, body, stream, credentials) };
    // Kie streams by default on some endpoints, so always say what we expect.
    if (out.stream === undefined) out.stream = stream;
    if (out.reasoning?.effort) out.reasoning = { ...out.reasoning, effort: clampEffort(model, out.reasoning.effort) };
    if (out.reasoning_effort) out.reasoning_effort = clampEffort(model, out.reasoning_effort);
    const format = kieFormat(model);
    if (format !== "claude" && Array.isArray(out.tools)) {
      out.tools = clientTools(model, out.tools);
      if (!out.tools) { delete out.tools; delete out.tool_choice; }
    }
    // The only output limit Kie's Gemini listens to.
    if (model.startsWith("gemini-") && out.max_tokens) {
      out.max_completion_tokens ??= out.max_tokens;
      delete out.max_tokens;
    }
    // Billing needs real usage from streamed chat completions.
    if (format === "openai" && out.stream) out.stream_options = { ...out.stream_options, include_usage: true };
    // Always-thinking Claude models answer 400 to sampling knobs and forced tool use.
    if (format === "claude" && getCapabilitiesForModel("kie", model).thinkingCanDisable === false) {
      delete out.temperature;
      delete out.top_p;
      delete out.top_k;
      if (out.tool_choice?.type === "any" || out.tool_choice?.type === "tool") out.tool_choice = { type: "auto" };
    }
    // One-hour cache writes cost double the listed rate.
    if (format === "claude") return JSON.parse(JSON.stringify(out, (k, v) => (k === "cache_control" && v?.ttl ? { type: v.type } : v)));
    return out;
  }

  async execute(args) {
    // Tried: it ignores tools and invents their results.
    if (args.model === "gpt-5-2" && args.body?.tools?.length) {
      const body = JSON.stringify(buildErrorBody(400, "Model ini tidak mendukung tools. Pilih model lain."));
      return { response: new Response(body, { status: 400, headers: { "Content-Type": "application/json" } }), url: this.buildUrl(args.model), headers: {}, transformedBody: args.body };
    }
    const result = await super.execute(args);
    return { ...result, response: await unwrapKie(result.response) };
  }
}
