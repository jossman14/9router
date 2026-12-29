// Kie.ai speech: submit a task, wait for it, return the audio itself.
import { mediaModel, kieInput } from "../../providers/kie/index.js";
import { waitForTask, withDeadline, download } from "../../providers/kie/client.js";

function audioFormat(url, type) {
  const ext = /\.(mp3|wav|flac|m4a|aac|ogg|opus)(\?|$)/i.exec(url)?.[1];
  if (ext) return ext.toLowerCase();
  return /wav/.test(type) ? "wav" : /ogg/.test(type) ? "ogg" : "mp3";
}

export default {
  async synthesize(text, model, credentials, responseFormat, { options } = {}) {
    // "model" or "model/voice"
    const [id, ...voice] = String(model).split("/");
    const entry = mediaModel(id);
    if (entry?.kind !== "audio") throw Object.assign(new Error(`Model suara tidak dikenal: ${id}`), { status: 400 });
    const input = kieInput(entry, { prompt: text, voice: options?.voice || voice.join("/") });

    return withDeadline(async (signal) => {
      const [file] = await waitForTask(entry.task, input, credentials, signal);
      const { buffer, type } = await download(file.url, signal);
      return { base64: buffer.toString("base64"), format: audioFormat(file.url, type) };
    });
  },
};
