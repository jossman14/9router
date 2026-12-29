"use client";

import { useState } from "react";
import Link from "next/link";
import Button from "@/shared/components/Button";
import { textSamples } from "../samples";
import { amount as amountOf, api, Art, Copy, field, Icon, KIND, Meter, Notice, panel, rp, StoreHeader, tok, useAction } from "../ui";

const TOPUPS = [10000, 25000, 50000, 100000, 250000, 500000];
const LINKS = [["#paket", "Paket"], ["#katalog", "Harga model"], ["#pakai", "Cara pakai"], ["#tanya", "Tanya jawab"]];
const wrap = "mx-auto max-w-7xl px-4 sm:px-6";

export default function Shop({ packages, prices, loggedIn, config, origin }) {
  const { busy, error, run } = useAction();
  const [pending, setPending] = useState(null);
  const closed = !config.open || !config.canPay;
  const order = (key, body) => {
    if (!loggedIn) return window.location.assign("/daftar?next=/beli");
    setPending(key);
    return run(async () => { await api("store/orders", body); window.location.assign("/akun/pesanan"); });
  };

  return (
    <>
      <StoreHeader name={config.storeName} user={loggedIn} links={LINKS} />
      <main>
        <section className="overflow-hidden bg-primary pb-28 text-on-primary sm:pb-36">
          <div className={`${wrap} grid lg:grid-cols-[1.1fr_1fr] lg:items-center`}>
            <div className="rise pt-12 lg:py-20">
              <h1 className="text-[clamp(3rem,8.4vw,6.25rem)] leading-[.92]">Token AI, prabayar.</h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed sm:text-xl">
                Seperti token listrik: isi dulu, pakai lewat satu kunci API, berhenti saat habis. Tidak ada tagihan di akhir bulan.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <a href="#paket" className="flex h-12 items-center rounded-lg bg-on-primary px-6 font-semibold text-primary hover:opacity-90">Lihat paket</a>
                <a href="#pakai" className="flex h-12 items-center rounded-lg px-4 font-semibold underline underline-offset-4">Cara pakainya</a>
              </div>
            </div>
            <Art name="hero" size={640} eager className="plug-in mx-auto w-[min(88%,26rem)] lg:w-full" />
          </div>
        </section>
        <div className={`${wrap} relative -mt-20 sm:-mt-28`}>
          <TopupMeter min={config.minTopupIdr} prices={prices} autoPay={config.autoPay} busy={busy && pending === "topup"} disabled={busy || closed}
            onBuy={(amountIdr) => order("topup", { kind: "topup", amountIdr })} />
        </div>

        <div className={`${wrap} flex flex-col gap-3 empty:hidden [&>*]:mt-6`}>
          {config.announcement && <Notice tone="info">{config.announcement}</Notice>}
          {error && <Notice>{error}</Notice>}
          {closed && <Notice tone="info">{config.open ? "Pembayaran sedang disiapkan. Pembelian dibuka sebentar lagi." : "Pembelian sedang ditutup."}</Notice>}
        </div>

        <Packages packages={packages} busyId={busy ? pending : null} disabled={busy || closed} onBuy={(p, qty) => order(p.id, { kind: "package", packageId: p.id, qty })} />
        <Catalog prices={prices} freeDaily={config.freeDailyRequests} className={`${wrap} py-14`} />
        <HowTo origin={origin} model={prices.find((p) => p.kind === "text")?.model || "NAMA_MODEL"} />
        <Questions autoPay={config.autoPay} />
        <section className={`${wrap} pb-16`}>
          <div className="grid items-center overflow-hidden rounded-3xl bg-primary px-6 pt-10 text-on-primary sm:px-12 md:grid-cols-[1.2fr_1fr] md:pt-0">
            <div className="md:py-14">
              <h2 className="text-4xl leading-none sm:text-6xl">Isi, colok, jalan.</h2>
              <p className="mt-4 max-w-md text-lg">Buat akun, isi mulai {rp(config.minTopupIdr)}, lalu tempel kuncinya di aplikasimu.</p>
              <Link href={loggedIn ? "/akun/kunci" : "/daftar"} className="mt-7 inline-flex h-12 items-center rounded-xl bg-on-primary px-6 font-semibold text-primary hover:opacity-90">{loggedIn ? "Buat kunci API" : "Buat akun"}</Link>
            </div>
            <Art name="colok" size={420} className="mx-auto w-72 md:w-full md:max-w-sm" />
          </div>
        </section>
      </main>
      <footer className="border-t border-border">
        <div className={`${wrap} flex flex-wrap items-center gap-x-6 gap-y-1 py-8 text-sm text-text-muted`}>
          <span className="wide mr-auto text-base text-text-main">{config.storeName}</span>
          {config.contact && <span>Kontak: {config.contact}</span>}
          <Link className="flex h-11 items-center underline underline-offset-4" href="/ketentuan">Ketentuan dan privasi</Link>
        </div>
      </footer>
    </>
  );
}

/** Pick an amount and see what it buys at today's prices. */
function TopupMeter({ min, prices, autoPay, busy, disabled, onBuy }) {
  const [value, setValue] = useState(String(Math.max(min, 50000)));
  const amount = Number(value) || 0;
  const models = prices.filter((p) => p.kind === "text" && !p.isFree && p.inputIdr + p.outputIdr > 0).slice(0, 3);
  return (
    <form className="ink grid gap-x-12 rounded-3xl p-5 sm:p-8 lg:grid-cols-[1.15fr_1fr]" onSubmit={(e) => { e.preventDefault(); onBuy(amount); }}>
      <div>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg">Isi saldo</h2>
        <p className="text-sm text-text-muted">Tidak kedaluwarsa</p>
      </div>
      <p className="readout mt-4 text-[clamp(2.75rem,8vw,5rem)] leading-none text-primary" aria-live="polite">{rp(amount)}</p>
      <Meter left={amount} total={TOPUPS.at(-1)} label={`Isi saldo ${rp(amount)}`} className="mt-5" />
      <div className="mt-5 grid grid-cols-3 gap-2">
        {TOPUPS.filter((n) => n >= min).map((n) => (
          <button key={n} type="button" aria-pressed={amount === n} onClick={() => setValue(String(n))}
            className="h-11 rounded-lg border border-border text-sm font-medium tabular-nums hover:bg-surface-2 aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:font-bold aria-pressed:text-on-primary">
            {rp(n)}
          </button>
        ))}
      </div>
      </div>
      <div className="flex flex-col justify-between lg:border-l lg:border-border lg:pl-12">
      {models.length > 0 ? (
        <dl className="mt-6 text-sm lg:mt-0">
          <p className="pb-2 font-semibold">Kira-kira dapat</p>
          {models.map((m) => (
            <div key={m.model} className="flex justify-between gap-4 py-1"><dt className="truncate text-text-muted">{m.label || m.model}</dt><dd className="shrink-0 font-semibold tabular-nums">±{tok((amount * 4e6) / (3 * m.inputIdr + m.outputIdr))} token</dd></div>
          ))}
          <p className="mt-2 text-xs text-text-muted">Perkiraan untuk 3 token input per 1 token output.</p>
        </dl>
      ) : <p className="mt-6 text-sm text-text-muted lg:mt-0">Saldo dipotong sesuai harga model yang kamu pakai.</p>}
      <div className="mt-6">
      <div className="flex gap-2">
        <input aria-label="Nominal lain dalam rupiah" className={field} type="number" inputMode="numeric" min={min} step="1000" required value={value} onChange={(e) => setValue(e.target.value)} />
        <Button type="submit" size="lg" loading={busy} disabled={disabled}>Isi saldo</Button>
      </div>
      {autoPay && <p className="mt-3 text-sm text-text-muted">Bayar dengan QRIS. Saldo masuk otomatis.</p>}
      </div>
      </div>
    </form>
  );
}

function Packages({ packages, busyId, disabled, onBuy }) {
  const kinds = Object.keys(KIND).filter((k) => packages.some((p) => p.kind === k));
  const [chosen, setKind] = useState(null);
  const kind = chosen || kinds[0];
  return (
    <section id="paket" className={`${wrap} pt-16`}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-3xl sm:text-4xl">Paket lebih hemat dari saldo</h2>
          <p className="mt-2 text-text-muted">Bayar sekali, tidak diperpanjang otomatis.</p>
        </div>
        {kinds.length > 1 && <Segments label="Jenis paket" options={kinds.map((k) => [k, KIND[k]])} value={kind} onChange={setKind} />}
      </div>
      {!packages.length && <p className="mt-6 text-text-muted">Belum ada paket yang dijual. Isi saldo tetap bisa.</p>}
      <ul className="mt-8 grid gap-4 lg:grid-cols-2">
        {packages.filter((p) => p.kind === kind).map((p) => <Voucher key={p.id} pkg={p} busy={busyId === p.id} disabled={disabled} onBuy={(qty) => onBuy(p, qty)} />)}
      </ul>
    </section>
  );
}

export function Segments({ label, options, value, onChange }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-lg border border-border bg-surface p-1">
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
          className="h-10 rounded-md px-4 text-sm font-medium text-text-muted hover:text-text-main aria-pressed:bg-text-main aria-pressed:text-bg">{text}</button>
      ))}
    </div>
  );
}

/** What one unit costs inside a package, so sizes can be compared. */
const unitPrice = (p) => p.kind === "text" ? `${rp((p.priceIdr / p.tokenQuota) * 1e6)} per juta token` : `${rp(p.priceIdr / p.tokenQuota)} per ${p.kind === "image" ? "gambar" : "video"}`;

function Voucher({ pkg, busy, disabled, onBuy }) {
  const [qty, setQty] = useState(1);
  const step = "grid size-11 place-items-center rounded-lg border border-border hover:bg-surface-2 disabled:opacity-40";
  return (
    <li className={`${panel} flex flex-col rounded-3xl`}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 p-5 sm:p-7">
        <div>
          <h3 className="text-base font-semibold text-text-muted">{pkg.name}</h3>
          <p className="readout mt-1 text-4xl leading-tight sm:text-5xl">{amountOf(pkg.kind, pkg.tokenQuota * qty)}</p>
        </div>
        <p className="rounded-md bg-surface-2 px-2.5 py-1 text-sm font-medium tabular-nums">{unitPrice(pkg)}</p>
        <ul className="flex w-full flex-col gap-1 text-sm text-text-muted">
          {pkg.description && <li>{pkg.description}</li>}
          <li>Aktif {pkg.durationDays} hari sejak dibayar{pkg.weeklyQuota > 0 && `, paling banyak ${amountOf(pkg.kind, pkg.weeklyQuota * qty)} per minggu`}</li>
          <li className="break-words">{pkg.allowedModels.length ? `Untuk ${pkg.allowedModels.join(", ")}` : `Untuk semua model ${KIND[pkg.kind].toLowerCase()} di katalog`}</li>
        </ul>
      </div>
      <form className="mt-auto flex flex-wrap items-center gap-3 border-t border-dashed border-border p-5 sm:px-7" onSubmit={(e) => { e.preventDefault(); onBuy(qty); }}>
        <div role="group" aria-label={`Jumlah paket ${pkg.name}`} className="flex items-center gap-1">
          <button type="button" className={step} aria-label="Kurangi" disabled={qty <= 1} onClick={() => setQty(qty - 1)}><Icon name="remove" /></button>
          <output className="w-9 text-center font-semibold tabular-nums">{qty}</output>
          <button type="button" className={step} aria-label="Tambah" disabled={qty >= 20} onClick={() => setQty(qty + 1)}><Icon name="add" /></button>
        </div>
        <Button type="submit" size="lg" loading={busy} disabled={disabled} className="ml-auto tabular-nums">Beli {rp(pkg.priceIdr * qty)}</Button>
      </form>
    </li>
  );
}

function priceCells(p, freeDaily) {
  if (p.isFree) return [`Gratis, ${freeDaily} permintaan sehari`];
  if (p.kind !== "text") return [p.unitIdr ? `${rp(p.unitIdr)} per ${p.kind === "image" ? "gambar" : `video, maks. ${p.maxSeconds} detik`}` : "Hanya lewat paket"];
  return p.inputIdr + p.outputIdr === 0 ? ["Hanya lewat paket"] : [rp(p.inputIdr), rp(p.outputIdr)];
}

export function Catalog({ prices, freeDaily, className, heading = true }) {
  const [q, setQ] = useState("");
  const shown = prices.filter((p) => `${p.model} ${p.label || ""} ${KIND[p.kind]}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <section id="katalog" className={className}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        {heading ? <div><h2 className="text-3xl sm:text-4xl">Harga model</h2><p className="mt-2 text-text-muted">Dipotong dari saldo. Model teks dihitung per 1 juta token.</p></div>
          : <p className="text-text-muted">Harga saldo. Model teks dihitung per 1 juta token.</p>}
        {prices.length > 8 && <input aria-label="Cari model" type="search" placeholder="Cari model" className={`${field} sm:max-w-64`} value={q} onChange={(e) => setQ(e.target.value)} />}
      </div>
      {prices.length === 0 ? <p className={`${panel} mt-6 p-6 text-text-muted`}>Daftar model sedang disiapkan penjual.</p> : (
        <div className={`${panel} mt-6 overflow-x-auto`}>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-text-muted">
              <tr><th className="px-4 py-3 font-medium sm:px-6">Model</th><th className="px-4 py-3 text-right font-medium">Input</th><th className="px-4 py-3 text-right font-medium sm:px-6">Output</th></tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const cells = priceCells(p, freeDaily);
                return (
                  <tr key={p.model} className="border-b border-border-subtle last:border-0 hover:bg-surface-2">
                    <td className="px-4 py-3.5 sm:px-6"><span className="font-semibold">{p.label || p.model}</span>{p.label && <span className="block font-mono text-xs text-text-muted">{p.model}</span>}</td>
                    {cells.map((c, i) => <td key={i} colSpan={cells.length === 1 ? 2 : 1} className="px-4 py-3.5 text-right tabular-nums last:sm:px-6">{c}</td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {shown.length === 0 && <p className="px-6 py-6 text-text-muted">Tidak ada model yang cocok dengan “{q}”.</p>}
        </div>
      )}
    </section>
  );
}

function HowTo({ origin, model }) {
  const samples = textSamples(origin, model);
  const [tab, setTab] = useState(samples[0][0]);
  const code = samples.find(([t]) => t === tab)[1];
  return (
    <section id="pakai" className="ink">
      <div className={`${wrap} grid gap-10 py-16 lg:grid-cols-[1fr_1.3fr] lg:items-center`}>
        <div>
          <h2 className="text-3xl sm:text-4xl">Ganti alamat dan kunci. Kode lain tetap sama.</h2>
          <p className="mt-4 max-w-md leading-relaxed text-text-muted">Alamatnya mengikuti format OpenAI dan Anthropic, jadi aplikasi dan pustaka yang kamu pakai sekarang umumnya cukup diubah pengaturannya. Kunci dibuat di halaman akun setelah token terisi.</p>
        </div>
        <div className="min-w-0 rounded-2xl border border-border bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-2">
            <div role="group" aria-label="Contoh kode" className="flex">{samples.map(([t]) => (
              <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)} className="h-10 rounded-lg px-3 text-sm text-text-muted hover:text-text-main aria-pressed:bg-surface-3 aria-pressed:font-semibold aria-pressed:text-text-main">{t}</button>
            ))}</div>
            <Copy text={code} />
          </div>
          <pre className="min-h-64 overflow-x-auto p-5 font-mono text-[13px] leading-relaxed"><code>{code}</code></pre>
        </div>
      </div>
    </section>
  );
}

function Questions({ autoPay }) {
  const items = [
    ["Apa bedanya paket dan saldo?", "Paket memberi jumlah tetap dengan masa aktif. Saldo dipotong sesuai harga tiap model dan tidak kedaluwarsa."],
    ["Kapan pesanan aktif?", autoPay ? "Biasanya kurang dari satu menit setelah QRIS dibayar. Halaman pesanan berubah sendiri, tidak perlu mengirim bukti." : "Setelah penjual memeriksa pembayaranmu. Statusnya terlihat di halaman pesanan."],
    ["Bagaimana token dihitung?", "Input dan output dijumlahkan. Angkanya dari penyedia model, dan setiap permintaan tercatat di halaman pemakaian."],
    ["Apa itu kuota mingguan?", "Sebagian paket membatasi pemakaian per 7 hari sejak aktif. Kalau jatah minggu ini habis, kamu bisa menunggu minggu berikutnya atau memakai saldo."],
    ["Kalau habis di tengah jalan?", "Permintaan berikutnya ditolak dengan pesan yang jelas. Tidak ada tagihan otomatis."],
  ];
  const order = [["Token paket", "Yang paling cepat berakhir dipakai dulu", 0.7], ["Saldo", "Dipotong setelah paket habis", 0.4], ["Berhenti", "Tidak ada tagihan", 0]];
  return (
    <section id="tanya" className={`${wrap} grid gap-12 py-16 lg:grid-cols-[1fr_1.3fr]`}>
      <div>
        <h2 className="text-3xl sm:text-4xl">Yang dipotong lebih dulu</h2>
        <ol className="mt-6 flex flex-col gap-5">
          {order.map(([title, text, left]) => (
            <li key={title}><p className="font-semibold">{title}</p><p className="text-sm text-text-muted">{text}</p><Meter left={left} total={1} label={`Contoh: ${title}`} className="mt-2 max-w-sm" /></li>
          ))}
        </ol>
      </div>
      <div>
        <h2 className="text-3xl sm:text-4xl">Tanya jawab</h2>
        <div className="mt-4 divide-y divide-border border-y border-border">
          {items.map(([q, a], i) => (
            <details key={q} className="group" open={i === 0}>
              <summary className="flex min-h-14 items-center justify-between gap-4 py-3 font-semibold">{q}<Icon name="add" className="group-open:rotate-45" /></summary>
              <p className="max-w-prose pb-5 leading-relaxed text-text-muted">{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
