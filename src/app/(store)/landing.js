"use client";

import { useState } from "react";
import Link from "next/link";
import { modelName, modelTokens, packRates, usableModels } from "@/lib/store/catalog";
import Catalog, { brands, flagships, kindsOf, Mark, packable, packageTerms, times, TokenList } from "./catalog";
import { textSamples } from "./samples";
import { amount, Art, Copy, Count, field, Icon, Meter, Notice, panel, rp, StoreFooter, StoreHeader, KIND, tok, unitPrice } from "./ui";

const LINKS = [["#model", "Model"], ["#harga", "Harga"], ["#pakai", "Cara pakai"], ["#tanya", "Tanya jawab"]];
const wrap = "mx-auto max-w-7xl px-4 sm:px-6";
const gap = "pt-24 lg:pt-32";
const title = "text-3xl sm:text-4xl";
const yellow = "inline-flex h-12 items-center justify-center rounded-lg bg-primary px-6 font-semibold text-on-primary hover:bg-primary-hover";
const plain = "inline-flex h-12 items-center justify-center rounded-lg border border-border bg-surface px-6 font-semibold hover:bg-surface-2";
/** Two significant digits: the figure is an estimate and should read like one. */
const rough = (n) => { const step = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1); return Math.floor(n / step) * step; };
/** The model the page opens with. */
const example = (models) => { const known = flagships(models); return known[1] || known[0] || models[0]; };

export default function Landing({ packages, prices, topupOpen, user, config, origin, stock }) {
  const [focus, setFocus] = useState({ brand: "", q: "", n: 0 }); // `n` makes the same choice count twice
  const onSale = packages.filter((p) => p.usable && p.maxQty > 0);
  const canBuy = config.open && config.canPay && (topupOpen || onSale.length > 0);
  const textPackages = onSale.filter((p) => p.kind === "text" && usableModels(prices, p).some((m) => !m.isFree));
  const show = (pick) => {
    setFocus((f) => ({ brand: "", q: "", ...pick, n: f.n + 1 }));
    document.getElementById("model")?.scrollIntoView();
  };
  const start = canBuy ? ["/beli", "Beli token"] : user ? ["/akun", "Buka akun"] : ["/daftar", "Buat akun"];
  return (
    <div className="landing">
      <StoreHeader name={config.storeName} user={user} links={LINKS.filter(([id]) => id !== "#harga" || canBuy)} onSearch={(q) => show({ q })} />
      <main id="isi">
        <div className={`${wrap} grid gap-x-16 gap-y-12 pb-12 pt-10 lg:grid-cols-[1fr_1.05fr] lg:items-center lg:py-10`}>
          <Hero prices={prices} start={start} min={topupOpen ? config.minTopupIdr : 0} />
          <Estimate packages={textPackages} prices={prices} stock={stock} canBuy={canBuy} />
        </div>
        <Makers prices={prices} onPick={(brand) => show({ brand })} />

        <div id={canBuy ? undefined : "harga"} className={`${wrap} flex scroll-mt-20 flex-col gap-3 empty:hidden [&>*]:mt-6`}>
          {config.announcement && <Notice tone="info">{config.announcement}</Notice>}
          {!canBuy && <Notice tone="info">{config.open ? "Pembelian belum dibuka. Kamu sudah bisa membuat akun." : "Pembelian sedang ditutup."}</Notice>}
        </div>

        <Catalog key={focus.n} startBrand={focus.brand} startQuery={focus.q} prices={prices} freeDaily={config.freeDailyRequests} className={`${wrap} pt-20 lg:pt-24`} />
        {canBuy && <Pricing packages={onSale} prices={prices} topupOpen={topupOpen} min={config.minTopupIdr} />}
        {textPackages.length > 0 && <Remaining pkg={textPackages[0]} prices={prices} user={user} />}
        <Start origin={origin} model={example(prices.filter((p) => p.kind === "text" && packable(p)))?.model || prices.find((p) => p.kind === "text")?.model || "NAMA_MODEL"} autoPay={config.autoPay} user={user} />
        <Questions autoPay={config.autoPay} />
        <Closing start={start} count={prices.length} />
      </main>
      <StoreFooter name={config.storeName} contact={config.contact} />
    </div>
  );
}

function Hero({ prices, start, min }) {
  const sold = kindsOf(prices).map((k) => KIND[k].toLowerCase());
  const makers = brands(prices).filter(([name]) => name !== "Lainnya").length;
  const facts = [
    prices.length > 0 && [prices.length, "model"],
    makers > 0 && [makers, "pembuat model"],
    min > 0 && [min, "isi saldo terkecil", rp],
  ].filter(Boolean);
  return (
    <div>
      <h1 className="rise text-[clamp(3rem,6.2vw,5.25rem)] leading-[.98]">Token AI, prabayar.</h1>
      <p className="rise mt-6 max-w-lg text-lg leading-relaxed text-text-muted [animation-delay:.06s]">
        Seperti token listrik: isi dulu, pakai lewat satu kunci API, berhenti saat habis. Tidak ada tagihan di akhir bulan.
        {sold.length > 1 && ` Tersedia model ${new Intl.ListFormat("id-ID").format(sold)}.`}
      </p>
      <div className="rise mt-8 flex flex-wrap gap-3 [animation-delay:.12s]"><Link href={start[0]} className={yellow}>{start[1]}</Link><a href="#model" className={plain}>Lihat model</a></div>
      <dl className="rise mt-10 flex flex-wrap gap-x-10 gap-y-4 [animation-delay:.18s]">
        {facts.map(([value, label, format]) => <div key={label} className="flex flex-col-reverse"><dt className="text-sm text-text-muted">{label}</dt><dd className="readout text-2xl"><Count value={value} format={format} from={0} /></dd></div>)}
      </dl>
    </div>
  );
}

const chip = "flex h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium text-text-muted tabular-nums hover:text-text-main";
const SHORT_LIST = 6;

/** Try it: how many tokens of which model a package comes to. */
function Estimate({ packages, prices, stock, canBuy }) {
  const [pkgId, setPkg] = useState(packages[0]?.id);
  const pkg = packages.find((p) => p.id === pkgId) || packages[0];
  const models = pkg ? usableModels(prices, pkg).filter((m) => !m.isFree) : [];
  const known = flagships(models).slice(0, SHORT_LIST);
  const [wanted, setModel] = useState("");
  const model = models.find((m) => m.model === wanted) || example(models);
  if (!model) return <Art name="hero" size={560} eager className="rise mx-auto w-[min(80%,28rem)]" />;
  const [input, output] = packRates(model).map(times);
  const listed = known.some((m) => m.model === model.model);
  return (
    <section id="hitung" aria-label="Hitung token" className={`${panel} rise overflow-hidden rounded-2xl [animation-delay:.12s]`}>
      <div className="bg-primary p-5 text-on-primary sm:px-7 sm:py-5">
        <h2 className="label text-sm">{rp(pkg.priceIdr)} dapat kira-kira</h2>
        <p aria-live="polite" className="mt-1">
          <span className="readout block whitespace-nowrap text-[clamp(3rem,7vw,5rem)] leading-none"><Count value={modelTokens(model, pkg.tokenQuota)} /></span>
          <span className="mt-3 flex items-center gap-2 text-lg font-semibold"><Mark model={model} className="size-7 border-transparent" />token {modelName(model)}</span>
        </p>
      </div>
      <div className="flex flex-col gap-4 p-5 sm:px-7">
        <div>
          <p id="h-paket" className="text-sm font-semibold">Ukuran paket</p>
          <div role="group" aria-labelledby="h-paket" className="seg mt-2 flex flex-wrap gap-1 rounded-xl bg-surface-2 p-1">
            {packages.map((p) => <button key={p.id} type="button" aria-pressed={p.id === pkg.id} onClick={() => setPkg(p.id)} className={`${chip} flex-1 basis-[28%] justify-center whitespace-nowrap sm:basis-0`}>{tok(p.tokenQuota)}{packages.some((x) => x !== p && x.tokenQuota === p.tokenQuota) && ` (${p.name})`}</button>)}
          </div>
        </div>
        <div>
          <p id="h-model" className="text-sm font-semibold">Model</p>
          <div role="group" aria-labelledby="h-model" className="seg mt-2 grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1 sm:grid-cols-3">
            {known.map((m) => <button key={m.model} type="button" aria-pressed={m.model === model.model} onClick={() => setModel(m.model)} className={`${chip} h-auto min-h-10 py-1.5 text-left leading-tight`}><Mark model={m} className="size-6 rounded-md" />{modelName(m)}</button>)}
          </div>
          {models.length > known.length && (
            <select aria-label="Model lain" className={`${field} mt-2`} value={listed ? "" : model.model} onChange={(e) => e.target.value && setModel(e.target.value)}>
              <option value="">Model lain ({models.length - known.length})</option>
              {models.filter((m) => !known.includes(m)).map((m) => <option key={m.model} value={m.model}>{modelName(m)}</option>)}
            </select>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-4 border-t border-border-subtle pt-4">
          <p className="min-w-0 flex-1 basis-60 text-xs leading-relaxed text-text-muted">Memotong {input} token paket per token input dan {output} per token output. Perkiraan dengan 3 token input per 1 token output.</p>
          {canBuy && <Link href={`/beli?paket=${pkg.id}`} className={plain}>Beli paket {pkg.name}</Link>}
        </div>
      </div>
      {stock && (
        <div className="grid items-center gap-x-6 gap-y-2 border-t border-border-subtle bg-surface-2 px-5 py-3 text-sm sm:px-7 md:grid-cols-[auto_1fr]">
          <p><span className="text-text-muted">Persediaan bulan ini</span> <b className="tabular-nums">±{tok(rough(stock.tokens))} token paket</b></p>
          {stock.share !== null && <Meter left={stock.share} total={1} label="Sisa persediaan bulan ini" thin />}
        </div>
      )}
    </section>
  );
}

const MAKERS = 14;
/** Who made the models; a name opens that maker's prices below. */
function Makers({ prices, onPick }) {
  const list = brands(prices).filter(([name]) => name !== "Lainnya").sort((a, b) => b[1] - a[1]);
  if (!list.length) return null;
  return (
    <section aria-label="Pembuat model" className="border-y border-border">
      <ul className={`${wrap} relative flex gap-x-1 overflow-x-auto py-3 lg:flex-wrap`}>
        {list.slice(0, MAKERS).map(([name, n]) => (
          <li key={name}><button type="button" onClick={() => onPick(name)} className="flex h-11 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 text-sm font-medium hover:bg-surface-2"><Mark brand={name} className="size-7" />{name}<span className="tabular-nums text-text-muted">{n}<span className="sr-only"> model</span></span></button></li>
        ))}
        {list.length > MAKERS && <li><button type="button" onClick={() => onPick("")} className="flex h-11 items-center whitespace-nowrap rounded-lg px-2.5 text-sm text-text-muted hover:bg-surface-2 hover:text-text-main">+{list.length - MAKERS} lainnya</button></li>}
      </ul>
    </section>
  );
}

const cell = "px-2 py-4 sm:px-3 text-right tabular-nums";
/** Every package on one table, with what it comes to for a dear, a middling and a cheap model. */
function Pricing({ packages, prices, topupOpen, min }) {
  const terms = new Set(packages.map((p) => packageTerms(p))); // said once when it is the same for all
  const covered = new Map(packages.map((p) => [p.id, p.kind === "text" ? usableModels(prices, p).filter((m) => !m.isFree) : []]));
  const known = flagships([...new Set([...covered.values()].flat())]);
  const shown = [...new Set([known[0], known[1], known.at(-1)])].filter(Boolean);
  const biggest = Math.max(...packages.filter((p) => p.kind === "text").map((p) => p.tokenQuota));
  return (
    <section id="harga" className={`${wrap} ${gap}`}>
      <div className="reveal flex flex-wrap items-end justify-between gap-x-12 gap-y-3">
        <h2 className={title}>{packages.length ? "Paket token" : "Bayar dari saldo"}</h2>
        {packages.length > 0 && <p className="max-w-xl text-sm leading-relaxed text-text-muted">Berlaku untuk model bertanda Paket. Model yang lebih mahal memotong lebih banyak.{shown.length > 0 && <span className="max-lg:hidden"> Kolom model menunjukkan perkiraan token yang kamu dapat.</span>}{terms.size === 1 && ` ${[...terms][0]}.`}</p>}
      </div>
      {packages.length > 0 && (
        <div className={`${panel} reveal mt-6 overflow-hidden`}>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-text-muted">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium sm:px-6">Paket</th>
                {shown.map((m) => <th key={m.model} scope="col" className="hidden px-3 py-3 font-medium lg:table-cell"><span className="flex items-center justify-end gap-2"><Mark model={m} className="size-6 rounded-md" />{modelName(m)}</span></th>)}
                <th scope="col" className="px-3 py-3 text-right font-medium">Harga</th>
                <th scope="col" className="py-3 pl-1 pr-4 sm:pr-6"><span className="sr-only">Beli</span></th>
              </tr>
            </thead>
            <tbody>
              {packages.map((p) => (
                <tr key={p.id} className="border-b border-border-subtle last:border-0 hover:bg-surface-2">
                  <th scope="row" className="px-4 py-4 font-normal sm:px-6">
                    <span className="block text-text-muted">{p.name}</span><span className="block whitespace-nowrap"><span className="readout text-xl sm:text-2xl">{p.kind === "text" ? tok(p.tokenQuota) : amount(p.kind, p.tokenQuota)}</span>{p.kind === "text" && <span className="text-xs text-text-muted max-sm:block"> token paket</span>}</span>
                    {p.kind === "text" && <Meter left={p.tokenQuota} total={biggest} label={`Ukuran dibanding paket terbesar, ${p.name}`} className="mt-2 max-w-48" thin />}
                    {terms.size > 1 && <span className="mt-1 block text-xs text-text-muted">{packageTerms(p)}</span>}
                  </th>
                  {shown.map((m) => <td key={m.model} className={`${cell} hidden lg:table-cell`}>{covered.get(p.id).includes(m) && `±${tok(modelTokens(m, p.tokenQuota))}`}</td>)}
                  <td className={cell}><span className="block text-base font-semibold sm:text-lg">{rp(p.priceIdr)}</span><span className="block text-xs text-text-muted">{unitPrice(p)}</span></td>
                  <td className="w-0 py-4 pl-1 pr-4 sm:pr-6"><Link href={`/beli?paket=${p.id}`} className="inline-flex h-11 items-center rounded-lg border border-border bg-surface px-4 font-semibold hover:border-primary hover:bg-primary hover:text-on-primary sm:px-6">Pilih<span className="sr-only"> paket {p.name}</span></Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {topupOpen && (
        <div className={`${panel} reveal mt-4 flex flex-wrap items-center gap-x-10 gap-y-4 p-4 sm:p-6`}>
          <div className="min-w-0 flex-1 basis-72"><h3 className="text-lg">{packages.length ? "Atau isi saldo" : "Isi saldo"}, mulai {rp(min)}</h3><p className="mt-1 max-w-xl text-sm text-text-muted">Berlaku untuk semua model dan tidak kedaluwarsa. Dipotong setelah setiap permintaan, sesuai harga model.</p></div>
          <Link href={`/beli?saldo=${min}`} className={plain}>Isi saldo</Link>
        </div>
      )}
    </section>
  );
}

const USED = 0.4;
/** What the account shows, worked out from today's rates for a package that is partly used. */
function Remaining({ pkg, prices, user }) {
  const left = Math.round(pkg.tokenQuota * (1 - USED));
  const models = usableModels(prices, pkg).filter((m) => !m.isFree);
  const known = flagships(models);
  const rows = (known.length ? known : models).slice(0, 5).map((m) => [m.model, modelName(m), `Memotong ${packRates(m).map(times).join(" input, ")} output`, modelTokens(m, left)]);
  return (
    <section className={`${wrap} ${gap} grid items-center gap-x-16 gap-y-8 lg:grid-cols-[1fr_1.2fr]`}>
      <div className="reveal">
        <h2 className={title}>Tahu sisanya sebelum habis</h2>
        <p className="mt-4 max-w-md leading-relaxed text-text-muted">Akunmu menghitung sisa paket dan saldo menjadi jumlah token di tiap model. Setiap permintaan tercatat dengan model, kunci, dan potongannya.</p>
        <Link href={user ? "/akun" : "/daftar"} className="mt-5 inline-flex h-11 items-center font-semibold underline underline-offset-4">{user ? "Buka akunku" : "Buat akun"}</Link>
      </div>
      <div className={`${panel} reveal`}>
        <p className="flex justify-between gap-4 border-b border-border px-4 py-3 text-sm sm:px-6"><span className="font-semibold">Paket {pkg.name}</span><span className="text-text-muted">Contoh, {USED * 100}% terpakai</span></p>
        <div className="px-4 py-5 sm:px-6">
          <p className="text-sm text-text-muted">Token paket tersisa</p>
          <p className="mt-1"><span className="readout text-3xl">{tok(left)}</span> <span className="text-sm text-text-muted">dari {tok(pkg.tokenQuota)}</span></p>
          <Meter left={left} total={pkg.tokenQuota} label="Contoh token paket tersisa" className="mb-3 mt-4" />
          <TokenList rows={rows} className="[&>li:last-child]:border-0" />
        </div>
      </div>
    </section>
  );
}

function Start({ origin, model, autoPay, user }) {
  const samples = textSamples(origin, model);
  const [tab, setTab] = useState(samples[0][0]);
  const code = samples.find(([t]) => t === tab)[1];
  const steps = [
    ["Daftar dan verifikasi email", "Buka tautan yang kami kirim ke emailmu."],
    ["Pilih paket atau isi saldo", autoPay ? "Bayar dengan QRIS. Aktif otomatis setelah pembayaran masuk." : "Aktif setelah pembayaranmu diperiksa."],
    ["Buat kunci API dan pasang", "Ganti alamat, kunci, dan nama model di aplikasimu."],
  ];
  return (
    <section id="pakai" className={`${wrap} ${gap} grid items-center gap-x-16 gap-y-10 lg:grid-cols-[1.2fr_1fr]`}>
      <div className="ink reveal min-w-0 rounded-xl max-lg:order-last" style={{ "--seg": "var(--color-surface-3)", "--seg-text": "var(--color-text-main)" }}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-2.5">
          <div role="group" aria-label="Contoh kode" className="seg flex">{samples.map(([t]) => (
            <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)} className="h-10 rounded-lg px-3.5 text-sm font-medium text-text-muted hover:text-text-main">{t}</button>
          ))}</div>
          <Copy text={code} />
        </div>
        <pre key={tab} tabIndex={0} aria-label={`Contoh ${tab}`} className="rise min-h-64 overflow-x-auto p-5 font-mono text-[13px] leading-relaxed"><code>{code}</code></pre>
      </div>
      <div>
        <h2 className={`${title} reveal`}>Dari daftar sampai jalan</h2>
        <ol className="mt-8 flex flex-col gap-7">
          {steps.map(([name, text], i) => (
            <li key={name} className="relative flex gap-4">{i < steps.length - 1 && <span aria-hidden="true" className="cable absolute -bottom-7 left-4 top-8 w-px bg-text-main" />}<span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg bg-text-main text-sm font-semibold text-bg">{i + 1}</span><div className="pt-1"><p className="font-semibold">{name}</p><p className="mt-0.5 text-sm text-text-muted">{text}</p></div></li>
          ))}
        </ol>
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
    <section id="tanya" className={`${wrap} ${gap} grid gap-x-16 gap-y-8 lg:grid-cols-[1fr_1.8fr]`}>
      <h2 className={`${title} reveal`}>Tanya jawab</h2>
      <div className="divide-y divide-border border-y border-border">
        {items.map(([q, a], i) => (
          <details key={q} className="group" open={i === 0}>
            <summary className="flex min-h-14 items-center justify-between gap-4 py-3 font-semibold">{q}<Icon name="add" className="group-open:rotate-45" /></summary>
            <p className="max-w-prose pb-5 text-sm leading-relaxed text-text-muted">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function Closing({ start, count }) {
  return (
    <section className={`${wrap} py-24 lg:py-32`}>
      <div className="ink reveal grid items-center gap-x-10 overflow-hidden rounded-2xl px-6 pt-10 sm:px-12 md:grid-cols-[1.3fr_1fr] md:pt-0">
        <div className="md:py-14">
          <h2 className={title}>Isi sekali, coba {count || "banyak"} model</h2>
          <p className="mt-3 max-w-md text-text-muted">Satu alamat dan satu kunci. Ganti model cukup dengan mengganti namanya.</p>
          <div className="mt-7 flex flex-wrap gap-3"><Link href={start[0]} className={yellow}>{start[1]}</Link><a href="#model" className={plain}>Lihat harga model</a></div>
        </div>
        <Art name="hero" size={420} className="mx-auto w-64 max-md:-mb-10 max-md:mt-4 md:w-full md:max-w-sm" />
      </div>
    </section>
  );
}
