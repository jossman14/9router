"use client";

import { useState } from "react";
import Button from "@/shared/components/Button";
import { amount as amountOf, api, Copy, field, Field, KIND, Loading, LoadError, noun, Notice, panel, rp, rpMicro, tok, unitName, useAction, useApi, when } from "@/app/(store)/ui";
import { Thread } from "@/app/(store)/akun/[[...tab]]/more";

const TABS = [["orders", "Pesanan"], ["catalog", "Paket dan harga"], ["customers", "Pelanggan"], ["codes", "Kode"], ["tickets", "Tiket"], ["config", "Pengaturan toko"]];
const VIEWS = { orders: Orders, catalog: Catalog, customers: Customers, codes: Codes, tickets: Tickets, config: Config };

export default function SalesPage() {
  const [tab, setTab] = useState("orders");
  const { data, reload } = useApi("sales/overview");
  const View = VIEWS[tab];
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Penjualan</h1>
          {data && <p className="mt-1 text-sm text-text-muted">{data.toCheck} pembayaran perlu diperiksa, {data.openTickets} tiket menunggu balasan. Pembayaran masuk bulan ini {rp(data.revenueIdr)} dari {data.customers} pelanggan terdaftar. Saldo pelanggan yang belum terpakai {rp(data.balanceIdr)}.</p>}
        </div>
        <a href="/beli" target="_blank" rel="noreferrer" className="flex h-11 items-center rounded-lg border border-border px-4 text-sm font-semibold hover:bg-surface-2">Buka halaman toko</a>
      </div>
      <div role="group" aria-label="Bagian penjualan" className="flex gap-1 overflow-x-auto border-b border-border pb-2">
        {TABS.map(([id, label]) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)} className="h-11 shrink-0 rounded-lg px-4 text-sm text-text-muted hover:bg-surface-2 aria-pressed:bg-surface-3 aria-pressed:font-semibold aria-pressed:text-text-main">{label}</button>)}
      </div>
      <View onChange={reload} />
    </div>
  );
}

/** Shows the loader or the error until `api.data` exists. */
function Ready({ source, what, children }) {
  if (source.data) return children(source.data);
  return source.error ? <LoadError error={source.error} reload={source.reload} /> : <Loading what={what} />;
}

const ORDER_STATUS = { pending: "Belum dibayar", paid: "Lunas", cancelled: "Dibatalkan", expired: "Kedaluwarsa" };

function Orders({ onChange }) {
  const [status, setStatus] = useState("pending");
  const source = useApi(`sales/orders?status=${status}`);
  const { busy, error, run } = useAction();
  const act = (o, action) => run(async () => { await api(`sales/orders/${o.id}/${action}`, {}); source.reload(); onChange(); });
  return (
    <div className="flex flex-col gap-4">
      <div className="w-56"><Field label="Status"><select className={field} value={status} onChange={(e) => setStatus(e.target.value)}>{Object.entries(ORDER_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field></div>
      <Notice>{error}</Notice>
      <Ready source={source} what="pesanan">{({ orders }) => !orders.length ? <p className="text-text-muted">Tidak ada pesanan dengan status ini.</p> : (
        <ul className="flex flex-col gap-3">
          {[...orders].sort((a, b) => !!b.claimedAt - !!a.claimedAt).map((o) => (
            <li key={o.id} className={`${panel} flex flex-wrap items-center gap-4 p-4`}>
              <div className="mr-auto min-w-0">
                <p className="text-xl font-bold tabular-nums">{rp(o.payAmount || o.amountIdr)}</p>
                <p className="break-words text-sm">{o.packageName}{o.qty > 1 && ` × ${o.qty}`}, {o.email || "akun dihapus"}</p>
                <p className="text-sm text-text-muted">{when(o.createdAt)}{o.method === "balance" && ", dibayar dari saldo"}{o.gatewayId && ", QRIS otomatis"}{o.claimedAt && `, bilang sudah bayar ${when(o.claimedAt)}`}</p>
                {o.note && <p className="mt-1 text-sm">Catatan: {o.note}</p>}
              </div>
              {["pending", "expired"].includes(o.status) && <Button size="lg" disabled={busy} onClick={() => { if (confirm(`Uang ${rp(o.payAmount || o.amountIdr)} dari ${o.email} sudah masuk?`)) act(o, "confirm"); }}>Uang sudah masuk</Button>}
              {o.status === "pending" && <Button size="lg" variant="ghost" disabled={busy} onClick={() => { if (confirm("Batalkan pesanan ini?")) act(o, "cancel"); }}>Batalkan</Button>}
            </li>
          ))}
        </ul>
      )}</Ready>
    </div>
  );
}

const NEW_PACKAGE = { name: "", description: "", priceIdr: 10000, tokenQuota: 10_000_000, kind: "text", weeklyQuota: 0, durationDays: 30, allowedModels: [], sortOrder: 0, isActive: true };
const NEW_PRICE = { model: "", label: "", kind: "text", unitIdr: 0, unitPer: "", maxSeconds: 5, inputIdr: 0, outputIdr: 0, isFree: false, isActive: true, sortOrder: 0 };

// The units a kind can be priced in besides "per result"; the server accepts no other pairing.
const UNITS = { video: ["second", "Per detik"], music: ["second", "Per detik"], audio: ["1k", "Per 1.000 karakter"] };
const PACKAGE_KINDS = ["text", "image", "video"];

const PROVIDER_STATUS = {
  ok: ["Siap", "text-success"], empty: ["Saldo habis, modelnya tidak dijual", "text-danger"],
  failed: ["Tidak bisa dihubungi, memakai harga terakhir", "text-danger"], missing: ["Belum tersambung di halaman Providers", "text-danger"],
};

/** Models bought from other providers and sold on: which ones, and the markup. */
function Resell({ config, reseller, stock, onSaved }) {
  const [form, setForm] = useState({ sellOwn: config.sellOwn, sellMoyra: config.sellMoyra, sellKenari: config.sellKenari, sellKie: !!config.sellKie, markupPct: config.markupPct });
  const { busy, error, run } = useAction();
  const row = (key, label, note) => (
    <label className="flex items-start gap-3 py-3"><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-primary" checked={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.checked })} />
      <span className="text-sm"><b>{label}</b><span className="block text-text-muted">{note}</span></span></label>
  );
  const status = (name) => {
    const p = reseller.providers[name];
    if (!p) return "Tidak dijual.";
    const [text, tone] = PROVIDER_STATUS[p.status];
    return <><span className={tone}>{text}</span>{p.status === "ok" && `, ${p.models} model dijual lewat sini.`}{p.status === "empty" && ". Isi ulang di sana, lalu tekan Simpan."}{name === "kie" && p.status === "missing" && ". Tambahkan kunci API di halaman Providers, bagian Kie.ai, lalu tekan Simpan."}{typeof p.creditUsd === "number" && ` Sisa saldo US$${p.creditUsd.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`}</>;
  };
  return (
    <section>
      <h2 className="text-lg font-semibold">Sumber model</h2>
      <p className="max-w-prose text-sm text-text-muted">Harga jual dihitung dari tarif termahal di penyedia ditambah margin, lalu diperbarui setiap jam. Kalau satu model ada di dua tempat, yang lebih murah dipakai.</p>
      <form className={`${panel} mt-4 grid gap-x-8 gap-y-4 p-5 sm:grid-cols-[1fr_16rem]`} onSubmit={(e) => { e.preventDefault(); run(async () => { await api("sales/resell", form); onSaved(); }); }}>
        <div className="divide-y divide-border-subtle">
          {row("sellOwn", "ollama_cloud", stock.tokens === null ? "Persediaan belum bisa dihitung." : `Sekitar ${tok(stock.tokens)} token tersedia${stock.usdPerM ? `, biaya rata-rata US$${stock.usdPerM.toFixed(2)} per 1 juta token` : ""}. Bisa dibayar dengan paket.`)}
          {row("sellMoyra", "Moyra", status("moyra"))}
          {row("sellKenari", "Kenari", status("kenari"))}
          {row("sellKie", "Kie.ai", status("kie"))}
        </div>
        <div className="flex flex-col gap-4">
          <Field label="Margin (%)" hint={reseller.rate ? `Kurs Moyra: ${rp(reseller.rate)} per US$1.` : undefined}><input className={field} type="number" min={0} max={300} required value={form.markupPct} onChange={(e) => setForm({ ...form, markupPct: e.target.value === "" ? "" : Number(e.target.value) })} /></Field>
          <Button type="submit" size="lg" loading={busy}>Simpan dan perbarui harga</Button>
          {reseller.at > 0 && <p className="text-xs text-text-muted">Terakhir diperbarui {when(new Date(reseller.at).toISOString())}.</p>}
        </div>
        {error && <div className="sm:col-span-2"><Notice>{error}</Notice></div>}
      </form>
    </section>
  );
}

function Catalog() {
  const [q, setQ] = useState("");
  const source = useApi("sales/catalog");
  const { busy, error, run } = useAction();
  const [price, setPrice] = useState(null);
  const [pkg, setPkg] = useState(null);
  const save = (path, body, done) => run(async () => { await api(path, body); done(); source.reload(); });
  const num = (obj, set, key, label, hint) => <Field label={label} hint={hint}><input className={field} type="number" min={key === "sortOrder" ? undefined : 0} required value={obj[key]} onChange={(e) => set({ ...obj, [key]: e.target.value === "" ? "" : Number(e.target.value) })} /></Field>;
  const check = (obj, set, key, label) => <label className="flex h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-5 accent-primary" checked={obj[key]} onChange={(e) => set({ ...obj, [key]: e.target.checked })} />{label}</label>;

  const kind = (obj, set, kinds = Object.keys(KIND)) => <Field label="Jenis"><select className={field} value={obj.kind} onChange={(e) => set({ ...obj, kind: e.target.value, ...(obj.allowedModels ? { allowedModels: [] } : { unitPer: "" }) })}>{kinds.map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</select></Field>;

  return (
    <Ready source={source} what="katalog">{({ packages, prices, combos, stock, reseller, config }) => (
      <div className="flex flex-col gap-12">
        <Notice>{error}</Notice>
        {!prices.some((p) => p.isActive) && <Notice tone="info">Pembelian masih tertutup karena belum ada model yang dijual. Pilih sumber di bawah atau tambahkan model sendiri.</Notice>}
        <Resell config={config} reseller={reseller} stock={stock} onSaved={source.reload} />
        <section>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-lg font-semibold">Model yang dijual</h2><p className="text-sm text-text-muted">Hanya model di daftar ini yang bisa dipakai pelanggan. Model teks dihargai per 1 juta token, gambar, video, suara, dan musik per hasil, per detik, atau per 1.000 karakter. Model otomatis yang kamu ubah akan terkunci: harganya tidak diperbarui lagi.</p></div>
            <Button size="lg" onClick={() => setPrice(NEW_PRICE)}>Tambah model</Button>
          </div>
          {price && (
            <form className={`${panel} mt-4 grid gap-4 p-5 sm:grid-cols-2`} onSubmit={(e) => { e.preventDefault(); save("sales/prices", price, () => setPrice(null)); }}>
              <Field label="Nama model" hint="Nama combo atau penyedia/model, persis seperti di router."><input className={field} required list="combo-names" readOnly={!!price.updatedAt} value={price.model} onChange={(e) => setPrice({ ...price, model: e.target.value })} /></Field>
              <datalist id="combo-names">{combos.map((c) => <option key={c} value={c} />)}</datalist>
              <Field label="Nama tampilan (opsional)"><input className={field} maxLength={80} value={price.label} onChange={(e) => setPrice({ ...price, label: e.target.value })} /></Field>
              {kind(price, setPrice)}
              {price.kind === "text" ? <>
                {num(price, setPrice, "inputIdr", "Harga input (Rp)", "Isi 0 di keduanya kalau model hanya untuk paket.")}
                {num(price, setPrice, "outputIdr", "Harga output (Rp)")}
              </> : <>
                <Field label="Satuan harga"><select className={field} value={price.unitPer} onChange={(e) => setPrice({ ...price, unitPer: e.target.value })}><option value="">Per hasil</option>{UNITS[price.kind] && <option value={UNITS[price.kind][0]}>{UNITS[price.kind][1]}</option>}</select></Field>
                {num(price, setPrice, "unitIdr", `Harga per ${unitName(price.kind, price.unitPer)} (Rp)`, "Isi 0 kalau model hanya untuk paket.")}
              </>}
              {(price.kind === "video" || price.unitPer === "second") && num(price, setPrice, "maxSeconds", "Durasi terpanjang (detik)", "Permintaan yang lebih panjang ditolak.")}
              {num(price, setPrice, "sortOrder", "Urutan")}
              <div className="flex flex-wrap items-end gap-6">{price.kind === "text" && check(price, setPrice, "isFree", "Gratis dengan batas harian")}{check(price, setPrice, "isActive", "Dijual")}</div>
              <div className="flex gap-2 sm:col-span-2"><Button type="submit" size="lg" loading={busy}>Simpan model</Button><Button size="lg" variant="ghost" onClick={() => setPrice(null)}>Batal</Button></div>
            </form>
          )}
          {!prices.length ? <p className="mt-4 text-text-muted">Belum ada model. Tambahkan minimal satu supaya token bisa dipakai.</p> : (<>
            {prices.length > 10 && <input aria-label="Cari model" type="search" placeholder={`Cari di ${prices.length} model`} className={`${field} mt-4 max-w-sm`} value={q} onChange={(e) => setQ(e.target.value)} />}
            <ul className={`${panel} mt-4 max-h-[36rem] divide-y divide-border-subtle overflow-y-auto`}>
              {prices.filter((p) => `${p.model} ${p.label || ""} ${p.upstream || ""}`.toLowerCase().includes(q.toLowerCase())).map((p) => (
                <li key={p.model} className="flex flex-wrap items-center gap-3 p-4 text-sm">
                  <span className="mr-auto min-w-0 break-all"><span className="font-mono">{p.model}</span>{!p.isActive && <span className="text-text-muted"> (tidak dijual)</span>}<span className="block tabular-nums text-text-muted">{p.isFree ? "Gratis" : p.kind !== "text" ? `${KIND[p.kind]}, ${p.unitIdr ? `${rp(p.unitIdr)} per ${unitName(p.kind, p.unitPer)}` : "hanya lewat paket"}${(p.kind === "video" || p.unitPer === "second") && p.maxSeconds > 0 ? `, maks. ${p.maxSeconds} detik` : ""}` : p.inputIdr + p.outputIdr === 0 ? "Hanya lewat paket" : `${rp(p.inputIdr)} input, ${rp(p.outputIdr)} output${p.minIdr ? `, minimal ${rp(p.minIdr)}` : ""}`}</span>{p.upstream && <span className="block tabular-nums text-text-muted">{p.auto ? "Otomatis" : "Harga dikunci"} dari {p.upstream}{p.costInputIdr > 0 && `, modal ${rp(p.costInputIdr)}${p.costOutputIdr > 0 ? ` dan ${rp(p.costOutputIdr)}` : ""}`}</span>}</span>
                  <Button variant="outline" className="h-10" onClick={() => setPrice({ ...p, label: p.label || "", unitPer: p.unitPer || "", maxSeconds: p.maxSeconds ?? 5 })}>Ubah</Button>
                  <Button variant="ghost" className="h-10 text-danger" disabled={busy} onClick={() => { if (confirm(p.auto ? `Hapus ${p.model}? Selama sumbernya menyala, model ini muncul lagi. Untuk menyembunyikannya, tekan Ubah lalu matikan Dijual.` : `Hapus ${p.model} dari katalog?`)) save("sales/prices/delete", { model: p.model }, () => {}); }}>Hapus</Button>
                </li>
              ))}
            </ul></>
          )}
        </section>
        <section>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-lg font-semibold">Paket</h2><p className="text-sm text-text-muted">Paket seharga Rp0 tidak tampil di toko, tapi bisa dipakai untuk hadiah pendaftaran dan kode.</p></div>
            <Button size="lg" onClick={() => setPkg(NEW_PACKAGE)}>Tambah paket</Button>
          </div>
          {pkg && (
            <form className={`${panel} mt-4 grid gap-4 p-5 sm:grid-cols-2`} onSubmit={(e) => { e.preventDefault(); save("sales/packages", pkg, () => setPkg(null)); }}>
              <Field label="Nama paket"><input className={field} required maxLength={60} value={pkg.name} onChange={(e) => setPkg({ ...pkg, name: e.target.value })} /></Field>
              <Field label="Keterangan"><input className={field} maxLength={300} value={pkg.description || ""} onChange={(e) => setPkg({ ...pkg, description: e.target.value })} /></Field>
              {num(pkg, setPkg, "priceIdr", "Harga (Rp)")}
              {kind(pkg, setPkg, PACKAGE_KINDS)}
              {num(pkg, setPkg, "tokenQuota", pkg.kind === "text" ? "Jumlah token" : `Jumlah ${noun(pkg.kind)}`, amountOf(pkg.kind, pkg.tokenQuota))}
              {num(pkg, setPkg, "weeklyQuota", "Batas per minggu", pkg.weeklyQuota ? `${amountOf(pkg.kind, pkg.weeklyQuota)} tiap 7 hari sejak aktif` : "0 berarti tanpa batas mingguan.")}
              {num(pkg, setPkg, "durationDays", "Masa aktif (hari)")}
              {num(pkg, setPkg, "sortOrder", "Urutan")}
              <fieldset className="sm:col-span-2"><legend className="text-sm font-medium">Berlaku untuk model</legend>
                <p className="text-sm text-text-muted">Kosong berarti semua modelmu sendiri. Model Moyra, Kenari, dan Kie.ai baru ikut kalau dicentang; pastikan modalnya di bawah harga token paket ini{pkg.kind === "text" && pkg.tokenQuota > 0 && ` (${rp((pkg.priceIdr / pkg.tokenQuota) * 1e6)} per 1 juta)`}.</p>
                <div className="mt-1 flex max-h-60 flex-wrap gap-x-5 overflow-y-auto">{prices.filter((p) => p.kind === pkg.kind).map((p) => <label key={p.model} className="flex h-10 items-center gap-2 text-sm"><input type="checkbox" className="size-5 shrink-0 accent-primary" checked={pkg.allowedModels.includes(p.model)} onChange={(e) => setPkg({ ...pkg, allowedModels: e.target.checked ? [...pkg.allowedModels, p.model] : pkg.allowedModels.filter((m) => m !== p.model) })} />{p.model}</label>)}</div>
              </fieldset>
              {check(pkg, setPkg, "isActive", "Dijual")}
              <div className="flex gap-2 sm:col-span-2"><Button type="submit" size="lg" loading={busy}>Simpan paket</Button><Button size="lg" variant="ghost" onClick={() => setPkg(null)}>Batal</Button></div>
            </form>
          )}
          <ul className={`${panel} mt-4 divide-y divide-border-subtle`}>
            {packages.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 p-4 text-sm">
                <span className="mr-auto"><span className="font-semibold">{p.name}</span>{!p.isActive && <span className="text-text-muted"> (tidak dijual)</span>}<span className="block tabular-nums text-text-muted">{rp(p.priceIdr)}, {amountOf(p.kind, p.tokenQuota)}{p.weeklyQuota > 0 && ` (${tok(p.weeklyQuota)} per minggu)`}, {p.durationDays} hari</span></span>
                <Button variant="outline" className="h-10" onClick={() => setPkg(p)}>Ubah</Button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    )}</Ready>
  );
}

function Customers({ onChange }) {
  const [q, setQ] = useState("");
  const source = useApi(`sales/customers?q=${encodeURIComponent(q)}`);
  const { busy, error, run } = useAction();
  const [edit, setEdit] = useState(null); // { id, kind: "balance" | "password", value, note }
  const [msg, setMsg] = useState("");
  const act = (path, body, done) => run(async () => { await api(path, body); setMsg(done); setEdit(null); source.reload(); onChange(); });
  return (
    <div className="flex flex-col gap-4">
      <div className="max-w-sm"><Field label="Cari email atau nama"><input className={field} type="search" value={q} onChange={(e) => setQ(e.target.value)} /></Field></div>
      <Notice tone="success">{msg}</Notice><Notice>{error}</Notice>
      <Ready source={source} what="pelanggan">{({ customers }) => !customers.length ? <p className="text-text-muted">{q ? "Tidak ada yang cocok." : "Belum ada pelanggan yang mendaftar."}</p> : (
        <ul className="flex flex-col gap-3">
          {customers.map((c) => (
            <li key={c.id} className={`${panel} p-4`}>
              <div className="flex flex-wrap items-center gap-3">
                <span className="mr-auto min-w-0 text-sm"><span className="break-all font-semibold">{c.email}</span>{!c.isActive && <span className="text-danger"> (dinonaktifkan)</span>}{!c.emailVerifiedAt && <span className="text-text-muted"> (email belum diverifikasi)</span>}<span className="block tabular-nums text-text-muted">Saldo {rpMicro(c.balanceMicro)}, token paket {tok(c.tokensLeft)}, daftar {when(c.createdAt)}</span></span>
                <Button variant="outline" className="h-10" onClick={() => setEdit({ id: c.id, kind: "balance", value: "", note: "" })}>Ubah saldo</Button>
                {!c.emailVerifiedAt && <Button variant="outline" className="h-10" disabled={busy} onClick={() => act(`sales/customers/${c.id}/verify`, {}, "Email ditandai terverifikasi.")}>Tandai terverifikasi</Button>}
                <Button variant="outline" className="h-10" onClick={() => setEdit({ id: c.id, kind: "password", value: "" })}>Reset kata sandi</Button>
                <Button variant="ghost" className="h-10" disabled={busy} onClick={() => { if (!c.isActive || confirm(`Nonaktifkan ${c.email}? Semua kuncinya langsung berhenti.`)) act(`sales/customers/${c.id}/active`, { isActive: !c.isActive }, c.isActive ? "Pelanggan dinonaktifkan." : "Pelanggan diaktifkan."); }}>{c.isActive ? "Nonaktifkan" : "Aktifkan"}</Button>
              </div>
              {edit?.id === c.id && (
                <form className="mt-4 flex flex-wrap items-end gap-3 border-t border-border pt-4" onSubmit={(e) => { e.preventDefault(); if (edit.kind === "balance") act(`sales/customers/${c.id}/balance`, { amountIdr: Number(edit.value), note: edit.note }, "Saldo diubah."); else act(`sales/customers/${c.id}/password`, { password: edit.value }, "Kata sandi diganti. Kirimkan ke pelanggan dan minta segera diganti."); }}>
                  {edit.kind === "balance" ? <>
                    <Field label="Tambah saldo (Rp)" hint="Pakai minus untuk mengurangi."><input className={field} type="number" required value={edit.value} onChange={(e) => setEdit({ ...edit, value: e.target.value })} /></Field>
                    <Field label="Alasan" hint="Terlihat oleh pelanggan."><input className={field} maxLength={200} value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></Field>
                  </> : <Field label="Kata sandi sementara" hint="Minimal 8 karakter."><input className={field} required minLength={8} maxLength={72} autoComplete="off" value={edit.value} onChange={(e) => setEdit({ ...edit, value: e.target.value })} /></Field>}
                  <Button type="submit" size="lg" loading={busy}>Simpan</Button><Button size="lg" variant="ghost" onClick={() => setEdit(null)}>Batal</Button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}</Ready>
    </div>
  );
}

function Codes() {
  const source = useApi("sales/codes");
  const catalog = useApi("sales/catalog");
  const { busy, error, run } = useAction();
  const [form, setForm] = useState({ amountIdr: 10000, packageId: "", maxUses: 1, days: 30 });
  const num = (key, label, hint) => <Field label={label} hint={hint}><input className={field} type="number" min={0} required value={form[key]} onChange={(e) => setForm({ ...form, [key]: Number(e.target.value) })} /></Field>;
  return (
    <div className="flex flex-col gap-6">
      <form className={`${panel} grid gap-4 p-5 sm:grid-cols-2`} onSubmit={(e) => { e.preventDefault(); run(async () => { await api("sales/codes", form); source.reload(); }); }}>
        {num("amountIdr", "Saldo yang didapat (Rp)")}
        <Field label="Paket yang didapat (opsional)"><select className={field} value={form.packageId} onChange={(e) => setForm({ ...form, packageId: e.target.value })}><option value="">Tidak ada</option>{catalog.data?.packages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        {num("maxUses", "Bisa dipakai berapa kali", "Setiap pelanggan hanya bisa memakai sekali.")}
        {num("days", "Berlaku (hari)", "0 berarti tanpa batas waktu.")}
        <div className="flex flex-col items-start gap-3 sm:col-span-2"><Notice>{error}</Notice><Button type="submit" size="lg" loading={busy}>Buat kode</Button></div>
      </form>
      <Ready source={source} what="kode">{({ codes }) => !codes.length ? <p className="text-text-muted">Belum ada kode.</p> : (
        <ul className={`${panel} divide-y divide-border-subtle`}>
          {codes.map((c) => (
            <li key={c.code} className="flex flex-wrap items-center gap-3 p-4 text-sm">
              <span className="mr-auto min-w-0"><code className="break-all font-semibold">{c.code}</code><span className="block text-text-muted">{[c.amountIdr > 0 && rp(c.amountIdr), c.packageName].filter(Boolean).join(" + ")}, terpakai {c.usedCount} dari {c.maxUses}{c.expiresAt && `, sampai ${when(c.expiresAt)}`}</span></span>
              <Copy text={c.code} />
              {c.usedCount < c.maxUses && <Button variant="ghost" className="h-10" disabled={busy} onClick={() => run(async () => { await api("sales/codes/revoke", { code: c.code }); source.reload(); })}>Hentikan</Button>}
            </li>
          ))}
        </ul>
      )}</Ready>
    </div>
  );
}

const TICKET = { open: "Perlu dibalas", answered: "Sudah dibalas", closed: "Ditutup" };

function Tickets({ onChange }) {
  const source = useApi("sales/tickets");
  const { busy, error, run } = useAction();
  const [ticket, setTicket] = useState(null);
  const back = () => { setTicket(null); source.reload(); onChange(); };
  if (ticket) {
    return (
      <div className={`${panel} max-w-3xl p-5`}>
        <div className="mb-4 flex flex-wrap items-center gap-2"><Button variant="ghost" className="h-10" onClick={back}>Kembali ke daftar</Button>{ticket.status !== "closed" && <Button variant="outline" className="h-10" disabled={busy} onClick={() => run(async () => { await api(`sales/tickets/${ticket.id}/close`, {}); back(); })}>Tutup tiket</Button>}</div>
        <h2 className="mb-4 text-lg font-semibold">{ticket.subject}</h2>
        <Thread ticket={ticket} onReply={async (body) => { setTicket(await api(`sales/tickets/${ticket.id}`, { body })); onChange(); }} />
      </div>
    );
  }
  return (
    <>
      <Notice>{error}</Notice>
      <Ready source={source} what="tiket">{({ tickets }) => !tickets.length ? <p className="text-text-muted">Belum ada tiket dari pelanggan.</p> : (
        <ul className={`${panel} divide-y divide-border-subtle`}>
          {tickets.map((t) => <li key={t.id}><button type="button" className="flex min-h-12 w-full flex-wrap justify-between gap-2 px-4 py-3 text-left text-sm hover:bg-surface-2" onClick={() => run(async () => setTicket(await api(`sales/tickets/${t.id}`)))}><span><span className="font-medium">{t.subject}</span><span className="block text-text-muted">{t.email}</span></span><span className="text-text-muted">{TICKET[t.status]}, {when(t.updatedAt)}</span></button></li>)}
        </ul>
      )}</Ready>
    </>
  );
}

function Config() {
  const source = useApi("sales/config");
  const catalog = useApi("sales/catalog");
  return <Ready source={source} what="pengaturan">{(data) => <ConfigForm initial={data} packages={catalog.data?.packages || []} />}</Ready>;
}

function ConfigForm({ initial, packages }) {
  const [form, setForm] = useState(initial);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  const set = (key, value) => { setSaved(false); setForm({ ...form, [key]: value }); };
  const text = (key, label, hint, rows) => <Field label={label} hint={hint}>{rows ? <textarea className={`${field} h-auto py-2.5`} rows={rows} value={form[key]} onChange={(e) => set(key, e.target.value)} /> : <input className={field} value={form[key]} onChange={(e) => set(key, e.target.value)} />}</Field>;
  const num = (key, label, hint) => <Field label={label} hint={hint}><input className={field} type="number" required value={form[key]} onChange={(e) => set(key, Number(e.target.value))} /></Field>;
  const readQris = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => set("qrisImage", reader.result);
    reader.readAsDataURL(file);
  };
  return (
    <form className="flex max-w-2xl flex-col gap-8" onSubmit={(e) => { e.preventDefault(); run(async () => { setForm(await api("sales/config", form)); setSaved(true); }); }}>
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">Pembayaran</h2>
        <p className="text-sm text-text-muted">{initial.autoPay ? "QRIS otomatis lewat bayar.nusawangsa.com aktif. Pesanan lunas sendiri, jadi dua isian di bawah tidak dipakai." : "QRIS otomatis belum aktif. Isi salah satu di bawah; selama keduanya kosong, pelanggan tidak bisa membuat pesanan."}</p>
        <Field label="Gambar QRIS" hint="PNG, JPG, atau WebP, maksimal 500 KB."><input type="file" accept="image/png,image/jpeg,image/webp" className="text-sm" onChange={(e) => readQris(e.target.files[0])} /></Field>
        {form.qrisImage && <div className="flex items-end gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- local data URL preview */}
          <img src={form.qrisImage} alt="QRIS yang dipakai sekarang" width={160} height={160} className="size-40 rounded-lg bg-white object-contain p-2" /><Button variant="outline" className="h-10" onClick={() => set("qrisImage", "")}>Hapus gambar</Button></div>}
        {text("payInstructions", "Rekening atau petunjuk bayar", "Nama bank, nomor rekening, dan nama pemilik.", 3)}
        {num("minTopupIdr", "Isi saldo minimal (Rp)")}
      </section>
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">Toko</h2>
        <label className="flex h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-5 accent-primary" checked={form.open} onChange={(e) => set("open", e.target.checked)} />Terima pendaftaran dan pesanan</label>
        {text("storeName", "Nama toko")}
        {text("contact", "Kontak pelanggan", "Nomor WhatsApp, Telegram, atau email.")}
        {text("announcement", "Pengumuman", "Tampil di toko dan akun pelanggan. Kosongkan kalau tidak perlu.", 2)}
      </section>
      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">Batas dan bonus</h2>
        {num("freeDailyRequests", "Permintaan gratis per hari", "Untuk model yang ditandai gratis, per pelanggan.")}
        {num("maxKeys", "Kunci API per pelanggan")}
        <Field label="Paket hadiah pendaftaran" hint={initial.mail ? "Diberikan setelah email diverifikasi. Satu orang tetap bisa punya banyak email, jadi pilih paket kecil." : "Pengiriman email belum aktif, jadi satu orang bisa mendaftar berkali-kali. Pilih paket kecil."}><select className={field} value={form.signupPackageId} onChange={(e) => set("signupPackageId", e.target.value)}><option value="">Tidak ada</option>{packages.map((p) => <option key={p.id} value={p.id}>{p.name}, {tok(p.tokenQuota)} token</option>)}</select></Field>
        {num("referralPct", "Bonus undangan (%)", "Dari pembayaran pertama teman yang diundang. 0 berarti mati.")}
        {num("loyaltyMinIdr", "Total pembayaran untuk jadi pelanggan setia (Rp)")}
        {num("loyaltyPct", "Potongan paket pelanggan setia (%)", "0 berarti mati.")}
      </section>
      <Notice>{error}</Notice>{saved && <Notice tone="success">Pengaturan disimpan.</Notice>}
      <Button type="submit" size="lg" loading={busy} className="self-start">Simpan pengaturan</Button>
    </form>
  );
}
