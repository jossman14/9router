// Pluggable prompt-skill registry (idea from thunderkex/9router-extended).
// A skill is a system-prompt snippet, optionally with slider parameters that are
// interpolated as {key}. Bundled skills ship read-only; custom skills live in the
// settings row. Nothing here touches the filesystem or runs code: the extended
// fork's hook.js / install_command paths were left out on purpose (RCE over the
// public dashboard).

import { BUNDLED_SKILLS } from "./bundled.js";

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
    ...BUNDLED_SKILLS.map((s) => ({ ...s, builtin: true })),
    ...custom.map((s) => ({ ...s, builtin: false })),
  ].map((s) => {
    const st = states[s.id] || {};
    const config = Object.fromEntries((s.config_schema || []).map((c) => [c.key, sliderValue(c, st.config?.[c.key])]));
    return { ...s, enabled: st.enabled === true, config };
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

/** Prompts for every enabled skill, in list order. */
export function activeSkillPrompts(settings) {
  return listSkills(settings).filter((s) => s.enabled && s.prompt).map((s) => ({ id: s.id, text: renderSkillPrompt(s) }));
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
  return { skill: { id, name, description: str(input.description, 500), prompt, config_schema } };
}

