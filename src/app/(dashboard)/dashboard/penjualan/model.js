"use client";

import Link from "next/link";
import { useState } from "react";
import Button from "@/shared/components/Button";
import Toggle from "@/shared/components/Toggle";
import { cn } from "@/shared/utils/cn";
import { packRates } from "@/lib/store/catalog";
import { packable, times } from "@/app/(store)/catalog";
import { api, field, Field, KIND, Notice, rp, Segments, tok, unitName, useAction, useApi, when } from "@/app/(store)/ui";
import { Dialog, More, Ready, Section } from "./bagian";
import { usd } from "./ringkasan";

const NEW_PRICE = { model: "", label: "", kind: "text", unitIdr: 0, unitPer: "", maxSeconds: 5, inputIdr: 0, outputIdr: 0, isFree: false, isActive: true, sortOrder: 0 };
// The units a kind can be priced in besides "per result"; the server accepts no other pairing.
const UNITS = { video: ["second", "Per detik"], music: ["second", "Per detik"], audio: ["1k", "Per 1.000 karakter"] };
const PAGE = 25;

const SOURCES = [["sellOwn", "own", "Ollama Cloud (langgananmu)"], ["sellKie", "kie", "Kie.ai"], ["sellMoyra", "moyra", "Moyra"], ["sellKenari", "kenari", "Kenari"]];
const STATUS = {
  ok: ["Aktif", "text-success"], empty: ["Saldo habis", "text-danger"], failed: ["Tidak bisa dihubungi, memakai harga terakhir", "text-danger"], missing: ["Belum tersambung", "text-danger"],
};

export default function Models({ onChange }) {
  const source = useApi("sales/catalog");
  const reload = () => { source.reload(); onChange(); };
  return (
    <Ready source={source} what="model">{(data) => (
      <div className="flex flex-col gap-6">
        <Sources {...data} onSaved={reload} />
        <PriceList {...data} onSaved={reload} />
      </div>
    )}</Ready>
  );
}

/** Where models come from: one switch each, then the markup that prices them all. */
function Sources({ config, reseller, stock, prices, onSaved }) {
  const { busy, error, run } = useAction();
  const [markup, setMarkup] = useState(config.markupPct);
  const [doing, setDoing] = useState("");
  const save = (key, body) => { setDoing(key); return run(async () => { await api("sales/resell", body); onSaved(); }); };
  const providerOf = (name) => name === "own" ? null : reseller.providers[name];
  const count = (name) => prices.filter((p) => p.isActive && (p.upstream?.startsWith(`${(name === "own" ? stock : providerOf(name))?.prefix}/`))).length;
  const note = (name, on) => {
    if (!on) return "Tidak dijual.";
    if (name === "own") return `${count(name)} model dijual. ${stock.tokens === null ? "Sisa token belum bisa dihitung." : `Sisa sekitar ${tok(stock.tokens)} token.`} Bisa dibayar dengan paket atau saldo.`;
    const p = providerOf(name);
    if (!p) return "Menunggu pembaruan harga.";
    const [text, tone] = STATUS[p.status];
    return <><span className={cn("font-semibold", tone)}>{text}.</span> {p.status === "missing" ? <Link className="underline underline-offset-4" href="/dashboard/providers">Pasang kuncinya di halaman Providers.</Link> : `${count(name)} model dijual.`}{typeof p.creditUsd === "number" && ` Sisa saldo ${usd(p.creditUsd)}.`} Dibayar dari saldo pelanggan.</>;
  };
  const flip = (key, name, label) => {
    if (config[key] && count(name) > 0 && !confirm(`Berhenti menjual ${count(name)} model dari ${label}? Bisa dinyalakan lagi kapan saja.`)) return;
    save(key, { [key]: !config[key] });
  };
  const changed = markup !== config.markupPct;
  return (
    <Section title="Sumber model" note="Nyalakan penyedia yang modelnya mau kamu jual. Harga dan daftar modelnya terisi sendiri.">
      <ul className="mt-3 divide-y divide-border-subtle" aria-busy={busy}>
        {SOURCES.map(([key, name, label]) => (
          <li key={key} className="flex items-center gap-4 py-3.5">
            <div className="mr-auto min-w-0 text-sm"><p className="font-semibold">{label}</p><p className="mt-0.5 text-text-muted">{busy && doing === key ? "Memperbarui daftar dan harga, beberapa detik…" : note(name, config[key])}</p></div>
            <Toggle checked={config[key]} disabled={busy} title={`Jual model dari ${label}`} onChange={() => flip(key, name, label)} />
          </li>
        ))}
      </ul>
      <form className="mt-2 border-t border-border pt-5" onSubmit={(e) => { e.preventDefault(); save("markup", { markupPct: Number(markup) }); }}>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-40"><Field label="Keuntungan (%)"><input className={field} type="number" min={0} max={300} required value={markup} onChange={(e) => setMarkup(e.target.value === "" ? "" : Number(e.target.value))} /></Field></div>
          <Button type="submit" size="lg" variant={changed ? "primary" : "outline"} loading={busy && doing === "markup"} disabled={busy}>{changed ? "Simpan dan hitung ulang" : "Perbarui harga sekarang"}</Button>
        </div>
        <p className="mt-3 text-sm">Contoh: modal {rp(10_000)} dijual {rp(10_000 * (1 + (Number(markup) || 0) / 100))}.</p>
        <p className="mt-1 text-xs text-text-muted">Harga ikut penyedia tiap jam selama toko dikunjungi.{reseller.at > 0 && ` Terakhir ${when(new Date(reseller.at).toISOString())}.`}{reseller.rate > 0 && ` Kurs ${rp(reseller.rate)} per US$1.`}</p>
      </form>
      {error && <div className="mt-4"><Notice>{error}</Notice></div>}
    </Section>
  );
}

const pair = (a, b) => `${rp(a)} / ${rp(b)}`;
const costOf = (p) => !p.costInputIdr ? "" : p.kind === "text" ? pair(p.costInputIdr, p.costOutputIdr) : rp(p.costInputIdr);
const priceOf = (p) => p.isFree ? "Gratis" : p.kind === "text" ? (p.inputIdr + p.outputIdr ? pair(p.inputIdr, p.outputIdr) : "Hanya lewat paket") : p.unitIdr ? rp(p.unitIdr) : "Hanya lewat paket";
const unitOf = (p) => p.kind === "text" ? "input / output" : `per ${unitName(p.kind, p.unitPer)}`;

function PriceList({ prices, combos, onSaved }) {
  const [q, setQ] = useState("");
  const [onSale, setOnSale] = useState(true);
  const [kindPick, setKind] = useState("text");
  const [all, setAll] = useState(false);
  const [edit, setEdit] = useState(null);
  const [problem, setProblem] = useState(null); // { model, text }: shown on the row it is about
  const { busy, run } = useAction();
  const [doing, setDoing] = useState("");
  const match = prices.filter((p) => p.isActive === onSale && `${p.model} ${p.label || ""} ${p.upstream || ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  const kinds = Object.keys(KIND).filter((k) => match.some((p) => p.kind === k));
  const kind = kinds.includes(kindPick) ? kindPick : kinds[0];
  const found = match.filter((p) => p.kind === kind);
  const shown = all || q ? found : found.slice(0, PAGE);
  const flip = (p) => {
    setDoing(p.model);
    setProblem(null);
    run(async () => {
      try { await api("sales/prices/sale", { model: p.model, on: !p.isActive }); } catch (e) { setProblem({ model: p.model, text: e.message }); }
      onSaved();
    });
  };
  const why = (p) => p.isActive ? "" : p.auto && !p.hidden ? "Sumbernya mati atau tidak lagi menyediakannya" : "Kamu sembunyikan";
  return (
    <Section title="Daftar model" note="Pelanggan hanya bisa memakai model yang dijual." action={<Button size="lg" variant="outline" onClick={() => setEdit(NEW_PRICE)}>Tambah model manual</Button>}>
      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <Segments label="Status" options={[[true, `Dijual ${prices.filter((p) => p.isActive).length}`], [false, `Tidak dijual ${prices.filter((p) => !p.isActive).length}`]]} value={onSale} onChange={setOnSale} />
        <input aria-label="Cari model" type="search" placeholder="Cari nama atau sumber" className={cn(field, "sm:w-64")} value={q} onChange={(e) => setQ(e.target.value)} />
        {kinds.length > 1 && <select aria-label="Jenis model" className={cn(field, "sm:w-44")} value={kind} onChange={(e) => setKind(e.target.value)}>{kinds.map((k) => <option key={k} value={k}>{KIND[k]} ({match.filter((p) => p.kind === k).length})</option>)}</select>}
      </div>
      {!shown.length ? <p className="mt-6 text-sm text-text-muted">{q ? "Tidak ada model yang cocok." : onSale ? "Belum ada model yang dijual. Nyalakan salah satu sumber di atas." : "Semua model sedang dijual."}</p> : (
        <>
          <p className="mt-4 text-xs text-text-muted">{kind === "text" ? "Harga per 1 juta token, input / output. Potong paket ×2 berarti 1 token memotong 2 token paket; angkanya mengikuti modal, jadi model mahal tidak membuat paket rugi." : "Harga dalam rupiah, sesuai satuan yang tertulis."}</p>
          <div className="mt-2 hidden grid-cols-[minmax(0,1fr)_11rem_12rem_3.5rem_5rem] gap-4 border-b border-border pb-2 text-sm text-text-muted lg:grid" aria-hidden="true"><span>Model</span><span className="text-right">Modal</span><span className="text-right">Harga jual</span><span>Dijual</span><span /></div>
          <ul className="divide-y divide-border-subtle">
            {shown.map((p) => (
              <li key={p.model} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-3 text-sm lg:grid-cols-[minmax(0,1fr)_11rem_12rem_3.5rem_5rem]">
                <div className="min-w-0"><p className="font-semibold">{p.label || p.model}{p.upstream && !p.auto && <span className="ml-2 rounded-md bg-surface-3 px-1.5 py-0.5 text-xs font-medium">Harga sendiri</span>}</p>{p.label && <p className="break-all font-mono text-xs text-text-muted">{p.model}</p>}{p.kind === "text" && packable(p) && <p className="text-xs tabular-nums text-text-muted">Potong paket {packRates(p).map(times).join(" / ")}</p>}{why(p) && <p className="text-xs text-text-muted">{why(p)}</p>}</div>
                <div className="order-last tabular-nums text-text-muted lg:order-none lg:text-right">{costOf(p) && <><span className="lg:hidden">Modal </span>{costOf(p)}</>}</div>
                <div className="order-last col-start-1 tabular-nums lg:order-none lg:col-start-auto lg:text-right"><span className="text-text-muted lg:hidden">Dijual </span><span className="font-semibold">{priceOf(p)}</span>{p.kind !== "text" && <span className="text-text-muted lg:block lg:text-xs"> {unitOf(p)}</span>}</div>
                <Toggle checked={p.isActive} disabled={busy} title={`Jual ${p.label || p.model}`} className={cn("justify-self-end lg:justify-self-start", busy && doing === p.model && "animate-pulse")} onChange={() => flip(p)} />
                <Button variant="outline" className="order-last col-start-2 row-start-2 h-10 lg:order-none lg:col-start-auto lg:row-start-auto" onClick={() => setEdit({ ...p, label: p.label || "", unitPer: p.unitPer || "", maxSeconds: p.maxSeconds ?? 5 })}>Ubah<span className="sr-only"> {p.label || p.model}</span></Button>
                {problem?.model === p.model && <div className="order-last col-span-full"><Notice>{problem.text}</Notice></div>}
              </li>
            ))}
          </ul>
          {found.length > shown.length && <Button size="lg" variant="outline" className="mt-4" onClick={() => setAll(true)}>Tampilkan semua {found.length} model</Button>}
        </>
      )}
      {edit && <PriceForm initial={edit} combos={combos} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); onSaved(); }} />}
    </Section>
  );
}

/** "untung 25%" next to a price, so a loss is seen before it is saved. */
export function Margin({ cost, price }) {
  if (!(cost > 0) || !(price > 0)) return null;
  const pct = Math.round((price / cost - 1) * 100);
  return <span className={pct < 0 ? "font-semibold text-danger" : undefined}>Modal {rp(cost)}, {pct < 0 ? `rugi ${-pct}%` : `untung ${pct}%`}.</span>;
}

function PriceForm({ initial, combos, onClose, onSaved }) {
  const [price, setPrice] = useState(initial);
  const { busy, error, run } = useAction();
  const old = !!initial.updatedAt;
  const set = (values) => setPrice({ ...price, ...values });
  const post = (path, body) => run(async () => { await api(path, body); onSaved(); });
  const num = (key, label, hint, min = 0) => <Field label={label} hint={hint}><input className={field} type="number" min={min} required value={price[key]} onChange={(e) => set({ [key]: e.target.value === "" ? "" : Number(e.target.value) })} /></Field>;
  return (
    <Dialog onClose={onClose} title={old ? initial.label || initial.model : "Tambah model manual"}>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); post("sales/prices", price); }}>
        {initial.auto && <div className="sm:col-span-2"><Notice tone="info">Harga model ini otomatis. Kalau kamu simpan perubahan di sini, harganya tetap dan tidak lagi mengikuti penyedia.</Notice></div>}
        {initial.upstream && !initial.auto && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-surface-2 p-3 text-sm sm:col-span-2"><span>Harga ini kamu tentukan sendiri.</span><Button variant="outline" className="h-10" disabled={busy} onClick={() => post("sales/prices/auto", { model: price.model })}>Kembali ke harga otomatis</Button></div>}
        {!old && <div className="sm:col-span-2"><Field label="Nama model di router" hint="Nama combo, atau penyedia/model."><input className={field} required list="combo-names" value={price.model} onChange={(e) => set({ model: e.target.value })} /></Field><datalist id="combo-names">{combos.map((c) => <option key={c} value={c} />)}</datalist></div>}
        <Field label="Nama yang dilihat pelanggan"><input className={field} maxLength={80} placeholder={price.model} value={price.label} onChange={(e) => set({ label: e.target.value })} /></Field>
        <Field label="Jenis"><select className={field} disabled={!!initial.upstream} value={price.kind} onChange={(e) => set({ kind: e.target.value, unitPer: "" })}>{Object.entries(KIND).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select></Field>
        {price.kind === "text" ? <>
          {num("inputIdr", "Harga input per 1 juta token (Rp)", <Margin cost={price.costInputIdr} price={price.inputIdr} />)}
          {num("outputIdr", "Harga output per 1 juta token (Rp)", <Margin cost={price.costOutputIdr} price={price.outputIdr} />)}
        </> : <>
          <Field label="Satuan harga"><select className={field} disabled={!!initial.upstream} value={price.unitPer} onChange={(e) => set({ unitPer: e.target.value })}><option value="">Per hasil</option>{UNITS[price.kind] && <option value={UNITS[price.kind][0]}>{UNITS[price.kind][1]}</option>}</select></Field>
          {num("unitIdr", `Harga per ${unitName(price.kind, price.unitPer)} (Rp)`, <Margin cost={price.costInputIdr} price={price.unitIdr} />)}
        </>}
        <More label="Pengaturan lain" className="sm:col-span-2">
          <div className="grid gap-4 sm:grid-cols-2">
            {(price.kind === "video" || price.unitPer === "second") && num("maxSeconds", "Durasi terpanjang (detik)", "Permintaan yang lebih panjang ditolak.")}
            {num("sortOrder", "Urutan tampil", "Angka kecil tampil lebih dulu.", null)}
            {price.kind === "text" && <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-5 shrink-0 accent-primary" checked={price.isFree} onChange={(e) => set({ isFree: e.target.checked })} />Gratis, dengan batas harian</label>}
            <p className="text-xs text-text-muted sm:col-span-2">Isi harga 0 kalau model hanya boleh dipakai lewat paket yang mencantumkan namanya. Model tanpa harga memotong paket 1 banding 1, jadi pastikan modalnya murah.</p>
          </div>
        </More>
        <div className="flex flex-col gap-3 sm:col-span-2">
          <Notice>{error}</Notice>
          <div className="flex flex-wrap gap-2"><Button type="submit" size="lg" loading={busy}>Simpan</Button><Button size="lg" variant="ghost" onClick={onClose}>Batal</Button>
            {old && !initial.upstream && <Button size="lg" variant="ghost" className="ml-auto text-danger" disabled={busy} onClick={() => { if (confirm(`Hapus ${price.model} dari daftar?`)) post("sales/prices/delete", { model: price.model }); }}>Hapus model</Button>}</div>
        </div>
      </form>
    </Dialog>
  );
}
