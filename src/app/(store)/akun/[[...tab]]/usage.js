"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Button from "@/shared/components/Button";
import { modelName } from "@/lib/store/catalog";
import Catalog, { Mark } from "../../catalog";
import { mediaSamples, textSamples } from "../../samples";
import { api, Copy, Count, Empty, field, Field, Loading, LoadError, Notice, panel, rpMicro, tok, Segments, useAction, useApi, when } from "../../ui";
import { Bars, lastDays } from "./bars";

export function Keys({ reloadMe }) {
  const { data, error, reload } = useApi("store/keys");
  const { busy, error: failed, run } = useAction();
  const [name, setName] = useState("");
  const [shown, setShown] = useState(null);
  const act = (fn) => run(async () => { await fn(); reload(); reloadMe(); });
  if (!data) return error ? <LoadError error={error} reload={reload} /> : <Loading what="kunci" />;
  const address = `${window.location.origin}/v1`;
  return (
    <div className="flex flex-col gap-6">
      <div className={`${panel} flex flex-wrap items-center gap-3 p-4`}>
        <div className="mr-auto min-w-0"><p className="text-sm text-text-muted">Alamat API</p><code className="break-all">{address}</code></div>
        <Copy text={address} label="Salin alamat" /><Link className="flex h-10 items-center px-2 text-sm font-semibold underline underline-offset-4" href="/akun/panduan">Cara memasang</Link>
      </div>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); act(async () => { const { key } = await api("store/keys", { name }); setShown(key.id); setName(""); }); }}>
        <div className="min-w-48 flex-1"><Field label="Nama kunci"><input className={field} required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="Laptop kantor" /></Field></div>
        <Button type="submit" size="lg" loading={busy}>Buat kunci</Button>
      </form>
      <Notice>{failed}</Notice>
      {!data.keys.length && <Empty art="kunci" title="Belum ada kunci">Buat satu di atas, lalu tempel di aplikasimu.</Empty>}
      <ul className="flex flex-col gap-3">
        {data.keys.map((k) => (
          <li key={k.id} className={`${panel} p-4`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-semibold">{k.name}{!k.isActive && <span className="font-normal text-text-muted"> (nonaktif)</span>}</p>
              <p className="text-sm text-text-muted">Dibuat {when(k.createdAt)}</p>
            </div>
            <code className="mt-2 block break-all rounded-lg bg-surface-2 px-3 py-2 text-sm">{shown === k.id ? k.key : `${k.key.slice(0, 6)}${"•".repeat(12)}${k.key.slice(-4)}`}</code>
            <div className="mt-3 flex flex-wrap gap-2">
              <Copy text={k.key} label="Salin kunci" />
              <Button variant="outline" className="h-10" onClick={() => setShown(shown === k.id ? null : k.id)}>{shown === k.id ? "Sembunyikan" : "Tampilkan"}</Button>
              <Button variant="outline" className="h-10" disabled={busy} onClick={() => act(() => api(`store/keys/${k.id}`, { isActive: !k.isActive }, "PATCH"))}>{k.isActive ? "Nonaktifkan" : "Aktifkan"}</Button>
              <Button variant="ghost" className="h-10 text-danger" disabled={busy} onClick={() => { if (confirm(`Hapus kunci "${k.name}"? Aplikasi yang memakainya langsung berhenti.`)) act(() => api(`store/keys/${k.id}`, undefined, "DELETE")); }}>Hapus</Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Prices({ me }) {
  const { data, error, reload } = useApi("store/info");
  if (!data) return error ? <LoadError error={error} reload={reload} /> : <Loading what="daftar model" />;
  return <Catalog prices={data.prices} freeDaily={me.config.freeDailyRequests} heading={false} />;
}

/** Chat against the customer's own key, so it is priced and metered like any other request. */
export function Studio({ reloadMe }) {
  const keys = useApi("store/keys");
  const info = useApi("store/info");
  const [model, setModel] = useState("");
  const [text, setText] = useState("");
  const [log, setLog] = useState([]);
  const [error, setError] = useState("");
  const abort = useRef(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => abort.current?.abort(), []);

  if (!keys.data || !info.data) {
    const failed = keys.error || info.error;
    return failed ? <LoadError error={failed} reload={() => { keys.reload(); info.reload(); }} /> : <Loading what="model" />;
  }
  const key = keys.data.keys.find((k) => k.isActive)?.key;
  const models = info.data.prices.filter((p) => p.kind === "text");
  if (!key) return <p className="text-text-muted">Perlu satu kunci aktif. <Link className="font-semibold underline" href="/akun/kunci">Buat kunci API</Link></p>;
  if (!models.length) return <p className="text-text-muted">Belum ada model yang dijual.</p>;
  const chosen = model || models[0].model;

  const send = async (e) => {
    e.preventDefault();
    const next = [...log, { role: "user", content: text }];
    setLog([...next, { role: "assistant", content: "" }]);
    setText("");
    setError("");
    setBusy(true);
    abort.current = new AbortController();
    try {
      const res = await fetch("/v1/chat/completions", {
        method: "POST", signal: abort.current.signal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: chosen, messages: next, stream: true }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error?.message || body.error || `Permintaan gagal (${res.status})`);
      }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      let answer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop();
        for (const line of lines) {
          if (!line.startsWith("data:") || line.includes("[DONE]")) continue;
          const chunk = JSON.parse(line.slice(5));
          if (chunk.error) throw new Error(chunk.error.message || "Model gagal menjawab");
          answer += chunk.choices?.[0]?.delta?.content || "";
        }
        setLog([...next, { role: "assistant", content: answer }]);
      }
      if (!answer) throw new Error("Model tidak mengirim jawaban. Coba lagi atau pilih model lain.");
    } catch (err) {
      setLog((l) => l.filter((m, i) => i < l.length - 1 || m.content));
      if (err.name !== "AbortError") setError(err.message);
    } finally {
      setBusy(false);
      reloadMe();
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1"><Field label="Model">
          <select className={field} value={chosen} onChange={(e) => setModel(e.target.value)}>{models.map((m) => <option key={m.model} value={m.model}>{modelName(m)}</option>)}</select>
        </Field></div>
        {log.length > 0 && <Button size="lg" variant="outline" disabled={busy} onClick={() => setLog([])}>Percakapan baru</Button>}
      </div>
      <p className="text-sm text-text-muted">Pemakaian di sini memotong token atau saldomu. Percakapan hilang saat halaman ditutup.</p>
      <div aria-live="polite" className={`${panel} flex min-h-64 flex-col gap-5 p-4 sm:p-5`}>
        {!log.length && <p className="m-auto text-text-muted">Tulis pesan untuk mencoba model.</p>}
        {log.map((m, i) => (
          <div key={i}>
            <p className="text-xs font-semibold text-text-muted">{m.role === "user" ? "Kamu" : chosen}</p>
            <p className="mt-1 whitespace-pre-wrap break-words leading-relaxed">{m.content || "Menunggu jawaban…"}</p>
          </div>
        ))}
      </div>
      <Notice>{error}</Notice>
      <form className="flex items-end gap-2" onSubmit={send}>
        <textarea aria-label="Pesan" required rows={2} className={`${field} h-auto resize-y py-2.5`} value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!busy && text.trim()) e.currentTarget.form.requestSubmit(); } }} />
        {busy ? <Button size="lg" variant="outline" onClick={() => abort.current?.abort()}>Berhenti</Button> : <Button type="submit" size="lg">Kirim</Button>}
      </form>
    </div>
  );
}

const whole = (n) => n.toLocaleString("id-ID");
/** The chosen period added up. */
function Totals({ totals }) {
  const rows = [["Permintaan", totals.requests, whole], ["Token terpakai", totals.tokens, tok], ["Token paket terpotong", totals.packageTokens, tok], ["Saldo terpotong", totals.costMicro, rpMicro]];
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border xl:grid-cols-4">
      {rows.map(([label, value, format]) => <div key={label} className="bg-surface p-4 sm:p-5"><dt className="text-sm text-text-muted">{label}</dt><dd className="readout mt-1 text-2xl"><Count value={value} format={format} from={0} /></dd></div>)}
    </dl>
  );
}

export function Usage() {
  const [days, setDays] = useState(7);
  const { data, error, reload } = useApi(`store/usage?days=${days}`);
  return (
    <div className="flex flex-col gap-8">
      <div className="flex"><Segments label="Rentang" options={[[1, "Hari ini"], [7, "7 hari"], [30, "30 hari"], [90, "90 hari"]]} value={days} onChange={setDays} /></div>
      {!data ? (error ? <LoadError error={error} reload={reload} /> : <Loading what="pemakaian" />)
        : !data.recent.length ? <p className="text-text-muted">Belum ada pemakaian di rentang ini.</p> : (
          <>
            <Totals totals={data.totals} />
            <section>
              <h2 className="text-lg">Token per hari</h2>
              <Bars days={lastDays(data.days, days)} className="mt-4" />
            </section>
            <Table title="Per model" head={["Model", "Permintaan", "Terpakai", "Saldo terpotong"]} rows={data.models.map((m) => [named(m.key), m.requests.toLocaleString("id-ID"), m.units ? `${m.units} hasil` : tok(m.tokens), rpMicro(m.costMicro)])} />
            <Table title="50 permintaan terakhir" head={["Waktu", "Model", "Kunci", "Input", "Output", "Token paket terpotong", "Saldo terpotong"]}
              rows={data.recent.map((r) => [when(r.createdAt), named(r.model), r.keyName || "Dihapus", ...(r.units ? ["1 hasil", "", r.costMicro ? "0" : "1"] : [tok(r.promptTokens), tok(r.completionTokens), tok(r.packageTokens)]), rpMicro(r.costMicro)])} />
          </>
        )}
    </div>
  );
}

const named = (id) => <span className="flex items-center gap-2.5"><Mark model={{ model: id }} className="size-6 rounded-md" />{id}</span>;

function Table({ title, head, rows }) {
  return (
    <section>
      <h2 className="text-lg">{title}</h2>
      <div className={`${panel} mt-3 overflow-x-auto`}>
        <table className="w-full whitespace-nowrap text-left text-sm tabular-nums">
          <thead className="border-b border-border text-text-muted"><tr>{head.map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i} className="border-b border-border-subtle last:border-0">{r.map((c, j) => <td key={j} className="px-4 py-2.5">{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}

function Sample({ title, note, code }) {
  return (
    <section>
      <div className="flex items-center justify-between gap-3"><h2 className="text-lg">{title}</h2><Copy text={code} /></div>
      {note && <p className="mt-1 text-sm text-text-muted">{note}</p>}
      <pre tabIndex={0} aria-label={`Contoh ${title}`} className={`${panel} mt-3 overflow-x-auto p-4 text-sm leading-relaxed`}><code>{code}</code></pre>
    </section>
  );
}

export function Guide() {
  const { data } = useApi("store/info");
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const [lang, setLang] = useState("curl");
  const of = (kind) => data?.prices.find((p) => p.kind === kind);
  const media = mediaSamples(origin, { image: of("image"), video: of("video"), audio: of("audio"), music: of("music") });
  return (
    <div className="flex flex-col gap-8">
      <p className="max-w-prose leading-relaxed text-text-muted">Isi alamat server <code className="text-text-main">{origin}/v1</code> dan kuncimu di aplikasi yang mendukung OpenAI. Ganti KUNCI_API pada contoh dengan <Link className="underline" href="/akun/kunci">kunci milikmu</Link>.</p>
      {textSamples(origin, of("text")?.model || "NAMA_MODEL").map(([title, code]) => <Sample key={title} title={title} code={code} />)}
      {media.length > 0 && (
        <div>
          <h2 className="text-lg">Contoh {new Intl.ListFormat("id-ID").format(media.map((m) => m.title.replace("Buat ", "")))}</h2>
          <div className="mt-3 flex"><Segments label="Bahasa contoh" options={["curl", "Python", "JavaScript"].map((l) => [l, l])} value={lang} onChange={setLang} /></div>
        </div>
      )}
      {media.map((m) => <Sample key={m.title} title={m.title} note={m.note} code={m.code[lang]} />)}
      <section>
        <h2 className="text-lg">Arti penolakan</h2>
        <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[4rem_1fr]">
          {[["401", "Kunci salah, nonaktif, atau dikirim di tempat yang tidak didukung."], ["402", "Token paket dan saldo tidak cukup."], ["403", "Model tidak ada di daftar atau jenis layanan belum dijual."], ["429", "Terlalu cepat, atau jatah model gratis hari ini habis."]].map(([c, t]) => (
            <div key={c} className="contents"><dt className="font-semibold tabular-nums">{c}</dt><dd className="text-text-muted">{t}</dd></div>
          ))}
        </dl>
      </section>
    </div>
  );
}
