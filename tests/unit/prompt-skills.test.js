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
