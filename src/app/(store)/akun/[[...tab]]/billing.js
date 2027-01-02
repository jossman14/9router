"use client";

import { useEffect, useEffectEvent, useState } from "react";
import Link from "next/link";
import Button from "@/shared/components/Button";
import { cn } from "@/shared/utils/cn";
import { modelName, tokensLeft } from "@/lib/store/catalog";
import { TokenList } from "../../catalog";
import { amount as amountOf, api, Copy, Count, Empty, field, Field, Icon, KIND, Loading, LoadError, Meter, Notice, panel, rp, rpMicro, tok, useAction, useApi, when } from "../../ui";
import { Bars, lastDays } from "./bars";

const linkBtn = "inline-flex h-11 items-center rounded-lg bg-primary px-5 text-sm font-semibold text-on-primary hover:bg-primary-hover";
const lineBtn = "inline-flex h-11 items-center rounded-lg border border-border px-5 text-sm font-semibold hover:bg-surface-2";
const textBtn = "inline-flex h-11 items-center rounded-lg px-3 text-sm font-semibold hover:bg-surface-2";
const CHECK_MS = 5000;

/** Tokens left and bought across the running text packages. */
export const textLeft = (subs) => subs.filter((s) => s.usable && s.kind === "text")
  .reduce((n, s) => ({ left: n.left + s.tokenQuota - s.tokensUsed, total: n.total + s.tokenQuota }), { left: 0, total: 0 });

export function Overview({ me }) {
  const usage = useApi("store/usage?days=7");
  const { left, total } = textLeft(me.subs);
  const balance = me.user.balanceMicro;
  const fresh = !me.subs.length && balance <= 0;
  const days = lastDays(usage.data?.days || [], 7);
  const perDay = days.reduce((n, d) => n + (d.packageTokens || 0), 0) / 7;
  const steps = [
    me.config.mail && ["Verifikasi email", me.user.emailVerified, null],
    ["Beli paket atau isi saldo", me.subs.length > 0 || balance !== 0, "/beli"],
    ["Buat kunci API", me.keyCount > 0, "/akun/kunci"],
    ["Kirim permintaan pertama", !!usage.data?.recent.length, "/akun/panduan"],
  ].filter(Boolean);
  const next = steps.find(([, done]) => !done);
  const running = me.subs.filter((s) => s.usable);
  const ended = me.subs.filter((s) => !s.usable);

  const done = steps.filter(([, ok]) => ok).length;

  return (
    <div className="flex flex-col gap-8">
      {me.pendingOrders > 0 && <Notice tone="info">{me.pendingOrders} pesanan belum dibayar. <Link className="font-semibold underline" href="/akun/pesanan">Lanjutkan pembayaran</Link></Notice>}
      {next && usage.data && (
        <section className={`${panel} overflow-hidden`}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 border-b border-border px-4 py-4 sm:px-6"><h2 className="text-lg">{fresh ? "Mulai dalam beberapa langkah" : "Tinggal sedikit lagi"}</h2><p className="text-sm tabular-nums text-text-muted">{done} dari {steps.length} selesai</p></div>
          <ol className="divide-y divide-border-subtle lg:grid lg:auto-cols-fr lg:grid-flow-col lg:divide-x lg:divide-y-0">
            {steps.map((s, i) => (
              <li key={s[0]} className="flex items-center gap-3 p-4 text-sm sm:px-6 lg:flex-col lg:items-start lg:py-6">
                <span aria-hidden="true" className={cn("grid size-8 shrink-0 place-items-center rounded-lg font-semibold", s[1] ? "bg-text-main text-bg" : s === next ? "bg-primary text-on-primary" : "border border-border text-text-muted")}>{s[1] ? <Icon name="check" className="pop" /> : i + 1}</span>
                <span className={cn("mr-auto", s === next ? "font-semibold" : "text-text-muted")}>{s[0]}<span className="sr-only">{s[1] ? ", selesai" : ", belum"}</span></span>
                {s === next && s[2] && <Link href={s[2]} className={cn(linkBtn, "lg:mt-2")}>Lanjut</Link>}
              </li>
            ))}
          </ol>
        </section>
      )}

      {!fresh && (
        <section aria-label="Sisa dan pemakaian" className={cn(panel, "grid divide-y divide-border lg:divide-x lg:divide-y-0", total > 0 ? "lg:grid-cols-[1.4fr_1fr_1fr]" : "lg:grid-cols-2")}>
          {total > 0 && (
            <div className="flex flex-col p-5 sm:p-6">
              <h2 className="label text-sm text-text-muted">Token paket tersisa</h2>
              <p className="readout mt-1 text-4xl sm:text-5xl"><Count value={left} from={0} /></p>
              <Meter left={left} total={total} label="Token paket tersisa" className="mt-5" />
              <p className="mt-3 text-sm text-text-muted">Dari {tok(total)}.{perDay > 0 && ` Cukup sekitar ${Math.max(1, Math.round(left / perDay)).toLocaleString("id-ID")} hari dengan pemakaian seminggu terakhir.`}</p>
            </div>
          )}
          <div className="flex flex-col p-5 sm:p-6">
            <h2 className="label text-sm text-text-muted">Saldo</h2>
            <p className="readout mt-1 text-3xl"><Count value={balance} format={rpMicro} from={0} /></p>
            <p className="mt-2 text-sm text-text-muted">Untuk semua model, tidak kedaluwarsa.</p>
            <div className="mt-auto flex flex-wrap gap-2 pt-5"><Link href="/beli?saldo=50000" className={lineBtn}>Isi saldo</Link><Link href="/akun/saldo" className={textBtn}>Riwayat</Link></div>
          </div>
          <div className="flex flex-col p-5 sm:p-6">
            <h2 className="label text-sm text-text-muted">Terpakai 7 hari terakhir</h2>
            <p className="readout mt-1 text-3xl">{usage.data ? <Count value={usage.data.totals.tokens} from={0} /> : "…"}</p>
            <p className="mt-2 text-sm text-text-muted">{usage.data ? `${usage.data.totals.requests.toLocaleString("id-ID")} permintaan` : usage.error ? "Belum bisa dimuat" : "Memuat"}</p>
            <div className="mt-auto flex flex-wrap gap-2 pt-5"><Link href="/akun/pemakaian" className={lineBtn}>Rincian</Link></div>
          </div>
        </section>
      )}

      {!fresh && (
        <div className="grid items-start gap-x-6 gap-y-8 xl:grid-cols-[1.25fr_1fr] [&>:only-child]:col-span-full">
          <LeftPerModel me={me} used={usage.data?.models || []} />
          <div className="flex min-w-0 flex-col gap-8">
            <section>
              <h2 className="text-lg">Paket saya</h2>
              {running.length ? <ul className="mt-3 grid gap-3">{running.map((s) => <Sub key={s.id} sub={s} />)}</ul>
                : <div className={`${panel} mt-3 p-5 text-sm`}><p className="font-semibold">Belum ada paket aktif</p><p className="mt-1 text-text-muted">Tanpa paket, permintaan memakai saldo.</p><Link className={cn(lineBtn, "mt-4")} href="/beli">Lihat paket</Link></div>}
              {ended.length > 0 && (
                <details className="mt-2"><summary className="flex h-11 items-center gap-1 text-sm font-semibold"><Icon name="expand_more" />Paket yang sudah selesai ({ended.length})</summary>
                  <ul className="mt-2 flex flex-col gap-1 text-sm text-text-muted">{ended.map((s) => <li key={s.id}>{s.name}, {s.tokensUsed >= s.tokenQuota ? "habis terpakai" : `berakhir ${when(s.expiresAt)}`}</li>)}</ul>
                </details>
              )}
            </section>
            <section>
              <h2 className="text-lg">Token per hari</h2>
              {usage.data ? <Bars days={days} className="mt-3" /> : usage.error ? <LoadError error={usage.error} reload={usage.reload} /> : <Loading what="pemakaian" />}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

const FEW = 10;
/** What is left, counted in tokens of each model. The models used lately come first. */
function LeftPerModel({ me, used }) {
  const { data, error, reload } = useApi("store/info");
  const [all, setAll] = useState(false);
  if (!data) return error ? <LoadError error={error} reload={reload} /> : <Loading what="sisa token per model" />;
  const order = used.map((m) => m.key);
  const rank = (id) => (order.includes(id) ? order.indexOf(id) : order.length);
  const rows = data.prices.filter((p) => p.kind === "text" && !p.isFree)
    .map((p) => ({ ...p, ...tokensLeft(p, me.subs, me.user.balanceMicro / 1e6) }))
    .filter((p) => p.pack + p.balance > 0)
    .sort((a, b) => rank(a.model) - rank(b.model) || b.pack + b.balance - a.pack - a.balance)
    .map((p) => [p.model, modelName(p), p.pack && p.balance ? `${tok(p.pack)} dari paket, ${tok(p.balance)} dari saldo` : p.pack ? "Dari paket" : "Dari saldo", p.pack + p.balance]);
  if (!rows.length) return null;
  const weekly = me.subs.some((s) => s.usable && s.kind === "text" && s.weeklyQuota > 0);
  return (
    <section className="min-w-0">
      <h2 className="text-lg">Sisa token per model</h2>
      <p className="mt-1 max-w-prose text-sm leading-relaxed text-text-muted">Perkiraan kalau sisa{weekly ? " jatah minggu ini" : ""} dipakai di satu model saja, dengan 3 token input per 1 token output. Memakai satu model juga mengurangi sisa model lain. <Link className="font-semibold text-text-main underline underline-offset-4" href="/akun/katalog">Lihat potongan tiap model</Link></p>
      <div className={`${panel} mt-3 px-4 py-1.5 sm:px-5`}><TokenList rows={all ? rows : rows.slice(0, FEW)} className="[&>li:last-child]:border-0" /></div>
      {!all && rows.length > FEW && <button type="button" onClick={() => setAll(true)} className="mt-3 h-11 rounded-lg border border-border px-5 text-sm font-semibold hover:bg-surface-2">Lihat semua {rows.length} model</button>}
    </section>
  );
}

function Sub({ sub: s }) {
  const left = s.tokenQuota - s.tokensUsed;
  const weekLeft = Math.min(left, s.weeklyQuota - s.weekUsed);
  return (
    <li className={`${panel} p-5`}>
      <div className="flex items-baseline justify-between gap-3"><h3>{s.name}</h3><span className="text-sm text-text-muted">{KIND[s.kind]}</span></div>
      <p className="mt-3 text-sm"><span className="readout text-2xl">{amountOf(s.kind, left)}</span> <span className="text-text-muted">dari {tok(s.tokenQuota)}</span></p>
      <Meter left={left} total={s.tokenQuota} label={`Sisa ${s.name}`} className="mt-3" />
      {s.weeklyQuota > 0 && (
        <div className="mt-4 text-sm">
          <p className="flex flex-wrap justify-between gap-x-3"><span>Jatah minggu ini: <b className="tabular-nums">{amountOf(s.kind, weekLeft)}</b></span><span className="text-text-muted">Terisi lagi {when(s.weekResetsAt)}</span></p>
          <Meter left={weekLeft} total={s.weeklyQuota} label={`Jatah minggu ini ${s.name}`} className="mt-2" thin />
        </div>
      )}
      <p className="mt-4 text-sm text-text-muted">Berakhir {when(s.expiresAt)}</p>
    </li>
  );
}

const STATUS = { paid: ["Lunas", "bg-success/15 text-success"], cancelled: ["Dibatalkan", "bg-surface-2 text-text-muted"], expired: ["Kedaluwarsa", "bg-surface-2 text-text-muted"] };
const statusOf = (o) => STATUS[o.status] || (o.claimedAt ? ["Menunggu diperiksa", "bg-surface-2"] : ["Belum dibayar", "bg-primary text-on-primary"]);

export function Orders({ reloadMe }) {
  const { data, error, reload } = useApi("store/orders");
  const [paid, setPaid] = useState("");
  const refresh = () => { reload(); reloadMe(); };
  if (!data) return error ? <LoadError error={error} reload={reload} /> : <Loading what="pesanan" />;
  if (!data.orders.length) return <Empty art="kosong" title="Belum ada pesanan">Pesanan muncul di sini setelah kamu memilih paket atau mengisi saldo.<Link className={linkBtn} href="/beli">Beli token</Link></Empty>;
  const open = data.orders.filter((o) => o.status === "pending");
  const rest = data.orders.filter((o) => o.status !== "pending");
  return (
    <div className="flex flex-col gap-8">
      {paid && <div role="status"><Empty art="lunas" title="Pembayaran masuk">{paid} sudah aktif. Langkah berikutnya: pasang kuncimu di aplikasi.<Link className={linkBtn} href="/akun/kunci">Buka kunci API</Link></Empty></div>}
      {open.map((o) => (
        <section key={o.id} aria-label={`Pesanan ${o.packageName}`} className={`${panel} p-5 sm:p-6`}>
          <OrderHead order={o} />
          {!o.claimedAt && (o.gatewayId ? <AutoPay order={o} onPaid={() => { setPaid(o.packageName); refresh(); }} onDone={refresh} /> : <ManualPay order={o} payment={data.payment} onDone={refresh} />)}
        </section>
      ))}
      {rest.length > 0 && (
        <section>
          <h2 className="text-lg">Riwayat</h2>
          <ul className={`${panel} mt-4 divide-y divide-border-subtle`}>{rest.map((o) => <li key={o.id} className="p-4 sm:px-6"><OrderHead order={o} /></li>)}</ul>
        </section>
      )}
    </div>
  );
}

function OrderHead({ order: o }) {
  const [label, tone] = statusOf(o);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <div><p className="font-semibold">{o.packageName}{o.qty > 1 && ` × ${o.qty}`}</p><p className="text-sm tabular-nums text-text-muted">{rp(o.payAmount || o.amountIdr)}{o.method === "balance" && " dari saldo"}, {when(o.createdAt)}</p></div>
      <span className={cn("rounded-md px-2.5 py-1 text-sm font-semibold", tone)}>{label}</span>
    </div>
  );
}

const clock = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

/** QRIS from the payment gateway: watches for the payment while the page is open. */
function AutoPay({ order, onPaid, onDone }) {
  const { busy, error, run } = useAction();
  const [left, setLeft] = useState(order.payLeftSec);
  const check = useEffectEvent(async () => {
    const res = await api(`store/orders/${order.id}/check`, {}).catch(() => null); // the next check tries again
    if (res?.order.status === "paid") onPaid();
    else if (res && res.order.status !== "pending") onDone();
  });
  useEffect(() => {
    const end = Date.now() + order.payLeftSec * 1000;
    const tick = setInterval(() => setLeft(Math.max(0, Math.round((end - Date.now()) / 1000))), 1000);
    const poll = setInterval(() => check(), CHECK_MS);
    return () => { clearInterval(tick); clearInterval(poll); };
  }, [order.id, order.payLeftSec]);
  const qr = `/api/store/orders/${order.id}/qr`;
  const cancel = <Button size="lg" variant="ghost" loading={busy} onClick={() => run(async () => { await api(`store/orders/${order.id}/cancel`, {}); onDone(); })}>Batalkan pesanan</Button>;
  if (left === 0) {
    return (
      <div className="mt-5 flex flex-col items-start gap-3 border-t border-dashed border-border pt-5">
        <p><b>Waktu bayar habis.</b> Kalau sudah terlanjur membayar, tunggu di halaman ini; pembayaranmu masih kami periksa. Kalau belum, buat pesanan baru.</p>
        <Notice>{error}</Notice>
        <div className="flex flex-wrap gap-2"><Link href="/beli" className={linkBtn}>Buat pesanan baru</Link>{cancel}</div>
      </div>
    );
  }
  return (
    <div className="mt-5 grid gap-6 border-t border-dashed border-border pt-5 sm:grid-cols-[auto_1fr] sm:gap-8">
      {/* eslint-disable-next-line @next/next/no-img-element -- private, one-off image */}
      <img src={qr} alt="Kode QRIS untuk membayar pesanan ini" width={810} height={1110} className="mx-auto h-auto w-[300px] max-w-full" />
      <div className="flex min-w-0 flex-col items-start gap-4">
        <div>
          <p className="text-sm text-text-muted">Bayar persis</p>
          <div className="mt-1 flex flex-wrap items-center gap-3"><p className="readout text-4xl">{rp(order.payAmount)}</p><Copy text={String(order.payAmount)} label="Salin nominal" /></div>
          <p className="mt-1 max-w-sm text-sm text-text-muted">Nominalnya sengaja sedikit di bawah {rp(order.amountIdr)} supaya pembayaranmu dikenali otomatis.{order.kind === "topup" && " Saldo bertambah sebesar yang dibayar."}</p>
        </div>
        <div className="w-full max-w-sm">
          <p className="flex justify-between text-sm"><span>Sisa waktu bayar</span><b className="tabular-nums">{clock(left)}</b></p>
          <Meter left={left} total={900} label="Sisa waktu bayar" className="mt-2" thin />
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element -- static SVG; must stay outside the QRIS card */}
        <img src="/toko/metode-qris.svg" width={592} height={208} className="h-auto w-full max-w-sm" alt="Contoh aplikasi yang bisa dipakai: GoPay, OVO, DANA, ShopeePay, LinkAja, BCA mobile, Livin' by Mandiri, BRImo, wondr by BNI, BYOND by BSI, blu, Bank Jago, SeaBank, Jenius, dan CIMB Niaga." />
        <details className="text-sm"><summary className="flex h-11 cursor-pointer items-center gap-1 font-semibold"><Icon name="expand_more" />Cara bayar</summary>
          <p className="font-semibold">Kode tampil di layar lain</p>
          <ol className="mb-3 ml-5 list-decimal text-text-muted"><li>Buka aplikasi bank atau dompet digital, lalu ketuk QRIS, Scan, atau Bayar.</li><li>Arahkan kamera ke kode QR.</li><li>Cocokkan nama penerima dan nominalnya, lalu masukkan PIN.</li></ol>
          <p className="font-semibold">Membayar dari ponsel yang sama</p>
          <ol className="ml-5 list-decimal text-text-muted"><li>Tekan “Simpan gambar QRIS”.</li><li>Buka aplikasi bank atau dompet digital, pilih bayar dengan QRIS, lalu ambil gambar dari galeri.</li><li>Pastikan nominalnya {rp(order.payAmount)}, bayar, lalu kembali ke halaman ini.</li></ol>
          <p className="mt-3 font-semibold">Kalau ada kendala</p>
          <ul className="ml-5 list-disc text-text-muted"><li>Waktu bayar habis: jangan bayar kode yang lama. Buat kode baru.</li><li>Kode tidak terbaca kamera: terangkan layar dan perbesar kodenya, atau simpan gambarnya lalu buka dari galeri.</li><li>Sudah membayar, tetapi status belum berubah: tunggu beberapa menit dan jangan membayar lagi. Simpan bukti bayarnya.</li></ul></details>
        <p role="status" className="text-sm">Menunggu pembayaran. Halaman ini berubah sendiri, tidak perlu kirim bukti.</p>
        <Notice>{error}</Notice>
        <div className="flex flex-wrap gap-2"><a href={qr} download="qris.png" className="inline-flex h-11 items-center rounded-lg border border-border px-5 text-sm font-semibold hover:bg-surface-2">Simpan gambar QRIS</a>{cancel}</div>
      </div>
    </div>
  );
}

function ManualPay({ order, payment, onDone }) {
  const { busy, error, run } = useAction();
  const [note, setNote] = useState("");
  const act = (action, body = {}) => run(async () => { await api(`store/orders/${order.id}/${action}`, body); onDone(); });
  return (
    <div className="mt-5 grid gap-6 border-t border-dashed border-border pt-5 sm:grid-cols-[auto_1fr]">
      {/* eslint-disable-next-line @next/next/no-img-element -- data URL set by the seller */}
      {payment.qrisImage && <img src={payment.qrisImage} alt="Kode QRIS untuk membayar" width={220} height={220} className="h-auto w-56 rounded-lg bg-white object-contain p-2" />}
      <div className="flex min-w-0 flex-col gap-4">
        <div>
          <p className="text-sm text-text-muted">Bayar persis sebesar</p>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <p className="readout text-4xl">{rp(order.payAmount)}</p>
            <Copy text={String(order.payAmount)} label="Salin nominal" />
          </div>
          <p className="mt-1 text-sm text-text-muted">Angka terakhir dibuat unik supaya pembayaranmu mudah dikenali.</p>
        </div>
        {payment.payInstructions && <p className="whitespace-pre-wrap text-sm">{payment.payInstructions}</p>}
        <Field label="Catatan untuk penjual (opsional)"><input className={field} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Nama pengirim atau nomor referensi" /></Field>
        <Notice>{error}</Notice>
        <div className="flex flex-wrap gap-2">
          <Button size="lg" loading={busy} onClick={() => act("claim", { note })}>Saya sudah bayar</Button>
          <Button size="lg" variant="ghost" disabled={busy} onClick={() => act("cancel")}>Batalkan pesanan</Button>
        </div>
      </div>
    </div>
  );
}

const KINDS = { topup: "Isi saldo", purchase: "Beli paket", referral: "Bonus referral", code: "Tukar kode", gift: "Kirim hadiah", adjust: "Penyesuaian" };

export function Wallet({ me, reloadMe }) {
  const { data, error, reload } = useApi("store/wallet");
  const info = useApi("store/info");
  const buy = useAction();
  const redeem = useAction();
  const gift = useAction();
  const [code, setCode] = useState("");
  const [amount, setAmount] = useState("");
  const [giftCode, setGiftCode] = useState("");
  const [msg, setMsg] = useState("");
  const refresh = () => { reload(); reloadMe(); };
  const balanceIdr = me.user.balanceMicro / 1e6;
  const price = (p) => Math.round((p.priceIdr * (100 - me.discountPct)) / 100);

  return (
    <div className="flex flex-col gap-10">
      <section className={`${panel} flex flex-wrap items-end justify-between gap-6 p-5 sm:p-6`}>
        <div><h2 className="label text-sm text-text-muted">Saldo sekarang</h2><p className="readout mt-1 text-4xl sm:text-5xl"><Count value={me.user.balanceMicro} format={rpMicro} from={0} /></p></div>
        <Link href="/beli?saldo=50000" className={linkBtn}>Isi saldo</Link>
      </section>

      {info.data?.packages.some((p) => p.usable && p.maxQty > 0) && (
        <section>
          <h2 className="text-lg">Beli paket dengan saldo</h2>
          {me.discountPct > 0 && <p className="text-sm text-text-muted">Potongan pelanggan setia {me.discountPct}% sudah dihitung.</p>}
          <ul className={`${panel} mt-3 divide-y divide-border-subtle`}>
            {info.data.packages.filter((p) => p.usable && p.maxQty > 0).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 p-4">
                <span className="mr-auto">{p.name}, {amountOf(p.kind, p.tokenQuota)}, {p.durationDays} hari</span>
                <Button size="lg" variant="outline" disabled={buy.busy || balanceIdr < price(p)}
                  onClick={() => confirm(`Beli paket ${p.name} seharga ${rp(price(p))} dari saldo?`) && buy.run(async () => { await api("store/orders", { kind: "package", packageId: p.id, method: "balance" }); setMsg(`Paket ${p.name} aktif.`); refresh(); })}>
                  {balanceIdr < price(p) ? `Saldo kurang ${rp(price(p) - balanceIdr)}` : `Beli ${rp(price(p))}`}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Notice tone="success">{msg}</Notice>
      <Notice>{buy.error}</Notice>

      <div className="grid gap-8 md:grid-cols-2">
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); redeem.run(async () => {
          const r = await api("store/redeem", { code });
          setMsg(`Kode diterima: ${[r.amountIdr && rp(r.amountIdr), r.packageName && `paket ${r.packageName}`].filter(Boolean).join(" dan ")}.`);
          setCode(""); refresh();
        }); }}>
          <h2 className="text-lg">Tukar kode</h2>
          <Field label="Kode"><input className={field} required value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" /></Field>
          <Notice>{redeem.error}</Notice>
          <Button type="submit" size="lg" variant="secondary" loading={redeem.busy}>Tukar</Button>
        </form>
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); gift.run(async () => {
          setGiftCode((await api("store/gift", { amountIdr: Number(amount) })).code); setAmount(""); refresh();
        }); }}>
          <h2 className="text-lg">Kirim hadiah</h2>
          <Field label="Nominal dari saldomu" hint="Kamu dapat kode sekali pakai untuk dibagikan."><input className={field} type="number" inputMode="numeric" min={1000} required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Notice>{gift.error}</Notice>
          <Button type="submit" size="lg" variant="secondary" loading={gift.busy}>Buat kode hadiah</Button>
          {giftCode && <div className="flex items-center gap-2"><code className="min-w-0 flex-1 break-all rounded-lg bg-surface-2 px-3 py-2">{giftCode}</code><Copy text={giftCode} /></div>}
        </form>
      </div>

      <section>
        <h2 className="text-lg">Riwayat saldo</h2>
        <p className="text-sm text-text-muted">Potongan karena pemakaian ada di halaman pemakaian.</p>
        {!data ? (error ? <LoadError error={error} reload={reload} /> : <Loading what="riwayat" />)
          : !data.ledger.length ? <p className="mt-3 text-text-muted">Belum ada perubahan saldo.</p> : (
            <ul className={`${panel} mt-3 divide-y divide-border-subtle`}>
              {data.ledger.map((l) => (
                <li key={l.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 p-4 text-sm">
                  <span className="min-w-0"><span className="font-medium">{KINDS[l.kind] || l.kind}</span><span className="block break-words text-text-muted">{l.note}</span></span>
                  <span className="text-right tabular-nums"><span className="font-medium">{l.amountMicro > 0 ? "+" : ""}{rpMicro(l.amountMicro)}</span><span className="block text-text-muted">{when(l.createdAt)}</span></span>
                </li>
              ))}
            </ul>
          )}
      </section>
    </div>
  );
}
