import { NextResponse } from "next/server";
import { getSettings, updateSettings } from "@/lib/localDb";
import { listSkills, validateCustomSkill, SKILL_ID_RE } from "@/lib/skills/promptSkills.js";

// Dashboard-only (dashboardGuard requires a session for every non-public /api path).
// Skills are prompt text in the settings row; no file writes, no code execution.

export const dynamic = "force-dynamic";

const bad = (error, status = 400) => NextResponse.json({ error }, { status });

export async function GET() {
  return NextResponse.json({ skills: listSkills(await getSettings()) });
}

// Toggle a skill and/or set its slider values: { id, enabled?, config? }
export async function PUT(request) {
  const body = await request.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : "";
  const settings = await getSettings();
  const skill = listSkills(settings).find((s) => s.id === id);
  if (!skill) return bad("Unknown skill", 404);

  const prev = (settings.skillStates || {})[id] || {};
  const next = { ...prev };
  if (typeof body.enabled === "boolean") next.enabled = body.enabled;
  if (body.config && typeof body.config === "object") {
    const keys = new Set((skill.config_schema || []).map((c) => c.key));
    next.config = { ...(prev.config || {}), ...Object.fromEntries(Object.entries(body.config).filter(([k, v]) => keys.has(k) && Number.isFinite(Number(v))).map(([k, v]) => [k, Number(v)])) };
  }
  const saved = await updateSettings({ skillStates: { ...(settings.skillStates || {}), [id]: next } });
  return NextResponse.json({ skill: listSkills(saved).find((s) => s.id === id) });
}

// Create or replace a custom skill.
export async function POST(request) {
  const { skill, error } = validateCustomSkill(await request.json().catch(() => null));
  if (error) return bad(error);
  const settings = await getSettings();
  const custom = (settings.customSkills || []).filter((s) => s.id !== skill.id);
  if (custom.length >= 50) return bad("Too many custom skills (max 50)");
  const saved = await updateSettings({ customSkills: [...custom, skill] });
  return NextResponse.json({ skill: listSkills(saved).find((s) => s.id === skill.id) });
}

// Delete a custom skill: ?id=
export async function DELETE(request) {
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!SKILL_ID_RE.test(id)) return bad("Invalid id");
  const settings = await getSettings();
  const custom = settings.customSkills || [];
  if (!custom.some((s) => s.id === id)) return bad("Custom skill not found", 404);
  const { [id]: _removed, ...states } = settings.skillStates || {};
  await updateSettings({ customSkills: custom.filter((s) => s.id !== id), skillStates: states });
  return NextResponse.json({ success: true });
}
