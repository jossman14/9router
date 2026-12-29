// Speech (kind "audio") and music. Left out: Suno V5 / V5.5 (discontinued in the docs).
const invalid = (message) => Object.assign(new Error(message), { status: 400 });

// Voice names → ids, accepted by every voiced model.
const VOICES = {
  adam: "pNInz6obpgDQGcFmaJgB", alice: "Xb7hH8MSUJpSbSDYk0k2", bill: "pqHfZKP75CvOlQylNhV4",
  brian: "nPczCjzI2devNBz1zQrb", callum: "N2lVS1w4EtoT3dr4eOWO", charlie: "IKne3meq5aSn9XLyUdCD",
  chris: "iP95p4xoKVk53GoZ742B", daniel: "onwK4e9ZLuTAKqWW03F9", eric: "cjVigY5qzO86Huf0OWal",
  george: "JBFqnCBsd6RMkjVDRZzb", harry: "SOYHLrjzK2X1ezoPC6cr", jessica: "cgSgspJ2msm6clMCkdW9",
  laura: "FGY2WhTYpPnrIDTdsKH5", liam: "TX3LPaxmHKxFdv7VOQHJ", lily: "pFZP5JQG7iQjIQuC4Bku",
  matilda: "XrExE9yKIg1WjnnlVkGX", river: "SAz9YHcvj6GT2YYXdXww", roger: "CwhRBWXzGAHq8TQ4Fs17",
  sarah: "EXAVITQu4vr4xnSDxMaL", will: "bIHbv24MWmeRgasZH58o",
};
// "james" (EkK5…), the default in Kie's docs for the older models, is refused by Kie itself.

const speech = (id, name, task, price, opts) =>
  ({ id, name, kind: "audio", task, price, per: "1k", prompt: "text", maxPrompt: 5000, voices: VOICES, voice: VOICES.liam, ...opts });
const v4 = { voices: VOICES, voice: VOICES.liam };

// Plain mode writes its own lyrics from the idea, and wants a style beside it. Custom mode sings `lyrics` as given.
function sunoSong({ lyrics, style, instrumental }, { prompt }) {
  const base = { instrumental: instrumental === true };
  const styleText = style || prompt.slice(0, 1000);
  if (styleText.length > 1000) throw invalid("Gaya musik maksimal 1000 karakter.");
  if (lyrics && lyrics.length > 5000) throw invalid("Lirik maksimal 5000 karakter.");
  if (!lyrics || base.instrumental) return { ...base, custom_mode: false, prompt, style: styleText };
  return { ...base, custom_mode: true, title: prompt.replace(/\s+/g, " ").trim().slice(0, 80), style: styleText, lyrics };
}

function aceSong({ lyrics, style, instrumental }, { caption }) {
  const text = style ? `${caption}, ${style}` : caption;
  if (text.length + (lyrics?.length || 0) > 4075) throw invalid("Deskripsi, gaya, dan lirik maksimal 4075 karakter.");
  return { caption: text, ...(lyrics && { lyrics }), instrumental: instrumental === true };
}

function sound({ lyrics, style }, input) {
  if (lyrics || style) throw invalid("Model efek suara tidak mendukung lirik atau gaya.");
  return input;
}

const suno = (id, name, model) => ({
  id, name, kind: "music", task: "ai-music-api/generate", price: "Suno, Generate Music",
  input: { model, max_mode: false }, maxPrompt: 3000, build: sunoSong,
});

export default [
  speech("elevenlabs-v4", "ElevenLabs V4", "elevenlabs/text-to-speech-v4", "Elevenlabs Text to Speech, v4", v4),
  speech("elevenlabs-v4-turbo", "ElevenLabs V4 Turbo", "elevenlabs/text-to-speech-v4-turbo", "Elevenlabs Text to Speech, v4 turbo", v4),
  speech("elevenlabs-turbo-2-5", "ElevenLabs Turbo 2.5", "elevenlabs/text-to-speech-turbo-2-5", "Elevenlabs Text to Speech, turbo 2.5"),
  speech("elevenlabs-multilingual-v2", "ElevenLabs Multilingual V2", "elevenlabs/text-to-speech-multilingual-v2", "Elevenlabs Text to Speech, multilingual v2"),
  speech("elevenlabs-dialogue-v3", "ElevenLabs Dialogue V3", "elevenlabs/text-to-dialogue-v3", "Elevenlabs V3, Text to dialogue", {
    build: (body, { text, voice }) => ({ dialogue: [{ text, voice }] }),
  }),
  {
    id: "suno-speech", name: "Suno Speech", kind: "audio", task: "ai-music-api/speech", price: "Suno, Generate Speech",
    input: { customMode: true }, prompt: "script", maxPrompt: 5000,
  },
  suno("suno-v6-1", "Suno V6.1", "V6_1"),
  suno("suno-v6-1-wild", "Suno V6.1 Wild", "V6_1_WILD"),
  suno("suno-v6", "Suno V6", "V6"),
  suno("suno-v6-mini", "Suno V6 Mini", "V6_MINI"),
  suno("suno-v6-wild", "Suno V6 Wild", "V6_WILD"),
  {
    id: "ace-music-v1-flash", name: "ACE Music V1 Flash", kind: "music", task: "ace-music-v1-flash/song-generate",
    price: "ACE Music V1 Flash, song generation, any length", prompt: "caption", maxPrompt: 4075, build: aceSong,
  },
  {
    id: "suno-sounds", name: "Suno Sounds", kind: "music", task: "ai-music-api/sounds", price: "Suno, Generate sounds",
    input: { model: "V6" }, maxPrompt: 500, build: sound,
  },
];
