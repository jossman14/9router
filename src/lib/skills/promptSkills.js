// Pluggable prompt-skill registry (idea from thunderkex/9router-extended).
// A skill is a system-prompt snippet, optionally with slider parameters that are
// interpolated as {key}. Bundled skills ship read-only; custom skills live in the
// settings row. Nothing here touches the filesystem or runs code: the extended
// fork's hook.js / install_command paths were left out on purpose (RCE over the
// public dashboard).

import { BUNDLED_SKILLS } from "./bundled.js";
import { buildIndex, scoreQuery, lastUserText, isTrivialQuery } from "./tfidf.js";
import { matchEccSkills } from "./ecc.js";
import { readHermesMemory, formatMemoryBlock } from "./hermesMemory.js";

// Routing hints for the bundled skills in "smart" mode.
const BUNDLED_KEYWORDS = {
  "taste-skill": ["ui", "frontend", "design", "css", "layout", "component", "landing page", "tailwind", "react", "dashboard"],
  "human-handwritten": ["write", "writing", "prose", "essay", "article", "copy", "blog", "email"],
  "watermarks-remover": ["watermark", "unicode", "invisible characters", "clean text", "ai detection"],
  "commit-lint": ["commit", "git", "conventional commits", "changelog", "commit message"],
  "human-commit": ["commit", "git", "commit message"],
};
export const DEFAULT_THRESHOLD = 0.35;
// The ECC catalog is large, so loose matches are common; good matches score 0.65+.
export const ECC_DEFAULT_THRESHOLD = 0.6;

export const SKILL_ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const MAX_PROMPT = 8000;
const MAX_TEXT = 200;
const MAX_SLIDERS = 8;

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

function sliderValue(cfg, raw) {
  const n = Number(raw);
  return Number.isFinite(n) ? clamp(Math.round(n), cfg.min, cfg.max) : cfg.default;
}

/** All skills (bundled + custom) merged with their saved state. */
export function listSkills(settings = {}) {
  const states = settings.skillStates || {};
  const custom = Array.isArray(settings.customSkills) ? settings.customSkills : [];
  return [
    ...BUNDLED_SKILLS.map((s) => ({ ...s, keywords: BUNDLED_KEYWORDS[s.id] || [], builtin: true })),
    ...custom.map((s) => ({ ...s, builtin: false })),
  ].map((s) => {
    const st = states[s.id] || {};
    const config = Object.fromEntries((s.config_schema || []).map((c) => [c.key, sliderValue(c, st.config?.[c.key])]));
    const threshold = Number.isFinite(Number(st.threshold)) ? clamp(Number(st.threshold), 0.05, 1) : DEFAULT_THRESHOLD;
    return { ...s, enabled: st.enabled === true, mode: st.mode === "smart" ? "smart" : "always", threshold, config };
  });
}

/** Prompt text with {key} filled in; keys the prompt never mentions get appended. */
export function renderSkillPrompt(skill) {
  const schema = skill.config_schema || [];
  let text = skill.prompt || "";
  const unused = [];
  for (const c of schema) {
    const token = `{${c.key}}`;
    if (text.includes(token)) text = text.split(token).join(String(skill.config[c.key]));
    else unused.push(`- ${c.label || c.key}: ${skill.config[c.key]} / ${c.max}`);
  }
  if (unused.length) text += `\n\nActive Configuration:\n${unused.join("\n")}`;
  return text.trim();
}

/** Prompts for every enabled "always" skill, in list order (no routing). */
export function activeSkillPrompts(settings) {
  return listSkills(settings).filter((s) => s.enabled && s.mode === "always" && s.prompt).map((s) => ({ id: s.id, text: renderSkillPrompt(s) }));
}

export function eccSettings(settings = {}) {
  const e = settings.eccRouter || {};
  return {
    enabled: e.enabled === true,
    threshold: Number.isFinite(Number(e.threshold)) ? clamp(Number(e.threshold), 0.05, 1) : ECC_DEFAULT_THRESHOLD,
    maxSkills: Number.isFinite(Number(e.maxSkills)) ? clamp(Math.round(Number(e.maxSkills)), 1, 3) : 1,
  };
}

export function hermesSettings(settings = {}) {
  const h = settings.hermesMemory || {};
  return { enabled: h.enabled === true, keyIds: Array.isArray(h.keyIds) ? h.keyIds.filter((k) => typeof k === "string") : [] };
}

/**
 * Everything to inject for one request: "always" skills, "smart" skills whose
 * TF-IDF score against the last user message clears their threshold, ECC matches,
 * and the Hermes memory block when this API key is allowed to see it.
 * Fail-open: a routing error never blocks the request.
 */
export async function resolveSkillPrompts(settings = {}, body = null, { apiKeyId = null, log = null } = {}) {
  const out = activeSkillPrompts(settings);
  const query = lastUserText(body);
  const routed = !isTrivialQuery(query);
  try {
    const smart = listSkills(settings).filter((s) => s.enabled && s.mode === "smart" && s.prompt);
    if (routed && smart.length) {
      const byId = Object.fromEntries(smart.map((s) => [s.id, s]));
      for (const m of scoreQuery(buildIndex(smart), query)) {
        if (m.score >= byId[m.id].threshold) out.push({ id: m.id, text: renderSkillPrompt(byId[m.id]), score: m.score });
      }
    }
    const ecc = eccSettings(settings);
    if (routed && ecc.enabled) {
      for (const m of await matchEccSkills(query, ecc)) {
        out.push({ id: `ecc:${m.id}`, score: m.score, text: `--- ECC Skill: ${m.name} (auto-selected, confidence ${m.score.toFixed(2)}) ---\n${m.prompt}\n--- End ECC Skill ---` });
      }
    }
    const hermes = hermesSettings(settings);
    if (hermes.enabled && apiKeyId && hermes.keyIds.includes(apiKeyId)) {
      const block = formatMemoryBlock(await readHermesMemory());
      if (block) out.push({ id: "hermes-memory", text: block });
    }
  } catch (err) {
    log?.warn?.("SKILLS", `skill routing failed (fail-open): ${err?.message || err}`);
  }
  return out;
}

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Validate a user-supplied custom skill. Returns { skill } or { error }. */
export function validateCustomSkill(input) {
  const id = str(input?.id, 48).toLowerCase();
  if (!SKILL_ID_RE.test(id)) return { error: "id must be lowercase letters, digits and -, max 48 chars" };
  if (BUNDLED_SKILLS.some((s) => s.id === id)) return { error: "id is used by a built-in skill" };
  const name = str(input.name, MAX_TEXT);
  if (!name) return { error: "name is required" };
  const prompt = typeof input.prompt === "string" ? input.prompt.slice(0, MAX_PROMPT) : "";
  if (!prompt.trim()) return { error: "prompt is required" };

  const rawSchema = Array.isArray(input.config_schema) ? input.config_schema.slice(0, MAX_SLIDERS) : [];
  const config_schema = [];
  for (const c of rawSchema) {
    const key = str(c?.key, 32);
    if (!/^[a-z_][a-z0-9_]*$/i.test(key)) return { error: `invalid slider key "${key}"` };
    const min = Number(c.min ?? 1), max = Number(c.max ?? 10);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) return { error: `slider "${key}" needs min < max` };
    const def = Number.isFinite(Number(c.default)) ? clamp(Number(c.default), min, max) : min;
    config_schema.push({ key, type: "slider", label: str(c.label, MAX_TEXT) || key, min, max, default: def });
  }
  const keywords = (Array.isArray(input.keywords) ? input.keywords : typeof input.keywords === "string" ? input.keywords.split(",") : [])
    .map((k) => str(k, 60)).filter(Boolean).slice(0, 30);
  return { skill: { id, name, description: str(input.description, 500), prompt, keywords, config_schema } };
}

