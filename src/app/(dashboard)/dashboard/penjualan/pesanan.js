"use client";

import { useState } from "react";
import Button from "@/shared/components/Button";
import { api, Notice, rp, Segments, useAction, useApi, when } from "@/app/(store)/ui";
import { Ready, Section } from "./bagian";

const ORDER_STATUS = { pending: "Belum dibayar", paid: "Lunas", cancelled: "Dibatalkan", expired: "Kedaluwarsa" };

const EMPTY = { pending: "Tidak ada pesanan yang menunggu dibayar.", paid: "Belum ada pesanan lunas.", cancelled: "Belum ada pesanan yang dibatalkan.", expired: "Belum ada pesanan kedaluwarsa." };

export default function Orders({ onChange }) {
  const [status, setStatus] = useState("pending");
  const source = useApi(`sales/orders?status=${status}`);
  const { busy, error, run } = useAction();
  const act = (o, action) => run(async () => { await api(`sales/orders/${o.id}/${action}`, {}); source.reload(); onChange(); });
  return (
    <Section title="Pesanan" note="Pembayaran QRIS otomatis langsung lunas sendiri. Tekan Uang sudah masuk hanya untuk transfer yang kamu cek sendiri.">
      <div className="mt-5 flex"><Segments label="Status pesanan" options={Object.entries(ORDER_STATUS)} value={status} onChange={setStatus} /></div>
      <Notice>{error}</Notice>
      <Ready source={source} what="pesanan">{({ orders }) => !orders.length ? <p className="mt-6 text-sm text-text-muted">{EMPTY[status]}</p> : (
        <ul className="mt-3 divide-y divide-border-subtle">
          {[...orders].sort((a, b) => !!b.claimedAt - !!a.claimedAt).map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-4 py-4">
              <div className="mr-auto min-w-0">
                <p className="text-xl font-bold tabular-nums">{rp(o.payAmount || o.amountIdr)}</p>
                <p className="break-words text-sm">{o.packageName}{o.qty > 1 && ` × ${o.qty}`}, {o.email || "akun dihapus"}</p>
                <p className="text-sm text-text-muted">{when(o.createdAt)}{o.method === "balance" && ", dibayar dari saldo"}{o.gatewayId && ", QRIS otomatis"}{o.claimedAt && `, bilang sudah bayar ${when(o.claimedAt)}`}</p>
                {o.note && <p className="mt-1 text-sm">Catatan: {o.note}</p>}
              </div>
              {["pending", "expired"].includes(o.status) && <Button size="lg" disabled={busy} onClick={() => { if (confirm(`Uang ${rp(o.payAmount || o.amountIdr)} dari ${o.email} sudah masuk?`)) act(o, "confirm"); }}>Uang sudah masuk</Button>}
              {o.status === "pending" && <Button size="lg" variant="ghost" disabled={busy} onClick={() => { if (confirm("Batalkan pesanan ini?")) act(o, "cancel"); }}>Batalkan</Button>}
            </li>
          ))}
        </ul>
      )}</Ready>
    </Section>
  );
}
