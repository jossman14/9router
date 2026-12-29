"use client";

import Link from "next/link";
import Button from "@/shared/components/Button";
import { cn } from "@/shared/utils/cn";
import { Loading, LoadError, rp, useApi, when } from "@/app/(store)/ui";
import { Ready, Section } from "./bagian";

const LOW_USD = 5;
const LOW_DAYS = 3;
export const usd = (n) => `US$${n.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (key) => `${Number(key.slice(8))}/${Number(key.slice(5, 7))}`;
const isLow = (c) => c.usd !== null && (c.usd < LOW_USD || (c.daysLeft !== null && c.daysLeft < LOW_DAYS));

/** What needs the seller now: [text, where to fix it, label of the link]. */
function todo(o, credit) {
  return [
    !o.open && ["Toko sedang tutup. Pelanggan tidak bisa mendaftar atau membeli.", "#pengaturan", "Buka toko"],
    !o.canPay && ["Belum ada cara pembayaran, jadi pesanan tidak bisa dibuat.", "#pengaturan", "Isi pembayaran"],
    !o.modelsOnSale && ["Belum ada model yang dijual, jadi pembelian tertutup.", "#model", "Pilih model"],
    o.toCheck > 0 && [`${o.toCheck} pembayaran menunggu dicek.`, "#pesanan", "Periksa"],
    o.openTickets > 0 && [`${o.openTickets} tiket pelanggan menunggu balasan.`, "#tiket", "Balas"],
    o.sellKie && o.kie === "missing" && ["Kie.ai belum punya kunci API, jadi modelnya tidak dijual.", "/dashboard/providers/kie", "Pasang kunci"],
    o.sellKie && o.kie === "empty" && ["Saldo Kie.ai habis. Semua modelnya berhenti dijual sampai diisi.", "#saldo-kie", "Lihat saldo"],
    o.sellKie && o.kie !== "empty" && credit && isLow(credit) && ["Saldo Kie.ai menipis.", "#saldo-kie", "Lihat saldo"],
    !o.hasContact && ["Kontak toko belum diisi. Pelanggan tidak tahu harus menghubungi siapa.", "#pengaturan", "Isi kontak"],
  ].filter(Boolean);
}

export default function Overview({ overview }) {
  const credit = useApi("sales/kie-credit");
  return (
    <Ready source={overview} what="ringkasan">{(o) => {
      const jobs = todo(o, credit.data);
      return (
        <div className="flex flex-col gap-6">
          <Section title="Perlu dikerjakan">
            {!jobs.length ? <p className="mt-3 text-sm text-text-muted">Tidak ada. Toko buka dan {o.modelsOnSale} model siap dibeli.</p> : (
              <ul className="mt-2 divide-y divide-border-subtle">
                {jobs.map(([text, href, label]) => (
                  <li key={text} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 text-sm">
                    <span className="min-w-0 max-w-prose">{text}</span>
                    {/* The balance is on this page: scroll to it, the address belongs to the tabs. */}
                    <a href={href} onClick={href === "#saldo-kie" ? (e) => { e.preventDefault(); document.getElementById("saldo-kie")?.scrollIntoView({ block: "start" }); } : undefined} className="flex h-10 shrink-0 items-center rounded-lg border border-border px-4 font-semibold hover:bg-surface-2">{label}</a>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Bulan ini">
            <dl className="mt-4 grid gap-x-8 gap-y-5 sm:grid-cols-3">
              {[["Pembayaran masuk", rp(o.revenueIdr), "Dari pesanan paket dan isi saldo"], ["Pelanggan terdaftar", o.customers.toLocaleString("id-ID"), "Sejak toko dibuka"], ["Saldo pelanggan", rp(o.balanceIdr), "Sudah dibayar, belum dipakai"]].map(([label, value, note]) => (
                <div key={label}><dt className="text-sm text-text-muted">{label}</dt><dd className="mt-0.5 text-2xl font-bold tabular-nums">{value}</dd><dd className="text-xs text-text-muted">{note}</dd></div>
              ))}
            </dl>
          </Section>
          <KieCredit credit={credit} rate={o.rate} />
        </div>
      );
    }}</Ready>
  );
}

/** The Kie.ai balance, how fast it goes, and when it was filled. */
function KieCredit({ credit, rate }) {
  const c = credit.data;
  if (!c) return <Section title="Saldo Kie.ai">{credit.error ? <LoadError error={credit.error} reload={credit.reload} /> : <Loading what="saldo" />}</Section>;
  if (!c.connected && c.usd === null) return <Section title="Saldo Kie.ai" note="Pasang kunci API Kie.ai dulu supaya saldonya bisa dipantau." action={<Link href="/dashboard/providers/kie" className="flex h-11 items-center rounded-lg border border-border px-4 text-sm font-semibold hover:bg-surface-2">Pasang kunci</Link>} />;
  const low = isLow(c);
  const pace = c.daysLeft === null ? `Belum ada pemakaian yang tercatat sejak ${when(c.since)}.`
    : `Dengan pemakaian ${usd(c.perDay)} per hari, cukup untuk ${c.daysLeft < 1 ? "kurang dari sehari" : `sekitar ${Math.floor(c.daysLeft).toLocaleString("id-ID")} hari`}.`;
  return (
    <div id="saldo-kie" className="scroll-mt-4">
      <Section title="Saldo Kie.ai" note="Model Kie.ai dibayar dari saldo ini. Kalau habis, modelnya otomatis berhenti dijual."
        action={<div className="flex flex-wrap gap-2"><Button size="lg" variant="outline" onClick={credit.reload}>Periksa lagi</Button><a href="https://kie.ai/pricing" target="_blank" rel="noreferrer" className="flex h-11 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-semibold text-on-primary hover:bg-primary-hover">Isi saldo<span aria-hidden="true" className="material-symbols-outlined text-[18px]">open_in_new</span><span className="sr-only"> di Kie.ai (tab baru)</span></a></div>}>
        <div className="mt-5 grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
          <div>
            <p className={cn("text-4xl font-bold tabular-nums", low && "text-danger")}>{c.usd === null ? "Belum terbaca" : usd(c.usd)}</p>
            <p className="mt-1 text-sm text-text-muted">{rate > 0 && c.usd !== null && `Sekitar ${rp(c.usd * rate)}. `}{low && <b className="text-danger">Menipis, sebaiknya diisi.</b>}</p>
            <p className="mt-4 text-sm">{pace}</p>
            <p role="status" className={cn("mt-1 text-xs", c.failed ? "text-danger" : "text-text-muted")}>{c.failed ? "Kie.ai tidak menjawab. Ini angka terakhir" : "Diperiksa"} {when(c.checkedAt)}.</p>
            {c.topups.length > 0 && <><h3 className="mt-6 text-sm font-semibold">Isi ulang terakhir</h3><ul className="mt-1 text-sm tabular-nums">{c.topups.map((t) => <li key={t.at} className="flex justify-between gap-4 py-1"><span className="text-text-muted">{when(t.at)}</span><span>+{usd(t.usd)}</span></li>)}</ul></>}
          </div>
          <Spending days={c.days} />
        </div>
      </Section>
    </div>
  );
}

function Spending({ days }) {
  const max = Math.max(...days.map((d) => d.usd));
  const total = days.reduce((sum, d) => sum + d.usd, 0);
  return (
    <figure className="min-w-0">
      <figcaption className="flex flex-wrap justify-between gap-x-4 text-sm"><span className="font-semibold">Terpakai per hari, {days.length} hari terakhir</span><span className="tabular-nums text-text-muted">{total > 0 ? `Total ${usd(total)}, tertinggi ${usd(max)}` : "Terisi begitu saldo terpakai"}</span></figcaption>
      <ul className="mt-3 flex h-36 items-end gap-1">
        {days.map((d, i) => (
          <li key={d.key} title={`${day(d.key)}: ${usd(d.usd)}`} className="group flex h-full min-w-0 flex-1 flex-col justify-end">
            <span className="sr-only">{day(d.key)}: {usd(d.usd)}</span>
            <span aria-hidden="true" className={cn("w-full rounded-t-sm", d.usd ? "bg-primary group-hover:bg-primary-hover" : "bg-border")} style={{ height: d.usd ? `${Math.max(3, (d.usd / max) * 100)}%` : "2px" }} />
            <span aria-hidden="true" className={cn("mt-2 flex h-4 whitespace-nowrap text-xs tabular-nums text-text-muted", i === days.length - 1 ? "justify-end" : "justify-center")}>{(days.length - 1 - i) % 3 === 0 ? day(d.key) : ""}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-text-muted">Termasuk pemakaianmu sendiri lewat router.</p>
    </figure>
  );
}
