import { describe, it, expect } from "vitest";
import { listSkills, renderSkillPrompt, activeSkillPrompts, validateCustomSkill } from "../../src/lib/skills/promptSkills.js";

describe("prompt skills", () => {
  it("bundled skills are off until enabled", () => {
    expect(activeSkillPrompts({})).toEqual([]);
    const on = activeSkillPrompts({ skillStates: { "taste-skill": { enabled: true } } });
    expect(on.map((s) => s.id)).toEqual(["taste-skill"]);
  });

  it("fills {placeholders} and appends sliders the prompt doesn't mention", () => {
    const s = { prompt: "Be {tone}.", config_schema: [{ key: "tone", min: 1, max: 5 }, { key: "x", label: "X", min: 1, max: 10 }], config: { tone: 4, x: 3 } };
    expect(renderSkillPrompt(s)).toBe("Be 4.\n\nActive Configuration:\n- X: 3 / 10");
  });

  it("clamps saved slider values to the schema range", () => {
    const [taste] = listSkills({ skillStates: { "taste-skill": { enabled: true, config: { design_variance: 99 } } } });
    expect(taste.config.design_variance).toBe(10);
  });

  it("rejects path-like ids, built-in ids and empty prompts", () => {
    expect(validateCustomSkill({ id: "../etc", name: "a", prompt: "b" }).error).toBeTruthy();
    expect(validateCustomSkill({ id: "taste-skill", name: "a", prompt: "b" }).error).toBeTruthy();
    expect(validateCustomSkill({ id: "ok", name: "a", prompt: " " }).error).toBeTruthy();
    expect(validateCustomSkill({ id: "My-Rule", name: "a", prompt: "b" }).skill.id).toBe("my-rule");
  });

  it("custom skills are listed and injected", () => {
    const { skill } = validateCustomSkill({ id: "short", name: "Short", prompt: "Answer in {n} words.", config_schema: [{ key: "n", min: 1, max: 50, default: 10 }] });
    const out = activeSkillPrompts({ customSkills: [skill], skillStates: { short: { enabled: true } } });
    expect(out).toEqual([{ id: "short", text: "Answer in 10 words." }]);
  });
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveSkillPrompts } from "../../src/lib/skills/promptSkills.js";
import { scoreQuery, buildIndex, lastUserText } from "../../src/lib/skills/tfidf.js";

const ask = (text) => ({ messages: [{ role: "system", content: "x" }, { role: "user", content: text }] });

describe("skill routing", () => {
  it("smart skills fire only on a matching topic", async () => {
    const settings = { skillStates: { "commit-lint": { enabled: true, mode: "smart" }, "taste-skill": { enabled: true, mode: "smart" } } };
    const commit = await resolveSkillPrompts(settings, ask("write a conventional commit message for this git diff"));
    expect(commit.map((s) => s.id)).toContain("commit-lint");
    expect(commit.map((s) => s.id)).not.toContain("taste-skill");
    expect(await resolveSkillPrompts(settings, ask("hi"))).toEqual([]);
  });

  it("always skills ignore the message", async () => {
    const out = await resolveSkillPrompts({ skillStates: { "commit-lint": { enabled: true } } }, ask("hi"));
    expect(out.map((s) => s.id)).toEqual(["commit-lint"]);
  });

  it("ECC router injects the best catalog match", async () => {
    const cwd = process.cwd();
    process.chdir(path.resolve(__dirname, "../.."));
    try {
      const out = await resolveSkillPrompts({ eccRouter: { enabled: true } }, ask("write playwright e2e browser tests for the login flow"));
      expect(out.length).toBe(1);
      expect(out[0].id).toMatch(/^ecc:/);
      expect(out[0].text).toContain("--- ECC Skill:");
    } finally { process.chdir(cwd); }
  });

  it("Hermes memory goes only to allowed API keys", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "hermes-"));
    fs.mkdirSync(path.join(home, "memories"));
    fs.writeFileSync(path.join(home, "memories", "MEMORY.md"), "fact one\n§\nfact two");
    process.env.HERMES_HOME = home;
    try {
      const settings = { hermesMemory: { enabled: true, keyIds: ["k1"] } };
      const allowed = await resolveSkillPrompts(settings, ask("hello there"), { apiKeyId: "k1" });
      expect(allowed.find((s) => s.id === "hermes-memory")?.text).toContain("- fact one\n- fact two");
      expect(await resolveSkillPrompts(settings, ask("hello there"), { apiKeyId: "k2" })).toEqual([]);
      expect(await resolveSkillPrompts(settings, ask("hello there"))).toEqual([]);
    } finally { delete process.env.HERMES_HOME; fs.rmSync(home, { recursive: true, force: true }); }
  });

  it("tfidf reads the last user turn across body formats", () => {
    expect(lastUserText({ contents: [{ role: "user", parts: [{ text: "gemini q" }] }] })).toBe("gemini q");
    expect(lastUserText({ messages: [{ role: "user", content: [{ type: "text", text: "claude q" }] }] })).toBe("claude q");
    const idx = buildIndex([{ id: "a", name: "sql", description: "database queries" }, { id: "b", name: "css", description: "styling" }]);
    expect(scoreQuery(idx, "optimize this sql query")[0].id).toBe("a");
  });
});
