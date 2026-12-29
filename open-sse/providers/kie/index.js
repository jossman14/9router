import images from "./images.js";
import videos from "./videos.js";
import audio from "./audio.js";

export const MEDIA = [...images, ...videos, ...audio];

export const mediaModel = (id) => MEDIA.find((m) => m.id === id);

const invalid = (message) => Object.assign(new Error(message), { status: 400 });

export function kieSeconds(entry, requested) {
  const s = entry.seconds;
  if (!s) return null;
  if (requested === undefined || requested === null || requested === "") return s.default;
  const n = typeof requested === "string" && /^\d+$/.test(requested) ? Number(requested) : requested;
  if (Number.isInteger(n) && (s.values ? s.values.includes(n) : n >= s.min && n <= s.max)) return n;
  const allowed = s.values ? s.values.join(", ") : `${s.min} sampai ${s.max}`;
  throw invalid(`Durasi tidak didukung. Pilihan: ${allowed} detik.`);
}

// "1024x1536" → the supported "W:H" closest in shape.
function nearestRatio(size, ratios) {
  const match = /^(\d+)x(\d+)$/.exec(size);
  if (!match || !+match[1] || !+match[2]) throw invalid("Ukuran tidak valid. Contoh: 1024x1536.");
  const target = Math.log(match[1] / match[2]);
  const distance = (r) => {
    const [w, h] = r.split(":");
    return Math.abs(Math.log(w / h) - target) || 0;
  };
  return ratios.filter((r) => /^\d+:\d+$/.test(r)).sort((a, b) => distance(a) - distance(b))[0];
}

function kieRatio({ ratio }, { aspect_ratio: wanted, size }) {
  if (wanted && wanted !== "auto") {
    if (ratio && Object.hasOwn(ratio.values, wanted)) return ratio.values[wanted];
    throw invalid(ratio ? `Rasio tidak didukung. Pilihan: ${Object.keys(ratio.values).join(", ")}.` : "Model ini tidak mendukung pilihan rasio.");
  }
  if (!ratio) return undefined;
  const nearest = size && size !== "auto" ? nearestRatio(size, Object.keys(ratio.values)) : undefined;
  return nearest ? ratio.values[nearest] : ratio.default;
}

// OpenAI clients always send one of these; they mean "any voice".
const OPENAI_VOICES = /^(alloy|ash|ballad|cedar|coral|echo|fable|marin|nova|onyx|sage|shimmer|verse)$/i;

function kieVoice(entry, voice) {
  if (!voice || OPENAI_VOICES.test(voice)) return entry.voice;
  if (entry.voices && typeof voice === "string" && /^[\w -]{1,64}$/.test(voice)) {
    const name = voice.toLowerCase();
    if (Object.hasOwn(entry.voices, name)) return entry.voices[name];
    if (Object.values(entry.voices).includes(voice)) return voice;
  }
  throw invalid(entry.voices ? `Suara tidak didukung. Pilihan: ${Object.keys(entry.voices).join(", ")}.` : "Model ini tidak mendukung pilihan suara.");
}

export function kieInput(entry, body) {
  const { prompt } = body;
  if (typeof prompt !== "string" || !prompt.trim()) throw invalid("Teks wajib diisi.");
  if (prompt.length > entry.maxPrompt) throw invalid(`Teks terlalu panjang (maksimal ${entry.maxPrompt} karakter).`);
  for (const value of [body.lyrics, body.style]) {
    if (value !== undefined && value !== null && typeof value !== "string") throw invalid("Lirik dan gaya harus berupa teks.");
  }

  const input = { [entry.prompt || "prompt"]: prompt };
  const ratio = kieRatio(entry, body);
  if (ratio) input[entry.ratio.key] = ratio;
  const seconds = kieSeconds(entry, body.duration);
  if (seconds !== null) input[entry.seconds.key] = entry.seconds.string ? String(seconds) : seconds;
  if (entry.kind === "audio") {
    const voice = kieVoice(entry, body.voice);
    if (voice) input.voice = voice;
  }
  // Fixed fields go last: they keep the cost equal to the price row.
  return { ...(entry.build ? entry.build(body, input) : input), ...entry.input };
}
