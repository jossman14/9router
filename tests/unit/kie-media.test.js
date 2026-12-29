import { describe, expect, it } from "vitest";
import { MEDIA, kieInput, kieSeconds, mediaModel } from "../../open-sse/providers/kie/index.js";

const input = (id, body) => kieInput(mediaModel(id), { prompt: "halo", ...body });
const bad = (id, body) => expect(() => input(id, body)).toThrow(expect.objectContaining({ status: 400 }));

describe("kie media table", () => {
  it("has unique, clean ids", () => {
    const ids = MEDIA.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/);
  });

  it("fixed fields always win over the customer's", () => {
    for (const entry of MEDIA) {
      const out = kieInput(entry, { prompt: "halo", resolution: "4k", model: "x", max_mode: true, sound: true });
      expect(out).toMatchObject(entry.input || {});
    }
    expect(input("suno-v6", { max_mode: true }).max_mode).toBe(false);
  });

  it("video entries charged per second always send a duration", () => {
    for (const entry of MEDIA.filter((m) => m.kind === "video" && m.per === "second")) {
      expect(Number(kieInput(entry, { prompt: "halo" })[entry.seconds.key])).toBeGreaterThan(0);
      expect(entry.seconds.max ?? Math.max(...entry.seconds.values)).toBeLessThanOrEqual(15);
    }
  });

  it("applies default seconds and string durations", () => {
    expect(kieSeconds(mediaModel("wan-2-7"))).toBe(5);
    expect(kieSeconds(mediaModel("hailuo-02-pro"), 9)).toBeNull();
    expect(input("kling-3-0").duration).toBe("5");
    expect(input("kling-3-0", { duration: "10" }).duration).toBe("10");
    expect(input("wan-2-7", { duration: 10 }).duration).toBe(10);
  });

  it("maps ratio and size", () => {
    expect(input("veo-3-1-lite", { size: "1024x1536" }).aspect_ratio).toBe("9:16");
    expect(input("wan-2-7", { aspect_ratio: "1:1" }).ratio).toBe("1:1");
    expect(input("kling-3-0", { size: "auto" }).aspect_ratio).toBe("16:9");
  });

  it("rejects wrong ratio, seconds, size and too long prompt with 400", () => {
    bad("veo-3-1-lite", { aspect_ratio: "1:1" });
    bad("wan-2-6", { aspect_ratio: "16:9" });
    bad("veo-3-1-lite", { size: "besar" });
    for (const duration of [20, 2.5, "abc", -1]) bad("wan-2-7", { duration });
    bad("kling-2-6", { duration: 10 });
    bad("wan-2-5", { prompt: "a".repeat(801) });
    bad("elevenlabs-v4", { prompt: "a".repeat(5001) });
    bad("elevenlabs-v4", { prompt: "  " });
  });

  it("shapes speech and accepts only listed voices", () => {
    expect(input("elevenlabs-dialogue-v3", { voice: "Sarah" })).toEqual({ dialogue: [{ text: "halo", voice: "EXAVITQu4vr4xnSDxMaL" }] });
    expect(input("elevenlabs-turbo-2-5")).toEqual({ text: "halo", voice: "TX3LPaxmHKxFdv7VOQHJ" });
    expect(input("suno-speech")).toEqual({ script: "halo", customMode: true });
    expect(input("elevenlabs-v4", { voice: "alloy" })).toEqual(input("elevenlabs-v4")); // what OpenAI clients always send
    bad("elevenlabs-v4", { voice: "nobody" });
    bad("elevenlabs-v4", { voice: "constructor" });
    bad("suno-speech", { voice: "Sarah" });
  });

  it("shapes music requests", () => {
    expect(input("suno-v6-1")).toEqual({ model: "V6_1", max_mode: false, custom_mode: false, instrumental: false, prompt: "halo", style: "halo" });
    expect(input("suno-v6-1", { lyrics: "la la", style: "pop" })).toEqual({
      model: "V6_1", max_mode: false, custom_mode: true, instrumental: false, title: "halo", style: "pop", lyrics: "la la",
    });
    expect(input("suno-v6-1", { style: "pop", instrumental: true, lyrics: "la" })).toMatchObject({ custom_mode: false, instrumental: true, style: "pop" });
    expect(input("suno-v6-1", { style: "pop", instrumental: true, lyrics: "la" })).not.toHaveProperty("lyrics");
    expect(input("ace-music-v1-flash", { style: "pop" })).toEqual({ caption: "halo, pop", instrumental: false });
    expect(input("suno-sounds")).toEqual({ prompt: "halo", model: "V6" });
    bad("suno-v6", { style: "a".repeat(1001) });
    bad("suno-v6", { lyrics: ["x"] });
    bad("ace-music-v1-flash", { lyrics: "a".repeat(4075) });
    bad("suno-sounds", { lyrics: "la" });
  });
});
