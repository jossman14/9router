// Text-to-image models. `input` pins whatever changes the price of the matching `price` row.
const pick = (map, ratios) => Object.fromEntries(ratios.map((r) => [r, map[r] ?? r]));
const ratio = (ratios, def, key = "aspect_ratio", map = {}) => ({ key, values: pick(map, ratios), ...(def && { default: def }) });

const ALL = ["1:1", "3:2", "2:3", "4:3", "3:4", "16:9", "9:16", "21:9"];
const NO_WIDE = ALL.slice(0, -1);
const IMAGEN = ["1:1", "4:3", "3:4", "16:9", "9:16"];
const GROK = ["1:1", "3:2", "2:3", "16:9", "9:16"];
const PRESETS = { "1:1": "square_hd", "4:3": "landscape_4_3", "3:4": "portrait_4_3", "16:9": "landscape_16_9", "9:16": "portrait_16_9", "3:2": "landscape_3_2", "2:3": "portrait_3_2", "21:9": "landscape_21_9" };

const image = (id, name, task, price, rest) => ({ id, name, kind: "image", task, price, input: {}, ...rest });
const safe = { nsfw_checker: true };

export default [
  image("nano-banana-3", "Nano Banana 3", "nano-banana-3", "nano-banana-3, 1K",
    { input: { resolution: "1K", output_format: "png" }, ratio: ratio(ALL), maxPrompt: 20000 }),
  image("nano-banana-2-1", "Nano Banana 2.1", "nano-banana-2-1", "nano-banana-2-1, 1K",
    { input: { resolution: "1K" }, ratio: ratio(ALL), maxPrompt: 20000 }),
  image("nano-banana-2", "Nano Banana 2", "nano-banana-2", "Google nano banana 2, 1K",
    { input: { resolution: "1K" }, ratio: ratio(ALL), maxPrompt: 20000 }),
  image("nano-banana-2-lite", "Nano Banana 2 Lite", "nano-banana-2-lite", "nano-banana-2-lite, 1k",
    { ratio: ratio(ALL, "1:1"), maxPrompt: 20000 }),
  image("nano-banana-pro", "Nano Banana Pro", "nano-banana-pro", "Google nano banana pro, 1/2K",
    { input: { resolution: "2K", output_format: "png" }, ratio: ratio(ALL), maxPrompt: 20000 }),
  image("nano-banana", "Nano Banana", "google/nano-banana", "Google nano banana, text-to-image",
    { input: { ...safe }, ratio: ratio(ALL), maxPrompt: 20000 }),
  image("imagen-4-fast", "Imagen 4 Fast", "google/imagen4-fast", "google imagen4, text-to-image, Fast",
    { ratio: ratio(IMAGEN, "1:1"), maxPrompt: 5000 }),
  image("imagen-4", "Imagen 4", "google/imagen4", "google imagen4, text-to-image, default",
    { ratio: ratio(IMAGEN, "1:1"), maxPrompt: 5000 }),
  image("imagen-4-ultra", "Imagen 4 Ultra", "google/imagen4-ultra", "google imagen4, text-to-image, Ultra",
    { ratio: ratio(IMAGEN, "1:1"), maxPrompt: 5000 }),

  image("gpt-image-2-6-economy", "GPT Image 2.6 Economy", "gpt-image-2-6/economy-text-to-image", "gpt-image-2-6-economy, text-to-image, 1K",
    { input: { output_format: "png" }, ratio: ratio(["1:1", "3:2", "2:3", "4:3", "16:9", "9:16", "21:9"]), maxPrompt: 20000 }),
  image("gpt-image-2-5-flare", "GPT Image 2.5 Flare", "gpt-image-2-5-flare-text-to-image", "gpt-image-2-5-flare, text-to-image, 1K",
    { input: { resolution: "1K" }, ratio: ratio(ALL), maxPrompt: 20000 }),
  image("gpt-image-2-5-sunburst", "GPT Image 2.5 Sunburst", "gpt-image-2-5-sunburst-text-to-image", "gpt-image-2-5-sunburst, text-to-image, 1K",
    { input: { resolution: "1K" }, ratio: ratio(ALL), maxPrompt: 20000 }),
  image("gpt-image-2", "GPT Image 2", "gpt-image-2-text-to-image", "gpt image 2, text-to-image, 1k",
    { input: { resolution: "1K" }, ratio: ratio(ALL), maxPrompt: 20000 }),
  image("gpt-image-1-5", "GPT Image 1.5", "gpt-image/1.5-text-to-image", "gpt image 1.5, text-to-image, medium",
    { input: { quality: "medium" }, ratio: ratio(["1:1", "3:2", "2:3"], "1:1") }),
  image("gpt-4o-image", "GPT-4o Image", "4o-image-api", "OpenAI 4o image, text-to-image",
    { ratio: ratio(["1:1", "3:2", "2:3"], "1:1", "size") }),

  image("seedream-5-5", "Seedream 5.5", "seedream/5-5-text-to-image", "seedream 5.5, Text to image, 1.5K",
    { input: { size: "1.5K", output_format: "png", ...safe }, ratio: ratio(ALL, "1:1"), maxPrompt: 5000 }),
  image("seedream-5-pro", "Seedream 5 Pro", "seedream/5-pro-text-to-image", "seedream 5 Pro, text-to-image, 1K",
    { input: { quality: "basic", output_format: "png", ...safe }, ratio: ratio(ALL, "1:1"), maxPrompt: 5000 }),
  image("seedream-5-flash", "Seedream 5 Flash", "seedream/5-flash-text-to-image", "seedream 5 Flash, Text to image, 2K",
    { input: { size: "2K", output_format: "png", ...safe }, ratio: ratio(ALL, "1:1"), maxPrompt: 5000 }),
  image("seedream-5-lite", "Seedream 5 Lite", "seedream/5-lite-text-to-image", "seedream 5.0 Lite, text-to-image",
    { input: { quality: "basic", output_format: "png", ...safe }, ratio: ratio(ALL, "1:1"), maxPrompt: 2995 }),
  image("seedream-4-5", "Seedream 4.5", "seedream/4.5-text-to-image", "seedream 4.5, text-to-image",
    { input: { quality: "basic", ...safe }, ratio: ratio(ALL, "1:1"), maxPrompt: 3000 }),
  image("seedream-4", "Seedream 4.0", "bytedance/seedream-v4-text-to-image", "seedream v4, text-to-image",
    { input: { image_resolution: "1K", max_images: 1, ...safe }, ratio: ratio(ALL, undefined, "image_size", PRESETS), maxPrompt: 5000 }),
  image("seedream-3", "Seedream 3.0", "bytedance/seedream", "seedream 3.0",
    { ratio: ratio(IMAGEN, undefined, "image_size", PRESETS), maxPrompt: 5000 }),

  image("flux-3-klein", "FLUX 3 Klein", "flux-3/klein-text-to-image", "Black Forest Labs Flux 3 Klein, text to image, 1K",
    { input: { resolution: "1K", num_images: 1, output_format: "png", ...safe }, ratio: ratio(ALL), maxPrompt: 5000 }),
  image("flux-2-pro", "FLUX.2 Pro", "flux-2/pro-text-to-image", "Black Forest Labs flux-2 pro, text-to-image, 1.0s-1K",
    { input: { resolution: "1K", ...safe }, ratio: ratio(NO_WIDE, "1:1"), maxPrompt: 5000 }),
  image("flux-2-flex", "FLUX.2 Flex", "flux-2/flex-text-to-image", "Black Forest Labs Flux 2 Flex, text to image, 1.0s-1K",
    { input: { resolution: "1K", ...safe }, ratio: ratio(NO_WIDE, "1:1"), maxPrompt: 5000 }),
  // Kontext only understands English, hence enable_translation.
  image("flux-kontext-pro", "FLUX.1 Kontext Pro", "flux1-kontext", "Black Forest Labs flux1-kontext, text-to-image, Pro",
    { input: { model: "flux-kontext-pro", enable_translation: true, output_format: "png" }, ratio: ratio(["1:1", "4:3", "3:4", "16:9", "9:16", "21:9"]) }),
  image("flux-kontext-max", "FLUX.1 Kontext Max", "flux1-kontext", "Black Forest Labs flux1-kontext, text-to-image, Max",
    { input: { model: "flux-kontext-max", enable_translation: true, output_format: "png" }, ratio: ratio(["1:1", "4:3", "3:4", "16:9", "9:16", "21:9"]) }),

  image("qwen-image-2", "Qwen Image 2", "qwen2/text-to-image", "Qwen Image 2, text-to-image",
    { input: { output_format: "png", ...safe }, ratio: ratio(IMAGEN, undefined, "image_size"), maxPrompt: 5000 }),
  image("qwen-image-2-1", "Qwen Image 2.1", "qwen2-1/text-to-image", "Qwen-Image-2.1, text to image, 1K",
    { input: { resolution: "1K", output_format: "png", ...safe }, ratio: ratio(ALL), maxPrompt: 5000 }),
  image("qwen-image-3", "Qwen Image 3.0", "qwen3/text-to-image", "Qwen image 3.0, text to image, 1K",
    { input: { resolution: "1K", output_format: "png", ...safe }, ratio: ratio(ALL, undefined, "image_size"), maxPrompt: 5000 }),
  image("qwen-image-3-pro", "Qwen Image 3.0 Pro", "qwen3/pro-text-to-image", "Qwen image 3.0 Pro, text to image, 1K",
    { input: { resolution: "1K", output_format: "png", ...safe }, ratio: ratio(ALL, undefined, "image_size"), maxPrompt: 5000 }),

  image("kling-image-4", "Kling Image 4.0", "kling-4-0/image", "kling image 4.0, image, 2K",
    { input: { resolution: "2k", mode: "default", count: 1 }, ratio: ratio(ALL), maxPrompt: 20000 }),
  image("minimax-h3-image", "MiniMax H3 Image", "minimax-h3/text-to-image", "MiniMax H3 Image, text to image, 1K / 2K (≤4.5 MP)",
    { input: { resolution: "2K", output_format: "png" }, ratio: ratio(ALL), maxPrompt: 5000 }),
  image("muse-image-2", "Muse Image 2.0", "muse/image-2-0", "Muse Image 2.0, text to image, 1K / 2K",
    { input: { resolution: "2K", output_format: "png" }, ratio: ratio(ALL), maxPrompt: 32000 }),
  // Every preset is at most 2048x2048, the 2K price tier.
  image("ideogram-v4-6-dev", "Ideogram 4.6 Dev", "ideogram/v4-6-dev-text-to-image", "Ideogram 4.6 Dev, text to image, 2K (≤2048×2048)",
    { ratio: ratio(IMAGEN, "1:1", "image_size", PRESETS), maxPrompt: 5000 }),
  image("ideogram-v3", "Ideogram 3.0", "ideogram/v3-text-to-image", "ideogram v3, text-to-image, BALANCED",
    { input: { rendering_speed: "BALANCED" }, ratio: ratio(IMAGEN, undefined, "image_size", PRESETS), maxPrompt: 5000 }),
  image("grok-imagine-image-2", "Grok Imagine Image 2.0", "grok-imagine-image-2-0/text-to-image", "grok-imagine-image-2-0, Text to Image",
    { ratio: ratio(GROK, "1:1") }),
  // One request returns 2 images for the listed price.
  image("grok-imagine-image", "Grok Imagine Image", "grok-imagine/text-to-image", "grok-imagine, text-to-image",
    { input: { enable_pro: false, ...safe }, ratio: ratio(GROK, "1:1"), maxPrompt: 5000 }),
  image("z-image", "Z-Image", "z-image", "Qwen z-image, text-to-image, 1.0s",
    { input: { ...safe }, ratio: ratio(IMAGEN, "1:1"), maxPrompt: 1000 }),
  image("wan-2-7-image", "Wan 2.7 Image", "wan/2-7-image", "wan 2.7 image",
    { input: { n: 1, enable_sequential: false, resolution: "2K", ...safe }, ratio: ratio(["1:1", "4:3", "3:4", "16:9", "9:16", "21:9"]), maxPrompt: 5000 }),
  image("wan-2-7-image-pro", "Wan 2.7 Image Pro", "wan/2-7-image-pro", "wan 2.7 image pro",
    { input: { n: 1, enable_sequential: false, resolution: "2K", ...safe }, ratio: ratio(["1:1", "4:3", "3:4", "16:9", "9:16", "21:9"]), maxPrompt: 5000 }),
];
