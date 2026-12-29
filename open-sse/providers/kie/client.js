// Kie.ai task API shared by the image, video, speech and music adapters.
export const KIE_API = "https://api.kie.ai/api/v1";
// Cloudflare cuts a request at 100 s.
export const KIE_WAIT_MS = 95000;
const MAX_DOWNLOAD_BYTES = 30 * 1024 * 1024;

const fail = (status, message) => Object.assign(new Error(message), { status });

export function kieStatus(code) {
  const n = Number(code);
  const known = { 410: 404, 422: 400, 430: 429, 433: 402, 455: 503, 505: 503 }[n];
  if (known) return known;
  return n >= 400 && n < 500 ? n : 502;
}

export function kieError(json, httpStatus) {
  const code = json?.code && json.code !== 200 ? json.code : httpStatus;
  return fail(kieStatus(code), String(json?.msg || json?.message || json?.error?.message || `Kie error ${code || ""}`).slice(0, 500));
}

async function call(path, credentials, { body, signal } = {}) {
  const res = await fetch(`${KIE_API}${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${credentials?.apiKey || credentials?.accessToken}`,
      ...(body && { "Content-Type": "application/json" }),
    },
    body: body && JSON.stringify(body),
    signal,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || json?.code !== 200) throw kieError(json, res.status);
  return json.data;
}

export async function createTask(model, input, credentials, signal) {
  const data = await call("/jobs/createTask", credentials, { body: { model, input }, signal });
  if (!data?.taskId) throw fail(502, "Kie tidak mengembalikan ID tugas.");
  return data.taskId;
}

export function getTask(taskId, credentials, signal) {
  return call(`/jobs/recordInfo?taskId=${encodeURIComponent(taskId)}`, credentials, { signal });
}

const parseJson = (value) => {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return null; }
};

const isHttps = (url) => typeof url === "string" && url.startsWith("https://");

// Suno answers with clips in `response.data[]`, everything else with `resultJson.resultUrls`.
function taskFiles(data) {
  const result = parseJson(data.resultJson);
  const clips = parseJson(data.response)?.data ?? result?.data;
  if (Array.isArray(clips)) {
    const files = clips
      .filter((c) => isHttps(c?.audio_url))
      .map((c) => ({
        url: c.audio_url,
        ...(c.title && { title: c.title }),
        ...(Number.isFinite(c.duration) && { duration: c.duration }),
      }));
    if (files.length) return files;
  }
  return (Array.isArray(result?.resultUrls) ? result.resultUrls : []).filter(isHttps).map((url) => ({ url }));
}

export function parseTask(data) {
  if (data?.state === "fail") return { status: "failed", files: [], refused: /^4(00|22)$/.test(data.failCode), error: String(data.failMsg || data.failCode || "unknown").slice(0, 300) };
  if (data?.state === "success") {
    const files = taskFiles(data);
    return files.length ? { status: "completed", files } : { status: "failed", files, error: "Tidak ada hasil." };
  }
  return { status: data?.state === "waiting" || data?.state === "queuing" ? "queued" : "in_progress", files: [] };
}

// One deadline for the whole exchange: submit, polling and result download.
export async function withDeadline(run, ms = KIE_WAIT_MS) {
  const controller = new AbortController();
  let timer;
  const expired = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = fail(504, `Proses lebih dari ${ms / 1000} detik. Coba lagi atau pilih model yang lebih cepat.`);
      controller.abort(error);
      reject(error);
    }, ms);
  });
  try {
    return await Promise.race([run(controller.signal), expired]);
  } finally {
    clearTimeout(timer);
  }
}

export async function waitForTask(model, input, credentials, signal) {
  const taskId = await createTask(model, input, credentials, signal);
  for (let wait = 2000; ; wait = 2500) {
    await new Promise((resolve) => setTimeout(resolve, wait));
    signal?.throwIfAborted();
    let task;
    try {
      task = parseTask(await getTask(taskId, credentials, signal));
    } catch (error) {
      // The job is already paid for: ride out poll errors until the deadline.
      if (error.status === 401) throw error;
      continue;
    }
    if (task.status === "completed") return task.files;
    if (task.status === "failed") throw fail(task.refused ? 400 : 502, task.error);
  }
}

export async function download(url, signal) {
  const res = await fetch(url, { signal });
  if (!res.ok || !res.body) throw fail(502, "Gagal mengunduh hasil dari Kie.");
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.byteLength;
    if (size > MAX_DOWNLOAD_BYTES) throw fail(502, "Hasil dari Kie terlalu besar. Gunakan format url.");
    chunks.push(chunk);
  }
  return { buffer: Buffer.concat(chunks), type: res.headers.get("content-type") || "" };
}

// Key check for the dashboard: the credit balance call is free. Kie answers 200 with the real code in the body.
export async function checkKieKey(apiKey, fetchFn = fetch) {
  const res = await fetchFn(`${KIE_API}/chat/credit`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(10000),
  });
  const json = await res.json().catch(() => null);
  const code = json?.code ?? res.status;
  if (code === 200) return { valid: true, error: null };
  return { valid: false, error: code === 401 ? "Invalid API key" : json?.msg || `Kie error ${code}` };
}
