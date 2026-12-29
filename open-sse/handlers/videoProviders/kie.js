// Kie.ai video and music jobs on the async /videos flow.
import { MEDIA, mediaModel, kieInput } from "../../providers/kie/index.js";
import { kieError, parseTask } from "../../providers/kie/client.js";

const fail = (status, message) => Object.assign(new Error(message), { status });
const AUDIO_URL = /\.(mp3|wav|flac|m4a|aac|ogg)(\?|$)/i;

function buildCreate(rawBody) {
  let body;
  try {
    body = JSON.parse(String(rawBody));
  } catch {
    throw fail(400, "Body harus berupa JSON.");
  }
  const entry = mediaModel(body?.model);
  if (entry?.kind !== "video" && entry?.kind !== "music") throw fail(400, `Model video atau musik tidak dikenal: ${body?.model}`);
  if (body.image || body.image_url || body.images?.length || body.image_urls?.length) {
    throw fail(400, "Model ini hanya menerima teks, tanpa gambar masukan.");
  }
  return { model: entry.task, input: kieInput(entry, { ...body, duration: body.duration ?? body.seconds }) };
}

export default {
  // Never pass a raw upstream body through: it would look like success to billing.
  strict: true,

  buildRequest({ config, action, requestId, rawBody, token }) {
    const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
    if (requestId) {
      if (!/^[\w-]{1,128}$/.test(requestId)) return { error: "ID tugas tidak valid." };
      return { method: "GET", url: `${config.baseUrl}/recordInfo?taskId=${requestId}`, headers };
    }
    if (action !== "generations") return { error: "Kie hanya mendukung pembuatan baru (generations)." };
    try {
      return {
        method: "POST",
        url: `${config.baseUrl}/createTask`,
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(buildCreate(rawBody)),
      };
    } catch (error) {
      if (error.status !== 400) throw error;
      return { error: error.message };
    }
  },

  transformResponse(json, { requestId } = {}) {
    if (json?.code !== 200) {
      const error = kieError(json, 502);
      // A 404 on a poll would lock the account for hours; an unknown task is the caller's mistake.
      if (requestId && error.status === 404) error.status = 400;
      throw error;
    }
    const { data } = json;
    if (!requestId) {
      if (!data?.taskId) throw fail(502, "Kie tidak mengembalikan ID tugas.");
      return { id: data.taskId, request_id: data.taskId, status: "queued" };
    }
    if (!data) throw fail(400, "Tugas tidak ditemukan.");

    const task = parseTask(data);
    const out = { id: requestId, status: task.status };
    if (task.status === "failed") out.error = { message: `Pembuatan gagal: ${task.error}` };
    if (task.status === "completed") {
      const kind = MEDIA.find((m) => m.task === data.model)?.kind;
      if (kind === "music" || kind === "audio" || (!kind && AUDIO_URL.test(task.files[0].url))) out.audio = task.files;
      else out.video = { url: task.files[0].url };
    }
    return out;
  },
};
