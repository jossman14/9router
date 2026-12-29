// The same snippets on the landing page and in the account guide.
export function textSamples(origin, model) {
  return [
    ["curl", `curl ${origin}/v1/chat/completions \\\n  -H "Authorization: Bearer KUNCI_API" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"${model}","messages":[{"role":"user","content":"Halo"}]}'`],
    ["Python", `from openai import OpenAI\n\nclient = OpenAI(\n    base_url="${origin}/v1",\n    api_key="KUNCI_API",\n)\nr = client.chat.completions.create(\n    model="${model}",\n    messages=[{"role": "user", "content": "Halo"}],\n)\nprint(r.choices[0].message.content)`],
    ["Claude Code", `export ANTHROPIC_BASE_URL="${origin}"\nexport ANTHROPIC_AUTH_TOKEN="KUNCI_API"\nexport ANTHROPIC_MODEL="${model}"\nclaude`],
  ];
}

export function mediaSamples(origin, image, video) {
  const post = (path, body) => `curl ${origin}/v1/${path} \\\n  -H "Authorization: Bearer KUNCI_API" \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(body)}'`;
  return [
    image && ["Buat gambar", post("images/generations", { model: image.model, prompt: "Kucing oranye di atas becak" }), "Satu permintaan menghasilkan satu gambar."],
    video && ["Buat video", `${post("videos/generations", { model: video.model, prompt: "Ombak pagi di pantai", duration: video.maxSeconds })}\n\n# Ambil hasilnya dengan request_id dari jawaban di atas\ncurl ${origin}/v1/videos/REQUEST_ID -H "Authorization: Bearer KUNCI_API"`, `Paling lama ${video.maxSeconds} detik. Kalau pembuatan gagal, kuota atau saldomu kembali saat statusnya kamu cek.`],
  ].filter(Boolean);
}
