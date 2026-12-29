"use client";

import { useEffect, useEffectEvent, useState } from "react";
import Link from "next/link";
import Button from "@/shared/components/Button";
import { cn } from "@/shared/utils/cn";
import { amount as amountOf, api, Copy, Empty, field, Field, Icon, KIND, Loading, LoadError, Meter, Notice, panel, rp, rpMicro, tok, useAction, useApi, when } from "../../ui";
import { Bars, lastDays } from "./bars";

const linkBtn = "inline-flex h-11 items-center rounded-lg bg-primary px-5 text-sm font-semibold text-on-primary hover:bg-primary-hover";
const CHECK_MS = 5000;

/** Tokens left and bought across the running text packages. */
export const textLeft = (subs) => subs.filter((s) => s.usable && s.kind === "text")
  .reduce((n, s) => ({ left: n.left + s.tokenQuota - s.tokensUsed, total: n.total + s.tokenQuota }), { left: 0, total: 0 });

export function Overview({ me }) {
  const usage = useApi("store/usage?days=7");
  const { left, total } = textLeft(me.subs);
  const days = lastDays(usage.data?.days || [], 7);
  const perDay = days.reduce((n, d) => n + d.tokens, 0) / 7;
  const steps = [
    me.config.mail && ["Verifikasi email", me.user.emailVerified, null],
    ["Isi token atau saldo", me.subs.length > 0 || me.user.balanceMicro > 0, "/beli"],
    ["Buat kunci API", me.keyCount > 0, "/akun/kunci"],
    ["Kirim permintaan pertama", !!usage.data?.recent.length, "/akun/panduan"],
  ].filter(Boolean);
  const next = steps.find(([, done]) => !done);
  const running = me.subs.filter((s) => s.usable);
  const ended = me.subs.filter((s) => !s.usable);

  return (
    <div className="flex flex-col gap-8">
      {me.pendingOrders > 0 && <Notice tone="info">{me.pendingOrders} pesanan belum dibayar. <Link className="font-semibold underline" href="/akun/pesanan">Lanjutkan pembayaran</Link></Notice>}
      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <section className="ink rounded-2xl p-6 sm:p-8">
          <h2 className="label text-base text-text-muted">Token paket tersisa</h2>
          <p className="readout mt-2 text-[clamp(2.75rem,9vw,4.75rem)] leading-none text-primary">{tok(left)}</p>
          <Meter left={left} total={total} label="Token paket tersisa" className="mt-6" />
          <p className="mt-4 text-sm text-text-muted">
            {!total ? "Belum ada paket teks yang aktif." : perDay > 0 ? `Dari ${tok(total)}. Cukup untuk sekitar ${Math.max(1, Math.round(left / perDay)).toLocaleString("id-ID")} hari dengan pemakaian seminggu terakhir.` : `Dari ${tok(total)}.`}
          </p>
        </section>
        <section className={`${panel} flex flex-col rounded-2xl p-6 sm:p-8`}>
          <h2 className="label text-base text-text-muted">Saldo</h2>
          <p className="readout mt-2 text-4xl">{rpMicro(me.user.balanceMicro)}</p>
          <p className="mt-3 text-sm text-text-muted">Dipotong setelah paket habis. Tidak kedaluwarsa.</p>
          <div className="mt-auto flex flex-wrap gap-2 pt-6"><Link href="/beli" className={linkBtn}>Isi token</Link><Link href="/akun/saldo" className="inline-flex h-11 items-center rounded-lg border border-border px-5 text-sm font-semibold hover:bg-surface-2">Riwayat</Link></div>
        </section>
      </div>

      {next && usage.data && (
        <section className={`${panel} rounded-2xl p-6`}>
          <h2 className="text-xl">Mulai dari sini</h2>
          <ol className="mt-4 grid gap-2 sm:grid-cols-2">
            {steps.map((s) => (
              <li key={s[0]} className={cn("flex min-h-12 items-center gap-3 rounded-lg px-3", s === next ? "bg-surface-2 font-semibold" : "text-text-muted")}>
                <Icon name={s[1] ? "check_circle" : "radio_button_unchecked"} className={s[1] ? "text-success" : ""} />
                <span className="mr-auto">{s[0]}<span className="sr-only">{s[1] ? ", selesai" : ", belum"}</span></span>
                {s === next && s[2] && <Link href={s[2]} className="flex h-11 items-center px-2 underline underline-offset-4">Buka</Link>}
              </li>
            ))}
          </ol>
        </section>
      )}

      <section>
        <h2 className="text-xl">Paket saya</h2>
        {!running.length && <div className="mt-4"><Empty art="kosong" title="Belum ada paket aktif">Beli paket untuk mengisi meteranmu.<Link className={linkBtn} href="/beli">Lihat paket</Link></Empty></div>}
        <ul className="mt-4 grid gap-4 md:grid-cols-2">{running.map((s) => <Sub key={s.id} sub={s} />)}</ul>
        {ended.length > 0 && (
          <details className="mt-4"><summary className="flex h-11 items-center gap-1 text-sm font-semibold"><Icon name="expand_more" />Paket yang sudah selesai ({ended.length})</summary>
            <ul className="mt-2 flex flex-col gap-1 text-sm text-text-muted">{ended.map((s) => <li key={s.id}>{s.name}, {s.tokensUsed >= s.tokenQuota ? "habis terpakai" : `berakhir ${when(s.expiresAt)}`}</li>)}</ul>
          </details>
        )}
      </section>

      <section>
        <div className="flex items-baseline justify-between"><h2 className="text-xl">Token terpakai, 7 hari</h2><Link className="text-sm font-semibold underline underline-offset-4" href="/akun/pemakaian">Rincian</Link></div>
        {usage.data ? <Bars days={days} className="mt-4" /> : usage.error ? <LoadError error={usage.error} reload={usage.reload} /> : <Loading what="pemakaian" />}
      </section>
    </div>
  );
}

function Sub({ sub: s }) {
  const left = s.tokenQuota - s.tokensUsed;
  const weekLeft = Math.min(left, s.weeklyQuota - s.weekUsed);
  return (
    <li className={`${panel} rounded-2xl p-5`}>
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
  if (!data.orders.length) return <Empty art="kosong" title="Belum ada pesanan">Pilih paket atau isi saldo untuk mulai.<Link className={linkBtn} href="/beli">Isi token</Link></Empty>;
  const open = data.orders.filter((o) => o.status === "pending");
  const rest = data.orders.filter((o) => o.status !== "pending");
  return (
    <div className="flex flex-col gap-8">
      {paid && <div role="status"><Empty art="lunas" title="Pembayaran masuk">{paid} sudah aktif.<Link className={linkBtn} href="/akun">Lihat meteran</Link></Empty></div>}
      {open.map((o) => (
        <section key={o.id} aria-label={`Pesanan ${o.packageName}`} className={`${panel} rounded-2xl p-5 sm:p-7`}>
          <OrderHead order={o} />
          {!o.claimedAt && (o.gatewayId ? <AutoPay order={o} onPaid={() => { setPaid(o.packageName); refresh(); }} onDone={refresh} /> : <ManualPay order={o} payment={data.payment} onDone={refresh} />)}
        </section>
      ))}
      {rest.length > 0 && (
        <section>
          <h2 className="text-xl">Riwayat</h2>
          <ul className={`${panel} mt-4 divide-y divide-border-subtle rounded-2xl`}>{rest.map((o) => <li key={o.id} className="p-4 sm:px-6"><OrderHead order={o} /></li>)}</ul>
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
      <img src={qr} alt="Kode QRIS untuk membayar pesanan ini" width={264} height={264} className="mx-auto size-64 rounded-xl border border-border bg-white object-contain p-2" />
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
      <section>
        <p className="readout text-5xl">{rpMicro(me.user.balanceMicro)}</p>
        <Link href="/beli" className={`${linkBtn} mt-4`}>Isi saldo</Link>
      </section>

      {!!info.data?.packages.length && (
        <section>
          <h2 className="text-xl">Beli paket dengan saldo</h2>
          {me.discountPct > 0 && <p className="text-sm text-text-muted">Potongan pelanggan setia {me.discountPct}% sudah dihitung.</p>}
          <ul className={`${panel} mt-3 divide-y divide-border-subtle`}>
            {info.data.packages.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 p-4">
                <span className="mr-auto">{p.name}, {amountOf(p.kind, p.tokenQuota)}, {p.durationDays} hari</span>
                <Button size="lg" variant="outline" disabled={buy.busy || balanceIdr < price(p)}
                  onClick={() => buy.run(async () => { await api("store/orders", { kind: "package", packageId: p.id, method: "balance" }); setMsg(`Paket ${p.name} aktif.`); refresh(); })}>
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
          <h2 className="text-xl">Tukar kode</h2>
          <Field label="Kode"><input className={field} required value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" /></Field>
          <Notice>{redeem.error}</Notice>
          <Button type="submit" size="lg" variant="secondary" loading={redeem.busy}>Tukar</Button>
        </form>
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); gift.run(async () => {
          setGiftCode((await api("store/gift", { amountIdr: Number(amount) })).code); setAmount(""); refresh();
        }); }}>
          <h2 className="text-xl">Kirim hadiah</h2>
          <Field label="Nominal dari saldomu" hint="Kamu dapat kode sekali pakai untuk dibagikan."><input className={field} type="number" inputMode="numeric" min={1000} required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Notice>{gift.error}</Notice>
          <Button type="submit" size="lg" variant="secondary" loading={gift.busy}>Buat kode hadiah</Button>
          {giftCode && <div className="flex items-center gap-2"><code className="min-w-0 flex-1 break-all rounded-lg bg-surface-2 px-3 py-2">{giftCode}</code><Copy text={giftCode} /></div>}
        </form>
      </div>

      <section>
        <h2 className="text-xl">Riwayat saldo</h2>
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
