import { describe, expect, it } from "vitest";
import { removeProviderBlock } from "../../src/app/api/cli-tools/omp-settings/ompYaml.js";

describe("removeProviderBlock", () => {
  it("removes the whole 9router block and keeps other providers", () => {
    const yml = "providers:\n  9router:\n    baseUrl: http://a/v1\n    apiKey: old\n    discovery:\n      type: proxy\n  other:\n    apiKey: keep\n";
    const out = removeProviderBlock(yml, "9router");
    expect(out).not.toContain("old");
    expect(out).not.toContain("9router");
    expect(out).toContain("  other:\n    apiKey: keep");
  });

  it("leaves no stale fields after repeated re-applies", () => {
    let yml = "providers:\n  9router:\n    apiKey: first\n";
    for (const key of ["second", "third"]) {
      yml = removeProviderBlock(yml, "9router").replace(/providers:/, `providers:\n  9router:\n    apiKey: ${key}`);
    }
    expect(yml.match(/apiKey/g)).toHaveLength(1);
    expect(yml).toContain("apiKey: third");
  });
});
