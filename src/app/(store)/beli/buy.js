"use client";

import { useState } from "react";
import Link from "next/link";
import Button from "@/shared/components/Button";
import { balanceTokens, modelName, usableModels } from "@/lib/store/catalog";
import { PackageTokens, packageTerms, tokenRange } from "../catalog";
import { amount as amountOf, api, field, Field, Count, Icon, KIND, Notice, panel, rp, Segments, StoreFooter, StoreHeader, tok, unitPrice, useAction, VerifyBanner } from "../ui";

const TOPUPS = [10000, 25000, 50000, 100000, 250000, 500000];
const box = "rounded-xl border border-border bg-surface has-checked:border-text-main has-checked:ring-1 has-checked:ring-text-main has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-text-main";
const option = "flex cursor-pointer has-disabled:cursor-not-allowed has-disabled:opacity-60";
const radio = "mt-1 size-5 shrink-0 accent-text-main";

const canBuy = (p) => p.usable && p.maxQty > 0;

export default function Buy({ packages, prices, topupOpen, user, config, wanted }) {
  const { busy, error, run } = useAction();
  const sellable = packages.filter(canBuy);
  const asked = sellable.find((p) => p.id === wanted.paket);
  const [way, setWay] = useState(topupOpen && (wanted.saldo > 0 || !sellable.length) ? "saldo" : "paket");
  const [pkgId, setPkgId] = useState((asked || sellable[0])?.id);
  const [picked, setQty] = useState(Math.max(1, Math.floor(wanted.jumlah)));
  const [value, setValue] = useState(String(Math.max(config.minTopupIdr, wanted.saldo || 50000)));

  const pkg = packages.find((p) => p.id === pkgId);
  const qty = Math.min(picked, pkg?.maxQty || 1); // a bigger package leaves room for fewer
  const topup = Number(value) || 0;
  const full = way === "paket" ? (pkg?.priceIdr || 0) * qty : topup;
  const total = way === "paket" ? Math.round((full * (100 - (user?.discountPct || 0))) / 100) : topup;
  const closed = !config.open ? "Pembelian sedang ditutup." : !config.canPay ? "Pembayaran sedang disiapkan." : !topupOpen && !sellable.length ? "Pembelian dibuka setelah daftar model siap." : "";
  // Signing up must not lose the choice.
  const here = way === "paket" ? `/beli?paket=${pkgId}&jumlah=${qty}` : `/beli?saldo=${topup}`;

  const submit = (e) => {
    e.preventDefault();
    if (!user) return window.location.assign(`/daftar?next=${encodeURIComponent(here)}`);
    return run(async () => {
      await api("store/orders", way === "paket" ? { kind: "package", packageId: pkgId, qty } : { kind: "topup", amountIdr: topup });
      window.location.assign("/akun/pesanan");
    });
  };

  return (
    <>
      <StoreHeader name={config.storeName} user={user} next={here} />
      <main id="isi" className="mx-auto max-w-5xl px-4 pb-16 pt-8 sm:px-6 lg:pt-12">
        <h1 className="text-3xl sm:text-4xl">Beli token</h1>
        <div className="mt-6 flex flex-col gap-3 empty:hidden">
          {user?.mustVerify && <VerifyBanner email={user.email} />}
          {config.announcement && <Notice tone="info">{config.announcement}</Notice>}
          {closed && <Notice tone="info">{closed}</Notice>}
        </div>
        <form onSubmit={submit} className="rise mt-6 grid gap-8 lg:grid-cols-[1fr_320px]">
          <div className="flex min-w-0 flex-col gap-10">
            <fieldset>
              <legend className="mb-3 text-lg font-bold">Cara bayar</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {[["paket", "Paket", "Token dipotong sesuai model, ada masa aktif", !sellable.length], ["saldo", "Saldo", "Bayar sesuai pemakaian, tidak kedaluwarsa", !topupOpen]].map(([id, title, text, off]) => (
                  <label key={id} className={`${box} ${option} gap-3 p-4`}>
                    <input type="radio" name="cara" className={radio} checked={way === id} disabled={off} onChange={() => setWay(id)} />
                    <span><span className="block font-semibold">{title}</span><span className="block text-sm text-text-muted">{off ? "Belum tersedia" : text}</span></span>
                  </label>
                ))}
              </div>
            </fieldset>
            {way === "paket" ? <PackageChoice packages={packages} prices={prices} value={pkgId} qty={qty} onChange={setPkgId} />
              : <TopupChoice min={config.minTopupIdr} prices={prices} value={value} onChange={setValue} />}
          </div>

          <section aria-label="Ringkasan" className={`${panel} sticky bottom-3 z-10 rounded-xl p-4 shadow-lg lg:p-5 lg:top-24 lg:bottom-auto lg:self-start lg:shadow-none`}>
            <h2 className="hidden text-lg lg:block">Ringkasan</h2>
            <div className="flex items-center justify-between gap-3 lg:mt-4">
              <p className="min-w-0 text-sm">{way === "paket" ? pkg ? <><b className="block">{pkg.name}</b>{amountOf(pkg.kind, pkg.tokenQuota * qty)}{pkg.kind === "text" && " paket"}</> : "Belum ada paket" : <b>Isi saldo</b>}</p>
              {way === "paket" && pkg && <Stepper value={qty} max={pkg.maxQty} onChange={setQty} name={pkg.name} />}
            </div>
            {total < full && <p className="mt-3 flex justify-between text-sm"><span>Potongan pelanggan setia {user.discountPct}%</span><span className="tabular-nums">-{rp(full - total)}</span></p>}
            <p className="mt-3 flex items-baseline justify-between border-t border-dashed border-border pt-3"><span className="text-sm text-text-muted">Total</span><span className="readout text-2xl" aria-live="polite"><Count value={total} format={rp} /></span></p>
            {error && <div className="mt-3"><Notice>{error}</Notice></div>}
            <Button type="submit" size="lg" fullWidth className="mt-4" loading={busy} disabled={!!closed || user?.mustVerify || (way === "paket" && (!pkg || !canBuy(pkg)))}>
              {!user ? "Daftar dan bayar" : user.mustVerify ? "Verifikasi email dulu" : config.autoPay ? "Bayar dengan QRIS" : "Buat pesanan"}
            </Button>
            <p className={`mt-3 text-sm text-text-muted ${user ? "max-lg:hidden" : ""}`}>{user ? (config.autoPay ? "Aktif otomatis setelah dibayar. Tidak diperpanjang sendiri." : "Aktif setelah pembayaran diperiksa.") : <>Sudah punya akun? <Link className="font-semibold text-text-main underline underline-offset-4" href={`/masuk?next=${encodeURIComponent(here)}`}>Masuk</Link></>}</p>
          </section>
        </form>
      </main>
      <StoreFooter name={config.storeName} contact={config.contact} />
    </>
  );
}

function Stepper({ value, max, onChange, name }) {
  const step = "grid size-11 place-items-center rounded-lg border border-border hover:bg-surface-2 disabled:opacity-40";
  return (
    <div role="group" aria-label={`Jumlah paket ${name}`} className="flex shrink-0 items-center gap-1">
      <button type="button" className={step} aria-label="Kurangi" disabled={value <= 1} onClick={() => onChange(value - 1)}><Icon name="remove" /></button>
      <output className="w-8 text-center font-semibold tabular-nums">{value}</output>
      <button type="button" className={step} aria-label="Tambah" disabled={value >= max} onClick={() => onChange(value + 1)}><Icon name="add" /></button>
    </div>
  );
}

function PackageChoice({ packages, prices, value, qty, onChange }) {
  const kinds = Object.keys(KIND).filter((k) => packages.some((p) => p.kind === k));
  const [kind, setKind] = useState(packages.find((p) => p.id === value)?.kind || kinds[0]);
  const covered = (p) => usableModels(prices, p).filter((m) => !m.isFree);
  const chosen = packages.find((p) => p.id === value);
  const swap = (k) => { setKind(k); const first = packages.find((p) => p.kind === k && canBuy(p)); if (first) onChange(first.id); };
  return (
    <fieldset>
      <legend className="mb-3 text-lg font-bold">Pilih paket</legend>
      {kinds.length > 1 && <div className="mb-3 flex"><Segments label="Jenis paket" options={kinds.map((k) => [k, KIND[k]])} value={kind} onChange={swap} /></div>}
      {!packages.length && <p className="text-text-muted">Belum ada paket yang dijual.</p>}
      <div className="flex flex-col gap-3">
        {packages.filter((p) => p.kind === kind).map((p) => (
          <div key={p.id} className={`${box} transition-[border-color,box-shadow] duration-200`}>
            <label className={`${option} gap-4 p-5`}>
              <input type="radio" name="paket" className={radio} checked={value === p.id} disabled={!canBuy(p)} onChange={() => onChange(p.id)} />
              <span className="flex min-w-0 flex-1 flex-col justify-between gap-x-6 gap-y-2 sm:flex-row">
                <span className="min-w-0"><span className="block text-sm font-semibold text-text-muted">{p.name}</span><span className="readout block text-2xl sm:text-3xl">{amountOf(p.kind, p.tokenQuota)}{p.kind === "text" && " paket"}</span>
                  {p.kind === "text" && p.usable && <span className="mt-1 block text-sm">{tokenRange(covered(p), p.tokenQuota)}</span>}
                  <span className="mt-1 block text-sm text-text-muted">{!p.usable ? "Belum bisa dibeli: modelnya belum dijual" : p.maxQty > 0 ? packageTerms(p) : "Persediaan sekarang belum cukup untuk paket ini"}</span>{p.description && <span className="block text-sm text-text-muted">{p.description}</span>}</span>
                <span className="shrink-0 sm:text-right"><b className="block text-lg tabular-nums">{rp(p.priceIdr)}</b><span className="block text-sm text-text-muted">{unitPrice(p)}</span></span>
              </span>
            </label>
            {p.kind === "text" && p.usable && <PerModel models={covered(p)} pkg={p} qty={p.id === value ? qty : 1} />}
          </div>
        ))}
      </div>
      {chosen && canBuy(chosen) && chosen.kind === kind && kind !== "text" && <p className="mt-4 text-sm leading-relaxed text-text-muted"><b className="text-text-main">Bisa dipakai untuk:</b> {covered(chosen).map((m) => modelName(m)).join(", ")}.</p>}
    </fieldset>
  );
}

/** Opens under a package: what it comes to for every model it covers. */
const PerModel = ({ models, pkg, qty }) => (
  <details className="group border-t border-border-subtle">
    <summary className="flex min-h-12 items-center justify-between gap-3 rounded-b-xl px-5 text-sm font-semibold hover:bg-surface-2">
      <span>Dapat berapa token di tiap model?<span className="sr-only"> Paket {pkg.name}</span> <span className="font-normal text-text-muted">{models.length} model</span></span><Icon name="expand_more" className="group-open:rotate-180" />
    </summary>
    <div className="px-5 pb-5">
      <p className="mb-2 mt-1 max-w-prose text-sm leading-relaxed text-text-muted">Perkiraan untuk {qty > 1 ? `${qty} paket` : "1 paket"}, kalau semuanya dipakai di satu model dengan 3 token input per 1 token output. Angka × adalah jumlah token paket yang terpotong per 1 token.</p>
      <PackageTokens models={models} quota={pkg.tokenQuota * qty} />
    </div>
  </details>
);

function TopupChoice({ min, prices, value, onChange }) {
  const paid = prices.filter((p) => p.kind === "text" && !p.isFree && p.inputIdr + p.outputIdr > 0);
  const [model, setModel] = useState(paid[0]?.model);
  const m = paid.find((p) => p.model === model);
  const amount = Number(value) || 0;
  return (
    <fieldset>
      <legend className="mb-3 text-lg font-bold">Pilih nominal</legend>
      <div className="grid grid-cols-3 gap-2">
        {TOPUPS.filter((n) => n >= min).map((n) => (
          <button key={n} type="button" aria-pressed={amount === n} onClick={() => onChange(String(n))}
            className="h-12 rounded-lg border border-border bg-surface text-sm font-semibold tabular-nums hover:bg-surface-2 aria-pressed:border-text-main aria-pressed:bg-text-main aria-pressed:text-bg">{rp(n)}</button>
        ))}
      </div>
      <div className="mt-4 max-w-xs"><Field label="Nominal lain" hint={`Paling sedikit ${rp(min)}.`}><input className={field} type="number" inputMode="numeric" min={min} step="1000" required value={value} onChange={(e) => onChange(e.target.value)} /></Field></div>
      {m && (
        <div className={`${panel} mt-6 rounded-xl p-5`}>
          <div className="max-w-xs"><Field label="Kira-kira dapat berapa?"><select className={field} value={model} onChange={(e) => setModel(e.target.value)}>{paid.map((p) => <option key={p.model} value={p.model}>{modelName(p)}</option>)}</select></Field></div>
          <p className="readout mt-4 text-3xl">±{tok(balanceTokens(m, amount))} token</p>
          <p className="mt-1 text-sm text-text-muted">Perkiraan untuk 3 token input per 1 token output.{m.minIdr > 0 && ` Model ini menagih paling sedikit ${rp(m.minIdr)} per permintaan, jadi permintaan pendek lebih boros.`}</p>
        </div>
      )}
    </fieldset>
  );
}
