// Kie.ai text-to-image: submit a task, then wait for it within one request.
import { mediaModel, kieInput } from "../../providers/kie/index.js";
import { waitForTask, withDeadline, download } from "../../providers/kie/client.js";
import { nowSec } from "./_base.js";

const invalid = (message) => Object.assign(new Error(message), { status: 400 });

export default {
  useExecutor: true,

  async executeViaExecutor(model, body, credentials) {
    const entry = mediaModel(model);
    if (entry?.kind !== "image") throw invalid(`Model gambar tidak dikenal: ${model}`);
    if (body.image || body.images?.length) throw invalid("Model ini hanya membuat gambar dari teks, tanpa gambar masukan.");
    // One task is one paid image.
    if (body.n !== undefined && body.n !== null && Number(body.n) !== 1) throw invalid("Model ini hanya menghasilkan 1 gambar per permintaan.");
    const input = kieInput(entry, { prompt: body.prompt, aspect_ratio: body.aspect_ratio, size: body.size });

    return withDeadline(async (signal) => {
      const files = await waitForTask(entry.task, input, credentials, signal);
      const data = body.response_format === "b64_json"
        ? await Promise.all(files.map(async ({ url }) => ({ b64_json: (await download(url, signal)).buffer.toString("base64") })))
        : files.map(({ url }) => ({ url }));
      return { created: nowSec(), data };
    });
  },

  normalize: (response) => response,
};
