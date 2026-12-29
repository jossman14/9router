// Text-to-video only. `input` pins whatever decides the price, so the cost always equals the `price` row.
// Left out: wan 2.2 a14b turbo (priced per second, but it takes no duration and its length is undocumented).
const ratios = (list, key = "aspect_ratio", fallback) => ({
  key,
  values: Object.fromEntries(list.split(" ").map((r) => [r, r])),
  ...(fallback && { default: fallback }),
});
const WIDE = ratios("16:9 9:16");
const SQUARE = ratios("16:9 9:16 1:1");
const SQUARE_REQUIRED = ratios("16:9 9:16 1:1", "aspect_ratio", "16:9");
const PIXVERSE = ratios("16:9 4:3 1:1 3:4 9:16 2:3 3:2 21:9", "aspect_ratio", "16:9");
const LTX = ratios("16:9 9:16 1:1 3:2 2:3");

const range = (min, max = 15, def = Math.max(min, 5), string) => ({ key: "duration", min, max, default: def, ...(string && { string }) });
const oneOf = (values, def = values[0], string) => ({ key: "duration", values, default: def, ...(string && { string }) });

const video = (id, name, task, price, opts) => ({ id, name, kind: "video", task, price, maxPrompt: 5000, ...opts });
const perSecond = (id, name, task, price, opts) => video(id, name, task, price, { per: "second", ...opts });

export default [
  video("veo-3-1-lite", "Veo 3.1 Lite 720p", "veo-3-1", "Google veo 3.1, text-to-video, Lite-720p", {
    input: { model: "veo3_lite", resolution: "720p", generation_type: "TEXT_2_VIDEO" },
    ratio: WIDE, seconds: oneOf([8]),
  }),
  perSecond("gemini-omni-flash-1-2", "Gemini Omni Flash 1.2", "google/gemini-omni-flash-1-2", "google/gemini-omni-flash-1-2, video, 720p", {
    input: { resolution: "720p" }, ratio: WIDE, seconds: range(3), maxPrompt: 20000,
  }),
  perSecond("gemini-omni-flash-1-1", "Gemini Omni Flash 1.1", "google/gemini-omni-flash-1-1", "google/gemini-omni-flash-1-1, video, 720p", {
    input: { resolution: "720p" }, ratio: WIDE, seconds: oneOf([4, 6, 8, 10], 6, true), maxPrompt: 20000,
  }),
  perSecond("gemini-omni-video", "Gemini Omni Video", "gemini-omni-video", "gemini-omni-video, video, 720p", {
    input: { resolution: "720p" }, ratio: WIDE, seconds: oneOf([4, 6, 8, 10], 6, true), maxPrompt: 20000,
  }),
  perSecond("grok-imagine-video", "Grok Imagine Video", "grok-imagine/text-to-video", "grok-imagine, text-to-video, 720p", {
    input: { resolution: "720p", mode: "normal", nsfw_checker: true },
    ratio: ratios("16:9 9:16 1:1 3:2 2:3", "aspect_ratio", "16:9"), seconds: range(6),
  }),
  video("hailuo-02-standard", "Hailuo 02 Standard 768p", "hailuo/02-text-to-video-standard", "hailuo 02, text-to-video, Standard-6.0s-768p", {
    input: { nsfw_checker: true }, seconds: oneOf([6], 6, true), maxPrompt: 1500,
  }),
  video("hailuo-02-pro", "Hailuo 02 Pro 1080p", "hailuo/02-text-to-video-pro", "hailuo 02, text-to-video, Pro-6.0s-1080p", {
    input: { nsfw_checker: true }, maxPrompt: 1500,
  }),
  perSecond("happyhorse-1-1", "HappyHorse 1.1", "happyhorse-1-1/text-to-video", "HappyHorse-1.1, text-to-video, 720p", {
    input: { resolution: "720p" }, ratio: ratios("16:9 9:16 1:1 4:3 3:4 4:5 5:4 9:21 21:9"), seconds: range(3),
  }),
  perSecond("happyhorse-1-0", "HappyHorse 1.0", "happyhorse/text-to-video", "HappyHorse-1.0, text-to-video, 720p", {
    input: { resolution: "720p" }, ratio: ratios("16:9 9:16 1:1 4:3 3:4"), seconds: range(3),
  }),
  perSecond("happywan", "HappyWan", "happywan/video", "HappyWan, video generation, 720P", {
    input: { resolution: "720P", audio: true, nsfw_checker: true },
    ratio: ratios("16:9 9:16 1:1 4:3 3:4 21:9"), seconds: range(2), maxPrompt: 20000,
  }),
  perSecond("happywan-prime", "HappyWan Prime", "happywan/video-prime", "HappyWan Prime, video generation, 720P output video", {
    input: { resolution: "720P", dynamic_range: "sdr", audio: true, nsfw_checker: true },
    ratio: ratios("16:9 9:16 1:1 4:3 3:4 21:9"), seconds: range(2), maxPrompt: 20000,
  }),
  perSecond("kling-3-0", "Kling 3.0", "kling-3.0/video", "Kling 3.0, video, with audio-720P", {
    input: { mode: "std", sound: true, multi_shots: false },
    ratio: SQUARE_REQUIRED, seconds: range(3, 15, 5, true), maxPrompt: 2500,
  }),
  perSecond("kling-3-0-omni", "Kling 3.0 Omni", "kling-3.0-omni/text-to-video", "kling 3.0 omni, text-to-video, 720p with native audio", {
    input: { resolution: "720p", audio: true, customize_multi_shots: false, prefer_multi_shots: false },
    ratio: SQUARE, seconds: range(3), maxPrompt: 3072,
  }),
  perSecond("kling-3-0-turbo", "Kling 3.0 Turbo", "kling/v3-turbo-text-to-video", "kling 3.0 turbo, text-to-video, 720P", {
    input: { resolution: "720p" }, ratio: SQUARE_REQUIRED, seconds: range(3, 15, 5, true), maxPrompt: 2500,
  }),
  perSecond("kling-4-5-preview", "Kling 4.5 Preview 1080p", "kling-4.5-preview/text-to-video", "kling 4.5 preview, text-to-video, 1080P", {
    input: { resolution: "1080p", draft: false }, ratio: ratios("16:9 9:16 1:1 4:3 3:4 21:9"), seconds: range(3),
  }),
  video("kling-2-6", "Kling 2.6", "kling-2.6/text-to-video", "kling 2.6, text-to-video, without audio-5.0s", {
    input: { sound: false }, ratio: SQUARE_REQUIRED, seconds: oneOf([5], 5, true), maxPrompt: 2500,
  }),
  video("kling-2-5-turbo-pro", "Kling 2.5 Turbo Pro", "kling/v2-5-turbo-text-to-video-pro", "kling 2.5 turbo, text-to-video, Turbo Pro-5.0s", {
    ratio: SQUARE, seconds: oneOf([5], 5, true), maxPrompt: 2500,
  }),
  perSecond("ltx-2-5-fast", "LTX 2.5 Fast", "ltx/2-5-fast-text-to-video", "LTX 2.5 Fast, text to video, 720p", {
    input: { resolution: "720p", fps: 24 }, ratio: LTX, seconds: oneOf([6, 8, 10, 12, 14]),
  }),
  perSecond("ltx-2-5-pro", "LTX 2.5 Pro", "ltx/2-5-pro-text-to-video", "LTX 2.5 Pro, text to video, 720p", {
    input: { resolution: "720p", fps: 24 }, ratio: LTX, seconds: oneOf([6, 8, 10]),
  }),
  perSecond("magi-2", "MAGI-2 1080p", "magi-2/text-to-video", "MAGI-2, text to video, 1080p", {
    input: { resolution: "1080p", generate_audio: true },
    ratio: ratios("16:9 9:16 1:1 4:3 3:4 21:9"), seconds: range(4), maxPrompt: 15000,
  }),
  perSecond("minimax-h3-video", "MiniMax H3 768p", "minimax-h3/text-to-video", "MiniMax H3, text to video, 768p", {
    input: { resolution: "768P" }, ratio: ratios("16:9 9:16 1:1 4:3 3:4 21:9", "aspect_ratio", "16:9"),
    seconds: range(4), maxPrompt: 7000,
  }),
  perSecond("muse-video-2-0", "Muse Video 2.0", "muse/video-2-0", "Muse Video 2.0, video generation, 720p", {
    input: { resolution: "720p", nsfw_checker: true },
    ratio: ratios("16:9 9:16 1:1 4:3 3:4 21:9", "ratio"), seconds: range(4), maxPrompt: 32000,
  }),
  perSecond("pixverse-v6", "PixVerse V6", "pixverse-v6/text-to-video", "pixverse-v6, Text /Image to Video, 720p(with audio)", {
    input: { quality: "720p", generate_audio_switch: true, generate_multi_clip_switch: false }, ratio: PIXVERSE, seconds: range(1),
  }),
  perSecond("pixverse-v6-max", "PixVerse V6 Max", "pixverse-v6-max/text-to-video", "pixverse-v6-max, Text /Image to Video, 720p(with audio)", {
    input: { quality: "720p", generate_audio_switch: true }, ratio: PIXVERSE, seconds: range(1),
  }),
  perSecond("pixverse-v7", "PixVerse V7", "pixverse-v7/text-to-video", "pixverse-v7, Text to Video, 720p", {
    input: { quality: "720p", generate_audio_switch: true }, ratio: PIXVERSE, seconds: range(3), maxPrompt: 20000,
  }),
  video("wan-2-5", "Wan 2.5", "wan/2-5-text-to-video", "wan 2.5, text-to-video, default-5.0s-720p", {
    input: { resolution: "720p", nsfw_checker: true }, ratio: SQUARE, seconds: oneOf([5], 5, true), maxPrompt: 800,
  }),
  video("wan-2-6", "Wan 2.6", "wan/2-6-text-to-video", "wan 2.6, text to video, 5.0s-720p", {
    input: { resolution: "720p", multi_shots: false, nsfw_checker: true }, seconds: oneOf([5], 5, true),
  }),
  perSecond("wan-2-7", "Wan 2.7", "wan/2-7-text-to-video", "wan 2.7 video, text-to-video, 720p", {
    input: { resolution: "720p", nsfw_checker: true }, ratio: ratios("16:9 9:16 1:1 4:3 3:4", "ratio"), seconds: range(2),
  }),
  perSecond("wan-3-0", "Wan 3.0", "wan/3-0-video", "wan 3.0 video, 720p, video", {
    input: { resolution: "720P", audio: true, nsfw_checker: true },
    ratio: ratios("16:9 9:16 1:1 4:3 3:4"), seconds: range(2), maxPrompt: 20000,
  }),
  perSecond("wan-3-0-prime", "Wan 3.0 Prime", "wan/3-0-video-prime", "wan3.0 video prime, 720p, video", {
    input: { resolution: "720P", audio: true, nsfw_checker: true },
    ratio: ratios("16:9 9:16 1:1 4:3 3:4"), seconds: range(2), maxPrompt: 20000,
  }),
];
