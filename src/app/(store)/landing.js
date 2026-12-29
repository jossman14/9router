"use client";

import { useState } from "react";
import Link from "next/link";
import { modelName, modelTokens, packRates, usableModels } from "@/lib/store/catalog";
import Catalog, { brands, flagships, kindsOf, packable, packageTerms, times } from "./catalog";
import { textSamples } from "./samples";
import { Art, Copy, Count, field, Icon, Meter, Notice, noun, panel, rp, StoreFooter, StoreHeader, KIND, tok, unitPrice } from "./ui";

const LINKS = [["#hitung", "Hitung token"], ["#harga", "Harga"], ["#model", "Model"], ["#pakai", "Cara pakai"], ["#tanya", "Tanya jawab"]];
const wrap = "mx-auto max-w-7xl px-4 sm:px-6";
const pick = "inline-flex h-11 items-center justify-center rounded-lg border border-border px-5 text-sm font-semibold hover:bg-surface-2";
const title = "text-4xl leading-[1.02] sm:text-5xl lg:text-6xl";
/** Two significant digits: the figure is an estimate and should read like one. */
const rough = (n) => { const step = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1); return Math.floor(n / step) * step; };
/** The hero picture leans towards the pointer: -1 to 1 from its middle. */
const lean = (e) => {
  if (e.pointerType !== "mouse") return;
  const box = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty("--x", ((e.clientX - box.left) / box.width) * 2 - 1);
  e.currentTarget.style.setProperty("--y", ((e.clientY - box.top) / box.height) * 2 - 1);
};

export default function Landing({ packages, prices, topupOpen, user, config, origin, stock }) {
  const [brand, setBrand] = useState({ name: "", n: 0 }); // `n` makes a second click on the same maker count
  const onSale = packages.filter((p) => p.usable && p.maxQty > 0);
  const canBuy = config.open && config.canPay && (topupOpen || onSale.length > 0);
  const sold = kindsOf(prices).map((k) => KIND[k].toLowerCase());
  const textPackages = onSale.filter((p) => p.kind === "text" && usableModels(prices, p).some((m) => !m.isFree));
  return (
    <div className="landing">
      <StoreHeader name={config.storeName} user={user} links={LINKS.filter(([id]) => (id !== "#hitung" || textPackages.length) && (id !== "#harga" || canBuy))} onYellow />
      <main id="isi">
        <section onPointerMove={lean} className="overflow-hidden bg-primary pb-32 text-on-primary sm:pb-44">
          <div className={`${wrap} grid lg:grid-cols-[1.25fr_1fr] lg:items-center`}>
            <div className="relative z-10 pt-10 lg:py-12">
              <h1 className="rise text-[clamp(3.5rem,11.5vw,9rem)] leading-[.86]">Token AI, prabayar.</h1>
              <p className="rise mt-7 max-w-xl text-lg leading-relaxed [animation-delay:.08s] sm:text-xl">
                Seperti token listrik: isi dulu, pakai lewat satu kunci API, berhenti saat habis. Tidak ada tagihan di akhir bulan.
                {sold.length > 1 && ` Yang tersedia: model ${new Intl.ListFormat("id-ID").format(sold)}.`}
              </p>
              <div className="rise mt-8 flex flex-wrap items-center gap-3 [animation-delay:.16s]">
                <Link href={canBuy ? "/beli" : user ? "/akun" : "/daftar"} className="flex h-14 items-center rounded-xl bg-on-primary px-8 text-lg font-semibold text-primary hover:opacity-90">{canBuy ? "Beli token" : user ? "Buka akun" : "Buat akun"}</Link>
                <a href="#model" className="flex h-14 items-center rounded-xl px-4 font-semibold underline decoration-2 underline-offset-4 hover:decoration-4">Lihat model dan harga</a>
              </div>
            </div>
            <div className="tilt"><Art name="hero" size={640} eager className="plug-in mx-auto w-[min(80%,24rem)] lg:w-full lg:scale-110" /></div>
          </div>
        </section>
        <div className={`${wrap} relative z-10 -mt-24 sm:-mt-32`}><Estimate packages={textPackages} prices={prices} stock={stock} canBuy={canBuy} /></div>

        <div className={`${wrap} flex flex-col gap-3 empty:hidden [&>*]:mt-6`}>
          {config.announcement && <Notice tone="info">{config.announcement}</Notice>}
          {!canBuy && <Notice tone="info">{config.open ? "Pembelian belum dibuka. Kamu sudah bisa membuat akun." : "Pembelian sedang ditutup."}</Notice>}
        </div>

        {canBuy && <Pricing packages={onSale} topupOpen={topupOpen} min={config.minTopupIdr} />}
        <Brands prices={prices} stock={stock} onPick={(name) => setBrand((b) => ({ name, n: b.n + 1 }))} />
        <Catalog key={brand.n} startBrand={brand.name} prices={prices} freeDaily={config.freeDailyRequests} className={`${wrap} pt-20`} />
        <Start origin={origin} model={example(prices.filter((p) => p.kind === "text" && packable(p)))?.model || prices.find((p) => p.kind === "text")?.model || "NAMA_MODEL"} autoPay={config.autoPay} href={canBuy && user ? "/beli" : user ? "/akun" : "/daftar"} user={user} />
        <Questions autoPay={config.autoPay} />
      </main>
      <StoreFooter name={config.storeName} contact={config.contact} />
    </div>
  );
}

const chip = "h-11 rounded-lg px-3 sm:px-4 text-sm font-semibold text-text-muted tabular-nums hover:text-text-main";
const gold = { "--seg": "var(--color-primary)", "--seg-text": "var(--color-on-primary)" };
const SHORT_LIST = 6;
/** The model the page opens with. */
const example = (models) => { const known = flagships(models); return known[1] || known[0] || models[0]; };

/** Try it: how many tokens of which model a package comes to. */
function Estimate({ packages, prices, stock, canBuy }) {
  const [pkgId, setPkg] = useState(packages[0]?.id);
  const pkg = packages.find((p) => p.id === pkgId) || packages[0];
  const models = pkg ? usableModels(prices, pkg).filter((m) => !m.isFree) : [];
  const known = flagships(models).slice(0, SHORT_LIST);
  const [wanted, setModel] = useState("");
  const model = models.find((m) => m.model === wanted) || example(models);
  if (!model) {
    return (
      <section className="ink rounded-3xl p-6 sm:p-10">
        <h2 className="text-3xl leading-none sm:text-5xl">{prices.length ? `${prices.length} model, satu kunci API.` : "Satu kunci API untuk banyak model."}</h2>
        <p className="mt-4 max-w-md text-text-muted">Ganti model cukup dengan mengganti namanya. Alamat dan kuncinya tetap.</p>
      </section>
    );
  }
  const [input, output] = packRates(model).map(times);
  const listed = known.some((m) => m.model === model.model);
  return (
    <section id="hitung" aria-label="Hitung token" className="ink rise overflow-hidden rounded-3xl [animation-delay:.2s]">
      <div className="grid gap-x-14 gap-y-8 p-6 sm:p-10 lg:grid-cols-[1.15fr_1fr]">
        <div className="flex min-w-0 flex-col">
          <h2 className="label text-base text-text-muted">{rp(pkg.priceIdr)} dapat kira-kira</h2>
          <p aria-live="polite" className="mt-2"><span className="readout block whitespace-nowrap text-[clamp(3.25rem,9.5vw,7rem)] leading-none text-primary"><Count value={modelTokens(model, pkg.tokenQuota)} /></span><span className="wide mt-2 block text-2xl sm:text-3xl">token {modelName(model)}</span></p>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-text-muted">Memotong {input} token paket per token input dan {output} per token output. Perkiraan dengan 3 token input per 1 token output.</p>
          {canBuy && <div className="mt-auto pt-8"><Link href={`/beli?paket=${pkg.id}`} className="inline-flex h-12 items-center rounded-xl bg-primary px-7 font-semibold text-on-primary hover:bg-primary-hover">Beli paket {pkg.name}</Link></div>}
        </div>
        <div className="flex min-w-0 flex-col gap-7" style={gold}>
          <div>
            <p id="h-paket" className="font-semibold">Ukuran paket</p>
            <div role="group" aria-labelledby="h-paket" className="seg mt-3 flex flex-wrap gap-1 rounded-xl bg-surface p-1">
              {packages.map((p) => <button key={p.id} type="button" aria-pressed={p.id === pkg.id} onClick={() => setPkg(p.id)} className={`${chip} flex-1 basis-[30%]`}>{tok(p.tokenQuota)}{packages.some((x) => x !== p && x.tokenQuota === p.tokenQuota) && ` (${p.name})`}</button>)}
            </div>
          </div>
          <div>
            <p id="h-model" className="font-semibold">Model</p>
            <div role="group" aria-labelledby="h-model" className="seg mt-3 grid grid-cols-2 gap-1 rounded-xl bg-surface p-1">
              {known.map((m) => <button key={m.model} type="button" aria-pressed={m.model === model.model} onClick={() => setModel(m.model)} className={`${chip} h-auto min-h-11 py-2 text-left leading-tight`}>{modelName(m)}</button>)}
            </div>
            {models.length > known.length && (
              <select aria-label="Model lain" className={`${field} mt-2`} value={listed ? "" : model.model} onChange={(e) => e.target.value && setModel(e.target.value)}>
                <option value="">Model lain ({models.length - known.length})</option>
                {models.filter((m) => !known.includes(m)).map((m) => <option key={m.model} value={m.model}>{modelName(m)}</option>)}
              </select>
            )}
          </div>
        </div>
      </div>
      {stock && (
        <div className="grid items-center gap-x-8 gap-y-3 border-t border-border-subtle bg-surface px-6 py-5 text-sm sm:px-10 md:grid-cols-[auto_1fr]">
          <p><span className="text-text-muted">Persediaan bulan ini</span> <b className="tabular-nums">±{tok(rough(stock.tokens))} token paket</b></p>
          {stock.share !== null && <Meter left={stock.share} total={1} label="Sisa persediaan bulan ini" />}
        </div>
      )}
    </section>
  );
}

function Pricing({ packages, topupOpen, min }) {
  const terms = new Set(packages.map((p) => packageTerms(p))); // said once when it is the same for all
  const biggest = Math.max(...packages.filter((p) => p.kind === "text").map((p) => p.tokenQuota));
  return (
    <section id="harga" className={`${wrap} pt-24 lg:pt-32`}>
      <div className="reveal flex flex-wrap items-end justify-between gap-x-12 gap-y-4">
        <h2 className={title}>{packages.length ? "Pilih ukurannya" : "Bayar dari saldo"}</h2>
        {packages.length > 0 && <p className="max-w-md text-text-muted">Token paket berlaku untuk model bertanda Paket. Model yang lebih mahal memotong lebih banyak.{terms.size === 1 && ` ${[...terms][0]}.`}</p>}
      </div>
      {packages.length > 0 && (
        <ul className="mt-10 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-[repeat(auto-fit,minmax(13.5rem,1fr))]">
          {packages.map((p) => {
            const [amount, ...unit] = tok(p.tokenQuota).split(" ");
            return (
              <li key={p.id} className={`${panel} reveal rounded-3xl max-lg:last:odd:col-span-2`}>
                <Link href={`/beli?paket=${p.id}`} className="lift group flex h-full flex-col rounded-3xl border border-transparent bg-surface p-4 sm:p-6">
                  <span className="text-sm font-semibold text-text-muted">{p.name}</span>
                  <span className="readout mt-4 text-5xl leading-none sm:text-6xl">{amount}</span><span className="mt-1 text-sm font-semibold sm:text-base">{unit.join(" ")} {p.kind === "text" ? "token paket" : noun(p.kind)}</span>
                  {p.kind === "text" && <Meter left={p.tokenQuota} total={biggest} label={`Ukuran dibanding paket terbesar, ${p.name}`} className="mt-5" thin />}
                  <span className="mt-6 text-xl font-bold tabular-nums sm:text-2xl">{rp(p.priceIdr)}</span>
                  <span className="text-sm text-text-muted">{unitPrice(p)}</span>
                  {terms.size > 1 && <span className="mt-1 text-sm text-text-muted">{packageTerms(p)}</span>}
                  <span className="mt-auto pt-6"><span className="flex h-11 items-center justify-center rounded-lg bg-surface-2 text-sm font-semibold transition-colors group-hover:bg-primary group-hover:text-on-primary">Pilih<span className="sr-only"> paket {p.name}</span></span></span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {topupOpen && (
        <div className={`${panel} reveal mt-3 flex flex-wrap items-center gap-x-10 gap-y-5 rounded-3xl p-6 sm:p-8`}>
          <div className="min-w-0 flex-1 basis-72"><h3 className="text-2xl">{packages.length ? "Atau isi saldo" : "Isi saldo"}, mulai {rp(min)}</h3><p className="mt-1 max-w-xl text-text-muted">Berlaku untuk semua model dan tidak kedaluwarsa. Dipotong setelah setiap permintaan, sesuai harga model.</p></div>
          <Link href={`/beli?saldo=${min}`} className={pick}>Isi saldo</Link>
        </div>
      )}
    </section>
  );
}

/** Who made the models; a name opens that maker's prices below. */
function Brands({ prices, stock, onPick }) {
  const list = brands(prices);
  if (!list.length) return null;
  return (
    <section className={`${wrap} pt-24 lg:pt-32`}>
      <h2 className={`${title} reveal max-w-4xl`}>{prices.length} model lewat satu kunci API</h2>
      <ul className="reveal mt-8 flex flex-wrap gap-x-7 gap-y-1 sm:gap-x-9">
        {list.map(([name, n]) => (
          <li key={name}><a href="#model" onClick={() => onPick(name)} className="group wide inline-flex min-h-11 items-center gap-1.5 text-2xl text-text-muted hover:text-text-main sm:text-4xl">
            <span className="bg-[linear-gradient(var(--color-primary),var(--color-primary))] bg-[length:0%_35%] bg-[position:0_85%] bg-no-repeat transition-[background-size] duration-300 group-hover:bg-[length:100%_35%]">{name}</span><span className="text-sm font-semibold tabular-nums">{n}<span className="sr-only"> model</span></span>
          </a></li>
        ))}
      </ul>
      {stock && <details className="mt-6 text-sm"><summary className="inline-flex h-11 items-center gap-1 font-semibold">{stock.models.length} model yang bisa dibayar dengan paket<Icon name="expand_more" /></summary><p className="max-w-4xl pb-2 leading-relaxed text-text-muted">{stock.models.join(", ")}</p></details>}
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
    <section id="pakai" className="ink mt-24 lg:mt-32">
      <div className={`${wrap} grid gap-x-16 gap-y-12 py-20 lg:grid-cols-[1fr_1.2fr] lg:py-28`}>
        <div>
          <h2 className={`${title} reveal`}>Dari daftar sampai jalan</h2>
          <ol className="mt-10 flex flex-col gap-9">
            {steps.map(([name, text], i) => (
              <li key={name} className="relative flex gap-5">{i < steps.length - 1 && <span aria-hidden="true" className="cable absolute -bottom-9 left-[1.1875rem] top-10 w-0.5 bg-primary" />}<span aria-hidden="true" className="readout grid size-10 shrink-0 place-items-center rounded-full bg-primary text-on-primary">{i + 1}</span><div className="pt-1.5"><p className="text-lg font-semibold">{name}</p><p className="mt-0.5 text-text-muted">{text}</p></div></li>
            ))}
          </ol>
          <Link href={href} className="mt-10 inline-flex h-12 items-center rounded-xl bg-primary px-7 font-semibold text-on-primary hover:bg-primary-hover">{user ? "Lanjutkan" : "Buat akun"}</Link>
        </div>
        <div className="reveal min-w-0 self-center rounded-3xl border border-border bg-surface" style={{ "--seg": "var(--color-surface-3)", "--seg-text": "var(--color-text-main)" }}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-3">
            <div role="group" aria-label="Contoh kode" className="seg flex">{samples.map(([t]) => (
              <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)} className="h-10 rounded-lg px-4 text-sm font-medium text-text-muted hover:text-text-main">{t}</button>
            ))}</div>
            <Copy text={code} />
          </div>
          <pre key={tab} tabIndex={0} aria-label={`Contoh ${tab}`} className="rise min-h-60 overflow-x-auto p-6 font-mono text-[13px] leading-relaxed"><code>{code}</code></pre>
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
    <section id="tanya" className={`${wrap} grid gap-12 py-24 lg:grid-cols-[1fr_1.5fr] lg:py-32`}>
      <div><h2 className={`${title} reveal`}>Tanya jawab</h2><Art name="colok" size={420} className="mt-8 hidden max-w-xs lg:block" /></div>
      <div className="divide-y divide-border border-y border-border">
        {items.map(([q, a], i) => (
          <details key={q} className="group" open={i === 0}>
            <summary className="flex min-h-16 items-center justify-between gap-4 py-4 text-lg font-semibold">{q}<Icon name="add" className="group-open:rotate-45" /></summary>
            <p className="max-w-prose pb-5 leading-relaxed text-text-muted">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
