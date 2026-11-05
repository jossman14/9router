import { NextResponse } from "next/server";
import { getSettings, updateSettings } from "@/lib/localDb";
import { getApiKeys } from "@/lib/db/index.js";
import { listSkills, validateCustomSkill, eccSettings, hermesSettings, SKILL_ID_RE } from "@/lib/skills/promptSkills.js";
import { eccCatalogSize } from "@/lib/skills/ecc.js";
import { readHermesMemory } from "@/lib/skills/hermesMemory.js";
import { listCliTools } from "@/lib/skills/cliTools.js";

// Dashboard-only (dashboardGuard requires a session for every non-public /api path).
// Skills are prompt text in the settings row; nothing here writes files or runs commands.

export const dynamic = "force-dynamic";

const bad = (error, status = 400) => NextResponse.json({ error }, { status });
const num = (v) => (v === undefined || v === null || v === "" ? undefined : Number.isFinite(Number(v)) ? Number(v) : NaN);

async function hermesStatus(settings) {
  const mem = await readHermesMemory();
  return { ...hermesSettings(settings), found: mem.found, dir: mem.dir, counts: { memory: mem.memory.length, user: mem.user.length }, entries: { memory: mem.memory, user: mem.user } };
}

export async function GET() {
  const settings = await getSettings();
  const keys = (await getApiKeys()).map((k) => ({ id: k.id, name: k.name || k.keyPrefix || k.id.slice(0, 8) }));
  return NextResponse.json({
    skills: listSkills(settings),
    ecc: { ...eccSettings(settings), catalogSize: await eccCatalogSize() },
    hermes: await hermesStatus(settings),
    apiKeys: keys,
    cliTools: listCliTools(),
  });
}

// Per-skill state: { id, enabled?, mode?: "always"|"smart", threshold?, config? }
export async function PUT(request) {
  const body = await request.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : "";
  const settings = await getSettings();
  const skill = listSkills(settings).find((s) => s.id === id);
  if (!skill) return bad("Unknown skill", 404);

  const prev = (settings.skillStates || {})[id] || {};
  const next = { ...prev };
  if (typeof body.enabled === "boolean") next.enabled = body.enabled;
  if (body.mode === "always" || body.mode === "smart") next.mode = body.mode;
  const thr = num(body.threshold);
  if (Number.isNaN(thr)) return bad("threshold must be a number");
  if (thr !== undefined) next.threshold = thr;
  if (body.config && typeof body.config === "object") {
    const keys = new Set((skill.config_schema || []).map((c) => c.key));
    next.config = { ...(prev.config || {}), ...Object.fromEntries(Object.entries(body.config).filter(([k, v]) => keys.has(k) && Number.isFinite(Number(v))).map(([k, v]) => [k, Number(v)])) };
  }
  const saved = await updateSettings({ skillStates: { ...(settings.skillStates || {}), [id]: next } });
  return NextResponse.json({ skill: listSkills(saved).find((s) => s.id === id) });
}

// Router settings: { ecc?: { enabled, threshold, maxSkills }, hermes?: { enabled, keyIds } }
export async function PATCH(request) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return bad("Invalid body");
  const settings = await getSettings();
  const updates = {};
  if (body.ecc && typeof body.ecc === "object") {
    const e = { ...(settings.eccRouter || {}) };
    if (typeof body.ecc.enabled === "boolean") e.enabled = body.ecc.enabled;
    for (const k of ["threshold", "maxSkills"]) {
      const v = num(body.ecc[k]);
      if (Number.isNaN(v)) return bad(`${k} must be a number`);
      if (v !== undefined) e[k] = v;
    }
    updates.eccRouter = e;
  }
  if (body.hermes && typeof body.hermes === "object") {
    const h = { ...(settings.hermesMemory || {}) };
    if (typeof body.hermes.enabled === "boolean") h.enabled = body.hermes.enabled;
    if (Array.isArray(body.hermes.keyIds)) {
      const known = new Set((await getApiKeys()).map((k) => k.id));
      h.keyIds = body.hermes.keyIds.filter((k) => known.has(k));
    }
    updates.hermesMemory = h;
  }
  if (!Object.keys(updates).length) return bad("Nothing to update");
  const saved = await updateSettings(updates);
  return NextResponse.json({ ecc: { ...eccSettings(saved), catalogSize: await eccCatalogSize() }, hermes: await hermesStatus(saved) });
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
