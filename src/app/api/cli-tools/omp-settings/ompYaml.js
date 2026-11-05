// Drop a provider block (its header line plus every deeper-indented line) from models.yml.
export const removeProviderBlock = (content, id) => {
  const out = [];
  let skipIndent = null;
  for (const line of String(content || "").split("\n")) {
    const indent = line.length - line.trimStart().length;
    if (skipIndent !== null) {
      if (!line.trim() || indent > skipIndent) continue;
      skipIndent = null;
    }
    if (line.trim() === `${id}:`) {
      skipIndent = indent;
      continue;
    }
    out.push(line);
  }
  return out.join("\n");
};
