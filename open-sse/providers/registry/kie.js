import { MEDIA } from "../kie/index.js";

// Wire format by model family. Also used for ids added by hand.
export function kieFormat(model) {
  if (model.startsWith("claude-")) return "claude";
  if (/^(grok|gpt|kimi|deepseek)-/.test(model) && model !== "gpt-5-2") return "openai-responses";
  return "openai";
}

const WORDS = { gpt: "GPT", deepseek: "DeepSeek" };

const chat = (id) => {
  const format = kieFormat(id);
  const name = id.replace(/(\d)-(?=\d)/g, "$1.").split("-").map((w) => WORDS[w] || w[0].toUpperCase() + w.slice(1)).join(" ");
  return { id, name, targetFormat: format, supportedFormats: [format] };
};

const CHAT = [
  "claude-opus-5-6", "claude-opus-5-5", "claude-opus-5", "claude-opus-4-8", "claude-opus-4-7", "claude-opus-4-6", "claude-opus-4-5",
  "claude-sonnet-5-6", "claude-sonnet-5-5", "claude-sonnet-5", "claude-sonnet-4-6", "claude-sonnet-4-5",
  "claude-fable-5-2", "claude-fable-5", "claude-haiku-5-5", "claude-haiku-4-5",
  "gpt-6-3-astra", "gpt-6-2-astra", "gpt-6-2-sol", "gpt-6-1-sol", "gpt-6-1-terra", "gpt-6-astra", "gpt-6-sol",
  "gpt-5-6-sol", "gpt-5-6-terra", "gpt-5-6-luna", "gpt-5-2",
  "gemini-4-argon", "gemini-4-neon", "gemini-4-carbon", "gemini-4-hydrogen",
  "gemini-3-8-flash", "gemini-3-7-flash", "gemini-3-6-flash", "gemini-3-1-pro", "gemini-3-pro",
  "grok-4-7", "grok-4-6", "grok-4-5",
  "kimi-k3-1-pro", "kimi-k3", "deepseek-v4-1-flash",
];

export default {
  id: "kie",
  priority: 180,
  alias: "kie",
  display: {
    name: "Kie.ai",
    icon: "hub",
    color: "#6366F1",
    textIcon: "KIE",
    website: "https://kie.ai",
    notice: {
      text: "Pay-per-use credits for chat, image, video, speech and music models.",
      apiKeyUrl: "https://kie.ai/api-key",
    },
  },
  category: "apikey",
  authType: "apikey",
  authModes: ["apikey"],
  // KieExecutor picks the URL per model family.
  transport: {
    baseUrl: "https://api.kie.ai",
    validateUrl: "https://api.kie.ai/api/v1/chat/credit",
  },
  // Declared for thinkingFormat: reasoning must be shaped as `reasoning.effort` on the Responses wire.
  transports: [
    { format: "openai-responses", thinkingFormat: "openai-responses", baseUrl: "https://api.kie.ai/openai/v1/responses" },
  ],
  models: [
    ...CHAT.map(chat),
    ...MEDIA.map(({ id, name, kind }) => ({ id, name, kind: kind === "audio" ? "tts" : kind })),
  ],
  serviceKinds: ["llm", "image", "video", "tts", "music"],
  imageConfig: { baseUrl: "https://api.kie.ai/api/v1/jobs/createTask", authType: "apikey", authHeader: "bearer" },
  ttsConfig: {
    baseUrl: "https://api.kie.ai/api/v1/jobs/createTask",
    authType: "apikey",
    authHeader: "bearer",
    // The dashboard playground preselects the first of these.
    models: MEDIA.filter((m) => m.kind === "audio").map(({ id, name }) => ({ id, name })),
  },
  videoConfig: { baseUrl: "https://api.kie.ai/api/v1/jobs" },
  musicConfig: { baseUrl: "https://api.kie.ai/api/v1/jobs" },
};
