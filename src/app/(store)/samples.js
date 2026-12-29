// The same snippets on the landing page and in the account guide.
export function textSamples(origin, model) {
  return [
    ["curl", `curl ${origin}/v1/chat/completions \\\n  -H "Authorization: Bearer KUNCI_API" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"${model}","messages":[{"role":"user","content":"Halo"}]}'`],
    ["Python", `from openai import OpenAI\n\nclient = OpenAI(\n    base_url="${origin}/v1",\n    api_key="KUNCI_API",\n)\nr = client.chat.completions.create(\n    model="${model}",\n    messages=[{"role": "user", "content": "Halo"}],\n)\nprint(r.choices[0].message.content)`],
    ["Claude Code", `export ANTHROPIC_BASE_URL="${origin}"\nexport ANTHROPIC_AUTH_TOKEN="KUNCI_API"\nexport ANTHROPIC_MODEL="${model}"\nclaude`],
  ];
}

const LINKS = "Tautan hasil berlaku 14 hari, jadi unduh dan simpan filenya.";

/** One entry per media kind that has a model, each in curl, Python and JavaScript. */
export function mediaSamples(origin, { image, video, audio, music }) {
  const api = `${origin}/v1`;
  const json = (v) => JSON.stringify(v);
  const curl = (path, body) => `curl ${api}/${path} \\\n  -H "Authorization: Bearer KUNCI_API" \\\n  -H "Content-Type: application/json" \\\n  -d '${json(body)}'`;
  const python = (path, body) => `import requests\n\nr = requests.post(\n    "${api}/${path}",\n    headers={"Authorization": "Bearer KUNCI_API"},\n    json=${json(body)},\n    timeout=600,\n)\nr.raise_for_status()`;
  const js = (path, body) => `const r = await fetch("${api}/${path}", {\n  method: "POST",\n  headers: { Authorization: "Bearer KUNCI_API", "Content-Type": "application/json" },\n  body: JSON.stringify(${json(body)}),\n});\nif (!r.ok) throw new Error(await r.text());`;
  /** Video and music: create a job, then ask for its status until it ends. */
  const job = (create, poll, body, pyResult, jsResult) => ({
    curl: `${curl(create, body)}\n\n# Ganti ID dengan id dari jawaban di atas. Ulangi tiap beberapa detik\n# sampai status "completed" atau "failed".\ncurl ${api}/${poll}/ID -H "Authorization: Bearer KUNCI_API"`,
    Python: `import time\nimport requests\n\napi = "${api}"\nauth = {"Authorization": "Bearer KUNCI_API"}\n\nr = requests.post(f"{api}/${create}", headers=auth, timeout=60,\n    json=${json(body)})\nr.raise_for_status()\njob = r.json()["id"]\n\nwhile True:\n    time.sleep(5)\n    r = requests.get(f"{api}/${poll}/{job}", headers=auth, timeout=60)\n    r.raise_for_status()\n    s = r.json()\n    if s["status"] in ("completed", "failed"):\n        break\n\nif s["status"] == "failed":\n    raise SystemExit(s["error"]["message"])\n${pyResult}`,
    JavaScript: `const api = "${api}";\nconst auth = { Authorization: "Bearer KUNCI_API" };\nconst call = async (path, init) => {\n  const r = await fetch(api + path, init);\n  if (!r.ok) throw new Error(await r.text());\n  return r.json();\n};\n\nconst { id } = await call("/${create}", {\n  method: "POST",\n  headers: { ...auth, "Content-Type": "application/json" },\n  body: JSON.stringify(${json(body)}),\n});\n\nlet s;\ndo {\n  await new Promise((done) => setTimeout(done, 5000));\n  s = await call(\`/${poll}/\${id}\`, { headers: auth });\n} while (!["completed", "failed"].includes(s.status));\n\nif (s.status === "failed") throw new Error(s.error.message);\n${jsResult}`,
  });
  const picture = image && { model: image.model, prompt: "Kucing oranye di atas becak", aspect_ratio: image.exampleRatio || undefined };
  const clip = video && { model: video.model, prompt: "Ombak pagi di pantai", duration: video.exampleSeconds || undefined, aspect_ratio: video.exampleRatio || undefined };
  const speech = audio && { model: audio.model, input: "Selamat pagi, pesananmu sudah siap." };
  const song = music && { model: music.model, prompt: "Lagu tentang hujan sore di kota" };
  return [
    image && {
      title: "Buat gambar", note: `Satu permintaan menghasilkan satu gambar. Pilihan aspect_ratio berbeda tiap model. ${LINKS}`,
      code: {
        curl: curl("images/generations", picture),
        Python: `${python("images/generations", picture)}\nprint(r.json()["data"][0])`,
        JavaScript: `${js("images/generations", picture)}\nconsole.log((await r.json()).data[0]);`,
      },
    },
    video && {
      title: "Buat video",
      note: `${video.maxSeconds ? `Paling lama ${video.maxSeconds} detik. ` : ""}Pilihan duration dan aspect_ratio berbeda tiap model. Kalau pembuatan gagal, saldonya kembali otomatis. ${LINKS}`,
      code: job("videos/generations", "videos", clip, `print(s["video"]["url"])`, `console.log(s.video.url);`),
    },
    audio && {
      title: "Buat suara", note: "Jawabannya langsung berupa file mp3. Pilihan suara bisa diisi lewat voice (opsional).",
      code: {
        curl: `${curl("audio/speech", speech)} \\\n  --fail --output suara.mp3`,
        Python: `${python("audio/speech", speech)}\nwith open("suara.mp3", "wb") as f:\n    f.write(r.content)`,
        JavaScript: `import { writeFile } from "node:fs/promises";\n\n${js("audio/speech", speech)}\nawait writeFile("suara.mp3", Buffer.from(await r.arrayBuffer()));`,
      },
    },
    music && {
      title: "Buat musik",
      note: `lyrics, style, dan instrumental boleh ditambahkan. Kalau pembuatan gagal, saldonya kembali otomatis. ${LINKS}`,
      code: job("audio/music", "audio/music", song, `for a in s["audio"]:\n    print(a["url"])`, `for (const a of s.audio) console.log(a.url);`),
    },
  ].filter(Boolean);
}
