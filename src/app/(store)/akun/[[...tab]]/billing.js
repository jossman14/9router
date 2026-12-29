"use client";

import { useState } from "react";
import Link from "next/link";
import Button from "@/shared/components/Button";
import { api, Copy, field, Field, Loading, LoadError, Notice, panel, rp, rpMicro, tok, useAction, useApi, when } from "../../ui";

const linkBtn = "inline-flex h-11 items-center rounded-lg bg-primary px-5 text-sm font-semibold text-on-primary hover:bg-primary-hover";

export function Overview({ me }) {
  const usable = me.subs.filter((s) => s.usable);
  const left = usable.reduce((n, s) => n + s.tokenQuota - s.tokensUsed, 0);
  const canUse = left > 0 || me.user.balanceMicro > 0;
  return (
    <div className="flex flex-col gap-8">
      <section className={`${panel} p-6`}>
        <p className="text-sm text-text-muted">Token paket tersisa</p>
        <p className="mt-1 text-4xl font-bold tabular-nums tracking-tight">{tok(left)}</p>
        <p className="mt-2 text-text-muted">
          {canUse ? "Token paket dipakai dulu. Setelah habis, pemakaian memotong saldo." : "Token paket dan saldo kosong. Beli paket atau isi saldo untuk mulai."}
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link href="/beli" className={linkBtn}>Beli token</Link>
          {me.keyCount === 0 && <Link href="/akun/kunci" className="inline-flex h-11 items-center rounded-lg border border-border px-5 text-sm font-semibold hover:bg-surface-2">Buat kunci API</Link>}
        </div>
      </section>
      {me.pendingOrders > 0 && <Notice tone="info">Ada {me.pendingOrders} pesanan menunggu. <Link className="font-semibold underline" href="/akun/pesanan">Lihat pesanan</Link></Notice>}
      <section>
        <h2 className="text-lg font-semibold">Paket saya</h2>
        {me.subs.length === 0 ? <p className="mt-2 text-text-muted">Belum ada paket.</p> : (
          <ul className="mt-3 flex flex-col gap-3">
            {me.subs.map((s) => (
              <li key={s.id} className={`${panel} p-4 ${s.usable ? "" : "opacity-70"}`}>
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-semibold">{s.name}</span>
                  <span className="text-sm text-text-muted">{s.usable ? `Berakhir ${when(s.expiresAt)}` : s.tokensUsed >= s.tokenQuota ? "Token habis" : "Sudah berakhir"}</span>
                </div>
                <progress className="mt-3 h-2 w-full accent-primary" aria-label={`Pemakaian ${s.name}`} max={s.tokenQuota || 1} value={s.tokensUsed} />
                <p className="mt-1 text-sm tabular-nums text-text-muted">{tok(s.tokensUsed)} dari {tok(s.tokenQuota)} terpakai</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

const STATUS = { paid: "Aktif", cancelled: "Dibatalkan", expired: "Kedaluwarsa" };
const statusOf = (o) => STATUS[o.status] || (o.claimedAt ? "Menunggu diperiksa" : "Belum dibayar");

export function Orders({ reloadMe }) {
  const { data, error, reload } = useApi("store/orders");
  const refresh = () => { reload(); reloadMe(); };
  if (!data) return error ? <LoadError error={error} reload={reload} /> : <Loading what="pesanan" />;
  if (!data.orders.length) return <p className="text-text-muted">Belum ada pesanan. <Link className="font-semibold underline" href="/beli">Beli token</Link></p>;
  return (
    <ul className="flex flex-col gap-3">
      {data.orders.map((o) => (
        <li key={o.id} className={`${panel} p-4 sm:p-5`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-semibold">{o.packageName}{o.qty > 1 && ` × ${o.qty}`}</p>
            <p className="text-sm font-medium">{statusOf(o)}</p>
          </div>
          <p className="text-sm tabular-nums text-text-muted">{rp(o.payAmount || o.amountIdr)}{o.method === "balance" && " dari saldo"}, {when(o.createdAt)}</p>
          {o.status === "pending" && !o.claimedAt && <Pay order={o} payment={data.payment} onDone={refresh} />}
        </li>
      ))}
    </ul>
  );
}

function Pay({ order, payment, onDone }) {
  const { busy, error, run } = useAction();
  const [note, setNote] = useState("");
  const act = (action, body = {}) => run(async () => { await api(`store/orders/${order.id}/${action}`, body); onDone(); });
  return (
    <div className="mt-4 grid gap-5 border-t border-border pt-4 sm:grid-cols-[auto_1fr]">
      {/* eslint-disable-next-line @next/next/no-img-element -- data URL set by the seller */}
      {payment.qrisImage && <img src={payment.qrisImage} alt="Kode QRIS untuk membayar" width={220} height={220} className="h-auto w-56 rounded-lg bg-white object-contain p-2" />}
      <div className="flex min-w-0 flex-col gap-4">
        <div>
          <p className="text-sm text-text-muted">Bayar persis sebesar</p>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <p className="text-3xl font-bold tabular-nums">{rp(order.payAmount)}</p>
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
        <p className="text-4xl font-bold tabular-nums tracking-tight">{rpMicro(me.user.balanceMicro)}</p>
        <Link href="/beli" className={`${linkBtn} mt-4`}>Isi saldo</Link>
      </section>

      {!!info.data?.packages.length && (
        <section>
          <h2 className="text-lg font-semibold">Beli paket dengan saldo</h2>
          {me.discountPct > 0 && <p className="text-sm text-text-muted">Potongan pelanggan setia {me.discountPct}% sudah dihitung.</p>}
          <ul className={`${panel} mt-3 divide-y divide-border-subtle`}>
            {info.data.packages.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 p-4">
                <span className="mr-auto">{p.name}, {tok(p.tokenQuota)} token, {p.durationDays} hari</span>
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
          <h2 className="text-lg font-semibold">Tukar kode</h2>
          <Field label="Kode"><input className={field} required value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" /></Field>
          <Notice>{redeem.error}</Notice>
          <Button type="submit" size="lg" variant="secondary" loading={redeem.busy}>Tukar</Button>
        </form>
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); gift.run(async () => {
          setGiftCode((await api("store/gift", { amountIdr: Number(amount) })).code); setAmount(""); refresh();
        }); }}>
          <h2 className="text-lg font-semibold">Kirim hadiah</h2>
          <Field label="Nominal dari saldomu" hint="Kamu dapat kode sekali pakai untuk dibagikan."><input className={field} type="number" inputMode="numeric" min={1000} required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Notice>{gift.error}</Notice>
          <Button type="submit" size="lg" variant="secondary" loading={gift.busy}>Buat kode hadiah</Button>
          {giftCode && <div className="flex items-center gap-2"><code className="min-w-0 flex-1 break-all rounded-lg bg-surface-2 px-3 py-2">{giftCode}</code><Copy text={giftCode} /></div>}
        </form>
      </div>

      <section>
        <h2 className="text-lg font-semibold">Riwayat saldo</h2>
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
