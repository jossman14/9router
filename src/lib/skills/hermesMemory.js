// Hermes Agent memory bridge (read-only), idea from thunderkex/9router-extended.
// Reads ~/.hermes/memories/{MEMORY,USER}.md (entries split by "\n§\n") and builds a
// system-prompt block. 9router never writes these files: Hermes owns them (and
// locks them), and auto-saving chat text would let any API-key holder plant
// instructions in an agent that has shell access.

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const DELIM = "\n§\n";
const MAX_BLOCK_CHARS = 6000;

export function hermesMemoriesDir() {
  const home = process.env.HERMES_HOME || path.join(os.homedir(), ".hermes");
  return path.join(home, "memories");
}

export const parseEntries = (raw) => (typeof raw === "string" ? raw.split(DELIM).map((e) => e.trim()).filter(Boolean) : []);

let cache = { key: "", value: null };

/** { memory: string[], user: string[], dir, found } */
export async function readHermesMemory() {
  const dir = hermesMemoriesDir();
  const files = { memory: path.join(dir, "MEMORY.md"), user: path.join(dir, "USER.md") };
  const stats = await Promise.all(Object.values(files).map((f) => fs.stat(f).then((s) => s.mtimeMs).catch(() => 0)));
  const key = `${dir}:${stats.join(":")}`;
  if (cache.key === key && cache.value) return cache.value;
  const [memory, user] = await Promise.all(Object.values(files).map((f) => fs.readFile(f, "utf8").then(parseEntries).catch(() => [])));
  cache = { key, value: { memory, user, dir, found: stats.some(Boolean) } };
  return cache.value;
}

export function formatMemoryBlock({ memory, user }) {
  const parts = [];
  if (memory.length) parts.push(`MEMORY (Hermes Agent notes):\n- ${memory.join("\n- ")}`);
  if (user.length) parts.push(`USER PROFILE (Hermes Agent):\n- ${user.join("\n- ")}`);
  if (!parts.length) return "";
  return `--- Hermes Agent persistent memory ---\n${parts.join("\n\n")}\n--- End Hermes memory ---`.slice(0, MAX_BLOCK_CHARS);
}
