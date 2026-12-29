"use client";

import { useState } from "react";
import Link from "next/link";
import Button from "@/shared/components/Button";
import { api, field, Notice, panel, rp, StoreHeader, tok, useAction } from "../ui";

const TOPUPS = [10000, 25000, 50000, 100000, 250000, 500000];
const goLogin = () => window.location.assign("/daftar?next=/beli");
const goOrders = () => window.location.assign("/akun/pesanan");

export default function Shop({ packages, prices, loggedIn, config }) {
  const { busy, error, run } = useAction();
  const [pending, setPending] = useState(null);
  const order = (key, body) => {
    if (!loggedIn) return goLogin();
    setPending(key);
    return run(async () => { await api("store/orders", body); goOrders(); });
  };

  return (
    <>
      <StoreHeader name={config.storeName} user={loggedIn} />
      <main className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
        {config.announcement && <div className="pt-6"><Notice tone="info">{config.announcement}</Notice></div>}
        <section className="grid gap-8 py-12 lg:grid-cols-[1.1fr_1fr] lg:items-end lg:py-16">
          <div>
            <h1 className="max-w-xl text-4xl font-bold leading-tight tracking-tight sm:text-5xl">Beli token, pakai banyak model AI.</h1>
            <p className="mt-4 max-w-lg text-lg leading-relaxed text-text-muted">
              Satu kunci API untuk semua model di katalog. Cocok dengan aplikasi yang mendukung format OpenAI atau Anthropic.
            </p>
          </div>
          <Topup min={config.minTopupIdr} busy={busy && pending === "topup"} disabled={busy || !config.open} onBuy={(amountIdr) => order("topup", { kind: "topup", amountIdr })} />
        </section>
        <Notice>{error}</Notice>
        {!config.open && <Notice tone="info">Pembelian sedang ditutup.</Notice>}

        <section id="paket" className="pt-6">
          <h2 className="text-2xl font-bold tracking-tight">Paket token</h2>
          <p className="mt-1 text-text-muted">Bayar sekali, tidak diperpanjang otomatis. Input dan output dihitung sama.</p>
          {packages.length === 0 && <p className="mt-6 text-text-muted">Belum ada paket yang dijual. Isi saldo tetap bisa.</p>}
          <ul className="mt-6 flex flex-col gap-3">
            {packages.map((p) => (
              <PackageRow key={p.id} pkg={p} busy={busy && pending === p.id} disabled={busy || !config.open}
                onBuy={(qty) => order(p.id, { kind: "package", packageId: p.id, qty })} />
            ))}
          </ul>
        </section>

        <Catalog prices={prices} freeDaily={config.freeDailyRequests} />

        <section className="mt-16 grid gap-x-12 gap-y-8 md:grid-cols-2">
          {[
            ["Apa bedanya paket dan saldo?", "Paket memberi jumlah token tetap dengan masa aktif. Saldo dipotong sesuai harga tiap model dan tidak kedaluwarsa. Kalau punya keduanya, token paket dipakai dulu."],
            ["Kapan pesanan aktif?", "Setelah pembayaranmu diperiksa penjual. Statusnya terlihat di halaman pesanan."],
            ["Bagaimana cara memakainya?", "Buat kunci API di halaman akun, lalu ganti alamat server dan kunci di aplikasimu. Contoh siap salin ada di halaman panduan."],
            ["Kalau token habis di tengah jalan?", "Permintaan berikutnya ditolak dengan pesan yang jelas. Tidak ada tagihan otomatis."],
          ].map(([q, a]) => (
            <div key={q}><h3 className="font-semibold">{q}</h3><p className="mt-1.5 leading-relaxed text-text-muted">{a}</p></div>
          ))}
        </section>
      </main>
      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap gap-x-6 gap-y-2 px-4 py-6 text-sm text-text-muted sm:px-6">
          <span>{config.storeName}</span>
          <Link className="underline" href="/ketentuan">Ketentuan dan privasi</Link>
          {config.contact && <span>Kontak: {config.contact}</span>}
        </div>
      </footer>
    </>
  );
}

export function Topup({ min, busy, disabled, onBuy }) {
  const [amount, setAmount] = useState(String(Math.max(min, 50000)));
  return (
    <form className={`${panel} p-5`} onSubmit={(e) => { e.preventDefault(); onBuy(Number(amount)); }}>
      <h2 className="font-semibold">Isi saldo, bayar sesuai pemakaian</h2>
      <div className="mt-4 grid grid-cols-3 gap-2">
        {TOPUPS.filter((n) => n >= min).map((n) => (
          <button key={n} type="button" aria-pressed={Number(amount) === n} onClick={() => setAmount(String(n))}
            className="h-11 rounded-lg border border-border text-sm font-medium tabular-nums hover:bg-surface-2 aria-pressed:border-primary aria-pressed:bg-surface-2 aria-pressed:font-bold">
            {rp(n)}
          </button>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <input aria-label="Nominal lain dalam rupiah" className={field} type="number" inputMode="numeric" min={min} step="1000" required value={amount} onChange={(e) => setAmount(e.target.value)} />
        <Button type="submit" size="lg" loading={busy} disabled={disabled}>Isi saldo</Button>
      </div>
    </form>
  );
}

function PackageRow({ pkg, busy, disabled, onBuy }) {
  const [qty, setQty] = useState(1);
  return (
    <li className={`${panel} grid items-center gap-4 p-5 md:grid-cols-[1.4fr_1fr_auto]`}>
      <div>
        <h3 className="text-lg font-semibold">{pkg.name}</h3>
        <p className="text-sm text-text-muted">{pkg.description}</p>
        <p className="mt-1 text-sm text-text-muted">{pkg.allowedModels.length ? `Untuk ${pkg.allowedModels.join(", ")}` : "Untuk semua model di katalog"}</p>
      </div>
      <div className="tabular-nums">
        <p className="text-xl font-bold">{tok(pkg.tokenQuota * qty)} token</p>
        <p className="text-sm text-text-muted">Aktif {pkg.durationDays} hari</p>
      </div>
      <form className="flex flex-wrap items-center gap-2 md:justify-end" onSubmit={(e) => { e.preventDefault(); onBuy(qty); }}>
        <label className="sr-only" htmlFor={`qty-${pkg.id}`}>Jumlah paket {pkg.name}</label>
        <select id={`qty-${pkg.id}`} className="h-11 rounded-lg border border-border bg-surface px-2 text-sm" value={qty} onChange={(e) => setQty(Number(e.target.value))}>
          {[1, 2, 3, 5, 10, 20].map((n) => <option key={n} value={n}>{n}×</option>)}
        </select>
        <Button type="submit" size="lg" loading={busy} disabled={disabled} className="tabular-nums">Beli {rp(pkg.priceIdr * qty)}</Button>
      </form>
    </li>
  );
}

export function Catalog({ prices, freeDaily }) {
  const [q, setQ] = useState("");
  const shown = prices.filter((p) => `${p.model} ${p.label || ""}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <section id="katalog" className="mt-16">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Katalog dan harga saldo</h2>
          <p className="mt-1 text-text-muted">Harga per 1 juta token.</p>
        </div>
        {prices.length > 8 && <input aria-label="Cari model" placeholder="Cari model" className={`${field} sm:max-w-64`} value={q} onChange={(e) => setQ(e.target.value)} />}
      </div>
      {prices.length === 0 ? <p className="mt-6 text-text-muted">Katalog belum diisi penjual.</p> : (
        <div className={`${panel} mt-5 overflow-x-auto`}>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-text-muted">
              <tr><th className="px-4 py-3 font-medium">Model</th><th className="px-4 py-3 text-right font-medium">Input</th><th className="px-4 py-3 text-right font-medium">Output</th></tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.model} className="border-b border-border-subtle last:border-0">
                  <td className="px-4 py-3"><span className="font-mono">{p.model}</span>{p.label && <span className="block text-text-muted">{p.label}</span>}</td>
                  {p.isFree ? <td colSpan={2} className="px-4 py-3 text-right">Gratis, {freeDaily} permintaan sehari</td>
                    : p.inputIdr + p.outputIdr === 0 ? <td colSpan={2} className="px-4 py-3 text-right">Hanya lewat paket</td>
                    : <><td className="px-4 py-3 text-right tabular-nums">{rp(p.inputIdr)}</td><td className="px-4 py-3 text-right tabular-nums">{rp(p.outputIdr)}</td></>}
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length === 0 && <p className="px-4 py-6 text-text-muted">Tidak ada model yang cocok dengan “{q}”.</p>}
        </div>
      )}
    </section>
  );
}
