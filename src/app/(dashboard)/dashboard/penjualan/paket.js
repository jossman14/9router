"use client";

import { useState } from "react";
import Button from "@/shared/components/Button";
import Toggle from "@/shared/components/Toggle";
import { amount, api, field, Field, KIND, noun, Notice, rp, tok, unitPrice, useAction, useApi } from "@/app/(store)/ui";
import { packageCostIdr } from "@/lib/store/catalog";
import { Margin } from "./model";
import { Dialog, More, Ready, Section } from "./bagian";

const NEW_PACKAGE = { name: "", description: "", priceIdr: 50_000, tokenQuota: 25_000_000, kind: "text", weeklyQuota: 0, durationDays: 30, allowedModels: [], sortOrder: 0, isActive: true };
const KINDS = ["text", "image", "video"];

export default function Packages() {
  const source = useApi("sales/catalog");
  const { busy, error, run } = useAction();
  const [edit, setEdit] = useState(null);
  return (
    <Ready source={source} what="paket">{({ packages, prices, stock, reseller }) => {
      // The same rule as the shop: a package that pays for the seller's own models needs that much in stock.
      const short = (p) => p.kind === "text" && p.tokenQuota > (stock.tokens ?? 0)
        && prices.some((m) => m.isActive && m.upstream?.startsWith(`${stock.prefix}/`) && (p.allowedModels.length ? p.allowedModels.includes(m.model) : !m.balanceOnly));
      const state = (p) => !p.isActive ? "Tidak dijual" : p.priceIdr === 0 ? "Hanya untuk hadiah dan kode" : short(p) ? `Belum bisa dibeli: ${stock.tokens === null ? "sisa stok belum terbaca" : "stok kurang"}` : "Dijual";
      return (
        <Section title="Paket" action={<Button size="lg" onClick={() => setEdit(NEW_PACKAGE)}>Tambah paket</Button>}
          note={`Tiap model memotong paket sesuai modalnya, jadi modal satu paket tetap sama model apa pun yang dipakai.${stock.tokens === null ? "" : ` Stok tokenmu sekarang sekitar ${tok(stock.tokens)}; paket yang lebih besar dari itu otomatis ditahan sampai stoknya cukup.`}`}>
          {error && <div className="mt-4"><Notice>{error}</Notice></div>}
          {!packages.length ? <p className="mt-6 text-sm text-text-muted">Belum ada paket. Pelanggan tetap bisa membeli lewat isi saldo.</p> : (
            <ul className="mt-4 divide-y divide-border-subtle border-t border-border-subtle">
              {packages.map((p) => (
                <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-3.5 text-sm lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.2fr)_3.5rem_5rem]">
                  <div className="min-w-0"><p className="text-base font-semibold tabular-nums">{amount(p.kind, p.tokenQuota)}</p><p className="text-text-muted">{p.name}, {p.durationDays} hari{p.weeklyQuota > 0 && `, ${tok(p.weeklyQuota)} per minggu`}</p></div>
                  <div className="order-last tabular-nums lg:order-none"><p className="font-semibold">{p.priceIdr ? rp(p.priceIdr) : "Gratis"}</p>{p.priceIdr > 0 && <p className="text-xs text-text-muted">{p.kind === "text" && reseller.rate > 0 ? <Margin cost={packageCostIdr(p.tokenQuota, reseller.rate)} price={p.priceIdr} /> : unitPrice(p)}</p>}</div>
                  <p className={`order-last col-start-1 lg:order-none lg:col-start-auto ${p.isActive && p.priceIdr > 0 && short(p) ? "text-warning" : "text-text-muted"}`}>{state(p)}</p>
                  <Toggle checked={p.isActive} disabled={busy} title={`Jual paket ${p.name}`} className="justify-self-end lg:justify-self-start" onChange={() => run(async () => { await api("sales/packages", { ...p, isActive: !p.isActive }); source.reload(); })} />
                  <Button variant="outline" className="order-last col-start-2 row-start-2 h-10 lg:order-none lg:col-start-auto lg:row-start-auto" onClick={() => setEdit(p)}>Ubah<span className="sr-only"> paket {p.name}</span></Button>
                </li>
              ))}
            </ul>
          )}
          {edit && <PackageForm initial={edit} prices={prices} rate={reseller.rate} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); source.reload(); }} />}
        </Section>
      );
    }}</Ready>
  );
}

function PackageForm({ initial, prices, rate, onClose, onSaved }) {
  const [pkg, setPkg] = useState(initial);
  const { busy, error, run } = useAction();
  const set = (values) => setPkg({ ...pkg, ...values });
  const num = (key, label, hint, min = 0) => <Field label={label} hint={hint}><input className={field} type="number" min={min} required value={pkg[key]} onChange={(e) => set({ [key]: e.target.value === "" ? "" : Number(e.target.value) })} /></Field>;
  const pick = (model, on) => set({ allowedModels: on ? [...pkg.allowedModels, model] : pkg.allowedModels.filter((m) => m !== model) });
  return (
    <Dialog onClose={onClose} title={initial.id ? `Ubah paket ${initial.name}` : "Tambah paket"}>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run(async () => { await api("sales/packages", pkg); onSaved(); }); }}>
        <Field label="Nama paket"><input className={field} required maxLength={60} value={pkg.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Jenis"><select className={field} value={pkg.kind} onChange={(e) => set({ kind: e.target.value, allowedModels: [] })}>{KINDS.map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</select></Field>
        {num("tokenQuota", pkg.kind === "text" ? "Jumlah token" : `Jumlah ${noun(pkg.kind)}`, amount(pkg.kind, pkg.tokenQuota), 1)}
        {num("priceIdr", "Harga (Rp)", pkg.priceIdr > 0 && pkg.tokenQuota > 0 ? <>{unitPrice(pkg)}. {pkg.kind === "text" && rate > 0 && <Margin cost={packageCostIdr(pkg.tokenQuota, rate)} price={pkg.priceIdr} />}</> : "Rp0 tidak tampil di toko, hanya untuk hadiah dan kode.")}
        {num("durationDays", "Masa aktif (hari)", undefined, 1)}
        <More label={`Pengaturan lain${pkg.allowedModels.length ? ` (${pkg.allowedModels.length} model dipilih)` : ""}`} className="sm:col-span-2">
          <div className="grid gap-4 sm:grid-cols-2">
            {num("weeklyQuota", "Batas per minggu", pkg.weeklyQuota ? `${amount(pkg.kind, pkg.weeklyQuota)} tiap 7 hari sejak aktif` : "0 berarti tanpa batas mingguan.")}
            {num("sortOrder", "Urutan tampil", "Angka kecil tampil lebih dulu.", null)}
            <div className="sm:col-span-2"><Field label="Keterangan"><input className={field} maxLength={300} value={pkg.description || ""} onChange={(e) => set({ description: e.target.value })} /></Field></div>
            <fieldset className="sm:col-span-2"><legend className="text-sm font-medium">Batasi ke model tertentu</legend>
              <p className="text-xs text-text-muted">Kosong berarti semua model sendiri. Model Kie.ai, Moyra, dan Kenari baru ikut kalau dicentang.{pkg.kind === "text" ? " Potongannya sudah mengikuti modal tiap model." : " Pastikan modalnya lebih murah dari harga paket ini."}</p>
              <div className="mt-1 max-h-60 overflow-y-auto">{prices.filter((p) => p.kind === pkg.kind && (p.isActive || pkg.allowedModels.includes(p.model))).map((p) => <label key={p.model} className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" className="size-5 shrink-0 accent-primary" checked={pkg.allowedModels.includes(p.model)} onChange={(e) => pick(p.model, e.target.checked)} /><span className="min-w-0 break-words">{p.label || p.model}</span>{p.costInputIdr > 0 && <span className="ml-auto shrink-0 text-xs tabular-nums text-text-muted">modal {rp(p.costInputIdr)}</span>}</label>)}</div>
            </fieldset>
          </div>
        </More>
        <div className="flex flex-col gap-3 sm:col-span-2"><Notice>{error}</Notice><div className="flex gap-2"><Button type="submit" size="lg" loading={busy}>Simpan paket</Button><Button size="lg" variant="ghost" onClick={onClose}>Batal</Button></div></div>
      </form>
    </Dialog>
  );
}
