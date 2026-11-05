// ECC auto skill router: picks the best-matching skill from the bundled ECC catalog
// (skills/ecc-imported, MIT, affaan-m/ECC) for the user's message and returns its prompt.
// Read-only: prompts are only loaded for folders listed in _index.json.

import fs from "node:fs/promises";
import path from "node:path";
import { buildIndex, scoreQuery } from "./tfidf.js";

const MAX_PROMPT_CHARS = 12000;

let cache = null; // { dir, mtime, index, byId }

async function eccDir() {
  for (const dir of [path.join(process.cwd(), "skills", "ecc-imported"), path.join(process.cwd(), ".next", "standalone", "skills", "ecc-imported")]) {
    try { await fs.access(path.join(dir, "_index.json")); return dir; } catch { /* next */ }
  }
  return null;
}

async function load() {
  const dir = await eccDir();
  if (!dir) return null;
  const { mtimeMs } = await fs.stat(path.join(dir, "_index.json"));
  if (cache?.dir === dir && cache.mtime === mtimeMs) return cache;
  const data = JSON.parse(await fs.readFile(path.join(dir, "_index.json"), "utf8"));
  const skills = (data.skills || []).filter((s) => s?.id && /^[a-z0-9][a-z0-9._-]*$/i.test(s.folder || ""));
  cache = { dir, mtime: mtimeMs, index: buildIndex(skills), byId: Object.fromEntries(skills.map((s) => [s.id, s])), count: skills.length };
  return cache;
}

export async function eccCatalogSize() {
  try { return (await load())?.count || 0; } catch { return 0; }
}

/** Matches at or above threshold, best first: [{ id, name, score, prompt }] */
export async function matchEccSkills(text, { threshold = 0.35, maxSkills = 1 } = {}) {
  const c = await load();
  if (!c) return [];
  const hits = scoreQuery(c.index, text).filter((m) => m.score >= threshold).slice(0, maxSkills);
  const out = [];
  for (const m of hits) {
    const s = c.byId[m.id];
    const prompt = await fs.readFile(path.join(c.dir, path.basename(s.folder), "prompt.md"), "utf8").catch(() => "");
    if (prompt.trim()) out.push({ id: s.id, name: s.name, score: m.score, prompt: prompt.trim().slice(0, MAX_PROMPT_CHARS) });
  }
  return out;
}
