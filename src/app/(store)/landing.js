"use client";

import { useState } from "react";
import Link from "next/link";
import { usableModels } from "@/lib/store/catalog";
import Catalog, { brands, kindsOf, packageTerms, tokenRange } from "./catalog";
import { textSamples } from "./samples";
import { amount, Art, Copy, Icon, Meter, Notice, panel, rp, StoreFooter, StoreHeader, KIND, tok, unitPrice } from "./ui";

const LINKS = [["#harga", "Cara bayar"], ["#model", "Model"], ["#pakai", "Cara pakai"], ["#tanya", "Tanya jawab"]];
const wrap = "mx-auto max-w-7xl px-4 sm:px-6";
const pick = "inline-flex h-11 items-center justify-center rounded-lg border border-border px-5 text-sm font-semibold hover:bg-surface-2";
/** Two significant digits: the figure is an estimate and should read like one. */
const rough = (n) => { const step = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1); return Math.floor(n / step) * step; };

export default function Landing({ packages, prices, topupOpen, user, config, origin, stock }) {
  const canBuy = config.open && config.canPay && (topupOpen || packages.some((p) => p.usable && p.maxQty > 0));
  const sold = kindsOf(prices).map((k) => KIND[k].toLowerCase());
  return (
    <>
      <StoreHeader name={config.storeName} user={user} links={LINKS} />
      <main id="isi">
        <section className="overflow-hidden bg-primary pb-28 text-on-primary sm:pb-36">
          <div className={`${wrap} grid lg:grid-cols-[1.1fr_1fr] lg:items-center`}>
            <div className="rise pt-12 lg:py-20">
              <h1 className="text-[clamp(3rem,8.4vw,6.25rem)] leading-[.92]">Token AI, prabayar.</h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed sm:text-xl">
                Seperti token listrik: isi dulu, pakai lewat satu kunci API, berhenti saat habis. Tidak ada tagihan di akhir bulan.
                {sold.length > 1 && ` Yang tersedia: model ${new Intl.ListFormat("id-ID").format(sold)}.`}
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link href={canBuy ? "/beli" : user ? "/akun" : "/daftar"} className="flex h-12 items-center rounded-lg bg-on-primary px-6 font-semibold text-primary hover:opacity-90">{canBuy ? "Beli token" : user ? "Buka akun" : "Buat akun"}</Link>
                <a href="#model" className="flex h-12 items-center rounded-lg px-4 font-semibold underline underline-offset-4">Lihat model dan harga</a>
              </div>
            </div>
            <Art name="hero" size={640} eager className="plug-in mx-auto w-[min(88%,26rem)] lg:w-full" />
          </div>
        </section>
        <div className={`${wrap} relative -mt-20 sm:-mt-28`}><Stock stock={stock} prices={prices} /></div>

        <div className={`${wrap} flex flex-col gap-3 empty:hidden [&>*]:mt-6`}>
          {config.announcement && <Notice tone="info">{config.announcement}</Notice>}
          {!canBuy && <Notice tone="info">{config.open ? "Pembelian belum dibuka. Kamu sudah bisa membuat akun." : "Pembelian sedang ditutup."}</Notice>}
        </div>

        <Ways prices={prices} packages={packages.filter((p) => p.usable && p.maxQty > 0)} topupOpen={topupOpen} min={config.minTopupIdr} canBuy={canBuy} />
        <Catalog prices={prices} freeDaily={config.freeDailyRequests} className={`${wrap} pt-20`} />
        <Start origin={origin} model={prices.find((p) => p.kind === "text")?.model || "NAMA_MODEL"} autoPay={config.autoPay} href={canBuy && user ? "/beli" : user ? "/akun" : "/daftar"} user={user} />
        <Questions autoPay={config.autoPay} />
      </main>
      <StoreFooter name={config.storeName} contact={config.contact} />
    </>
  );
}

/** What is on the shelf right now, and which models it is. */
function Stock({ stock, prices }) {
  const list = brands(prices);
  return (
    <section className="ink grid gap-x-12 gap-y-8 rounded-3xl p-6 sm:p-9 lg:grid-cols-[1.1fr_1fr]">
      {stock ? (
        <div>
          <h2 className="label text-base text-text-muted">Token paket yang tersedia</h2>
          <p className="readout mt-2 text-[clamp(2.75rem,8vw,5rem)] leading-none text-primary">±{tok(rough(stock.tokens))}</p>
          {stock.share !== null && <Meter left={stock.share} total={1} label="Sisa persediaan bulan ini" className="mt-6" />}
          <p className="mt-4 max-w-md text-sm text-text-muted">Dari sisa persediaan bulan ini, untuk {stock.models.length} model bertanda Paket. Tiap model memotong token paket dengan jumlah berbeda.</p>
        </div>
      ) : (
        <div>
          <h2 className="text-3xl leading-none sm:text-5xl">{prices.length ? `${prices.length} model, satu kunci API.` : "Satu kunci API untuk banyak model."}</h2>
          <p className="mt-4 max-w-md text-text-muted">Ganti model cukup dengan mengganti namanya. Alamat dan kuncinya tetap.</p>
        </div>
      )}
      <div className="lg:border-l lg:border-border lg:pl-12">
        {list.length ? (
          <>
            <h2 className="label text-base text-text-muted">{prices.length} model yang bisa dipakai</h2>
            <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-lg font-semibold">{list.map(([name, n]) => <li key={name}>{name} <span className="font-normal tabular-nums text-text-muted">{n}</span></li>)}</ul>
            {stock && <details className="group mt-4 text-sm"><summary className="flex h-11 items-center gap-1 font-semibold"><Icon name="expand_more" className="group-open:rotate-180" />Model bertanda Paket</summary><p className="leading-relaxed text-text-muted">{stock.models.join(", ")}</p></details>}
          </>
        ) : <p className="text-text-muted">Daftar model sedang disiapkan.</p>}
      </div>
    </section>
  );
}

function Ways({ packages, prices, topupOpen, min, canBuy }) {
  if (!canBuy) return null;
  return (
    <section id="harga" className={`${wrap} pt-20`}>
      <h2 className="text-3xl sm:text-4xl">{packages.length && topupOpen ? "Dua cara bayar" : "Cara bayar"}</h2>
      <div className={`mt-8 grid gap-4 ${packages.length && topupOpen ? "lg:grid-cols-[1.4fr_1fr]" : ""}`}>
        {packages.length > 0 && (
          <div className={`${panel} rounded-3xl p-6 sm:p-8`}>
            <h3 className="text-xl">Paket</h3>
            <p className="mt-1 text-text-muted">Token paket dengan masa aktif, untuk model bertanda Paket. Model yang lebih mahal memotong lebih banyak.</p>
            <ul className="mt-5 divide-y divide-border-subtle border-t border-border-subtle">
              {packages.map((p) => (
                <li key={p.id} className="flex flex-col gap-x-6 gap-y-3 py-5 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1"><p className="readout text-2xl sm:text-3xl">{amount(p.kind, p.tokenQuota)}{p.kind === "text" && " paket"}</p>{p.kind === "text" && <p className="mt-1 text-sm">{tokenRange(usableModels(prices, p).filter((m) => !m.isFree), p.tokenQuota)}</p>}<p className="mt-1 text-sm text-text-muted">{p.name}, {packageTerms(p).toLowerCase()}</p></div>
                  <div className="flex shrink-0 items-center justify-between gap-4"><p className="sm:text-right"><b className="tabular-nums">{rp(p.priceIdr)}</b><span className="block text-xs text-text-muted">{unitPrice(p)}</span></p><Link href={`/beli?paket=${p.id}`} className={pick}>Pilih<span className="sr-only"> paket {p.name}</span></Link></div>
                </li>
              ))}
            </ul>
          </div>
        )}
        {topupOpen && (
          <div className={`${panel} flex flex-col rounded-3xl p-6 sm:p-8`}>
            <h3 className="text-xl">Saldo</h3>
            <p className="mt-1 text-text-muted">Bayar sesuai pemakaian, untuk semua model. Tidak kedaluwarsa.</p>
            <p className="readout mt-8 text-4xl">Mulai {rp(min)}</p>
            <p className="mt-2 text-sm text-text-muted">Dipotong setelah setiap permintaan, sesuai harga model yang kamu pilih.</p>
            <div className="mt-auto pt-8"><Link href={`/beli?saldo=${min}`} className={pick}>Isi saldo</Link></div>
          </div>
        )}
      </div>
    </section>
  );
}

function Start({ origin, model, autoPay, href, user }) {
  const samples = textSamples(origin, model);
  const [tab, setTab] = useState(samples[0][0]);
  const code = samples.find(([t]) => t === tab)[1];
  const steps = [
    ["Daftar dan verifikasi email", "Buka tautan yang kami kirim ke emailmu."],
    ["Pilih paket atau isi saldo", autoPay ? "Bayar dengan QRIS. Aktif otomatis setelah pembayaran masuk." : "Aktif setelah pembayaranmu diperiksa."],
    ["Buat kunci API dan pasang", "Ganti alamat, kunci, dan nama model di aplikasimu."],
  ];
  return (
    <section id="pakai" className="ink mt-20">
      <div className={`${wrap} grid gap-10 py-16 lg:grid-cols-[1fr_1.3fr] lg:items-center`}>
        <div>
          <h2 className="text-3xl sm:text-4xl">Dari daftar sampai jalan</h2>
          <ol className="mt-6 flex list-decimal flex-col gap-4 pl-5 marker:font-bold marker:text-primary">
            {steps.map(([title, text]) => <li key={title} className="pl-2"><p className="font-semibold">{title}</p><p className="text-text-muted">{text}</p></li>)}
          </ol>
          <Link href={href} className="mt-8 inline-flex h-12 items-center rounded-lg bg-primary px-6 font-semibold text-on-primary hover:bg-primary-hover">{user ? "Lanjutkan" : "Buat akun"}</Link>
        </div>
        <div className="min-w-0 rounded-2xl border border-border bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-2">
            <div role="group" aria-label="Contoh kode" className="flex">{samples.map(([t]) => (
              <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)} className="h-10 rounded-lg px-3 text-sm text-text-muted hover:text-text-main aria-pressed:bg-surface-3 aria-pressed:font-semibold aria-pressed:text-text-main">{t}</button>
            ))}</div>
            <Copy text={code} />
          </div>
          <pre tabIndex={0} aria-label={`Contoh ${tab}`} className="min-h-64 overflow-x-auto p-5 font-mono text-[13px] leading-relaxed"><code>{code}</code></pre>
        </div>
      </div>
    </section>
  );
}

function Questions({ autoPay }) {
  const items = [
    ["Pilih paket atau saldo?", "Paket cocok kalau kamu memakai model bertanda Paket secara rutin. Saldo cocok untuk mencoba banyak model atau memakai sesekali, karena tidak kedaluwarsa."],
    ["Mana yang dipotong lebih dulu?", "Token paket yang paling cepat berakhir, lalu saldo. Model tanpa tanda Paket selalu memakai saldo."],
    ["Kapan pesanan aktif?", autoPay ? "Biasanya kurang dari satu menit setelah QRIS dibayar. Halaman pesanan berubah sendiri, tidak perlu mengirim bukti." : "Setelah pembayaranmu diperiksa. Statusnya terlihat di halaman pesanan."],
    ["Bagaimana token dihitung?", "Token yang kamu kirim (input) dan yang dijawab model (output) dihitung terpisah. Dengan saldo, keduanya dibayar menurut harga model. Dengan paket, keduanya dikalikan angka × model itu: ×2 berarti 1.000 token memotong 2.000 token paket. Angkanya dari laporan penyedia model, atau diperkirakan kalau penyedia tidak melaporkannya. Semua permintaan tercatat di halaman pemakaian."],
    ["Kalau habis di tengah jalan?", "Permintaan berikutnya ditolak dengan pesan yang jelas. Tidak ada tagihan otomatis."],
    ["Apakah harga model bisa berubah?", "Bisa, karena mengikuti penyedia model. Yang berlaku adalah harga di daftar model saat permintaan dikirim. Kalau harga penyedia berubah, jumlah token paket yang dipotong model itu ikut berubah; sisa paketmu tetap."],
  ];
  return (
    <section id="tanya" className={`${wrap} grid gap-12 py-20 lg:grid-cols-[1fr_1.5fr]`}>
      <div><h2 className="text-3xl sm:text-4xl">Tanya jawab</h2><Art name="colok" size={420} className="mt-8 hidden max-w-xs lg:block" /></div>
      <div className="divide-y divide-border border-y border-border">
        {items.map(([q, a], i) => (
          <details key={q} className="group" open={i === 0}>
            <summary className="flex min-h-14 items-center justify-between gap-4 py-3 font-semibold">{q}<Icon name="add" className="group-open:rotate-45" /></summary>
            <p className="max-w-prose pb-5 leading-relaxed text-text-muted">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
