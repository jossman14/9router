// Agent CLI tools shown on the Skills page: installed status plus the exact
// install/update/uninstall commands for the user to copy. 9router does not run
// them; a dashboard that is reachable over a tunnel must not spawn processes.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const CLI_TOOLS = {
  graphify: {
    name: "Graphify",
    description: "Codebase → knowledge graph CLI for coding agents.",
    source: "https://github.com/Graphify-Labs/graphify",
    bin: "graphify",
    actions: {
      install: ["uv", ["tool", "install", "graphifyy"]],
      update: ["uv", ["tool", "upgrade", "graphifyy"]],
      uninstall: ["uv", ["tool", "uninstall", "graphifyy"]],
    },
  },
  "mcp-inspector": {
    name: "MCP Inspector",
    description: "Debugger for Model Context Protocol servers.",
    source: "https://github.com/modelcontextprotocol/inspector",
    bin: "mcp-inspector",
    actions: {
      install: ["npm", ["install", "-g", "@modelcontextprotocol/inspector"]],
      update: ["npm", ["install", "-g", "@modelcontextprotocol/inspector@latest"]],
      uninstall: ["npm", ["uninstall", "-g", "@modelcontextprotocol/inspector"]],
    },
  },
};

// systemd user units start with a bare PATH; also look in the usual per-user bin dirs.
function searchPath() {
  const extra = [path.join(os.homedir(), ".local", "bin"), path.dirname(process.execPath)];
  return [...new Set([...(process.env.PATH || "").split(path.delimiter), ...extra])].filter(Boolean);
}

export function findBin(bin) {
  for (const dir of searchPath()) {
    const p = path.join(dir, bin);
    try { fs.accessSync(p, fs.constants.X_OK); return p; } catch { /* next */ }
  }
  return null;
}

export const commandText = (id, action) => {
  const a = CLI_TOOLS[id]?.actions[action];
  return a ? [a[0], ...a[1]].join(" ") : "";
};

export function listCliTools() {
  return Object.entries(CLI_TOOLS).map(([id, t]) => ({
    id, name: t.name, description: t.description, source: t.source,
    installed: Boolean(findBin(t.bin)),
    runnerAvailable: Boolean(findBin(t.actions.install[0])),
    commands: Object.fromEntries(Object.keys(t.actions).map((a) => [a, commandText(id, a)])),
  }));
}
