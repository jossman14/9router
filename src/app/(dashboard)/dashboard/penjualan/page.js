"use client";

import { useSyncExternalStore } from "react";
import { cn } from "@/shared/utils/cn";
import { field, useApi } from "@/app/(store)/ui";
import Models from "./model";
import Orders from "./pesanan";
import Overview from "./ringkasan";
import Packages from "./paket";
import { Codes, Customers, Tickets } from "./pelanggan";
import Settings from "./pengaturan";

// [address after #, label, view, key in the overview that counts waiting work]
const TABS = [
  ["ringkasan", "Ringkasan", Overview],
  ["pesanan", "Pesanan", Orders, "toCheck"],
  ["model", "Model dan harga", Models],
  ["paket", "Paket", Packages],
  ["pelanggan", "Pelanggan", Customers],
  ["kode", "Kode hadiah", Codes],
  ["tiket", "Tiket", Tickets, "openTickets"],
  ["pengaturan", "Pengaturan", Settings],
];

const listen = (changed) => { window.addEventListener("hashchange", changed); return () => window.removeEventListener("hashchange", changed); };

export default function SalesPage() {
  // In the address, so Back, reload and links all land on the same tab.
  const hash = useSyncExternalStore(listen, () => window.location.hash.slice(1), () => "");
  const [tab, , View] = TABS.find(([id]) => id === hash) || TABS[0];
  const overview = useApi("sales/overview");
  const waiting = (key) => (key && overview.data?.[key]) || 0;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Penjualan</h1>
        <a href="/beli" target="_blank" rel="noreferrer" className="flex h-11 items-center gap-2 rounded-lg border border-border bg-surface px-4 text-sm font-semibold hover:bg-surface-2">Lihat toko<span aria-hidden="true" className="material-symbols-outlined text-[18px]">open_in_new</span><span className="sr-only"> (tab baru)</span></a>
      </div>
      <select aria-label="Bagian penjualan" className={cn(field, "font-semibold lg:hidden")} value={tab} onChange={(e) => { window.location.hash = e.target.value; }}>
        {TABS.map(([id, label, , key]) => <option key={id} value={id}>{label}{waiting(key) > 0 && ` (${waiting(key)} menunggu)`}</option>)}
      </select>
      <nav aria-label="Bagian penjualan" className="hidden gap-1 border-b border-border lg:flex">
        {TABS.map(([id, label, , key]) => (
          <a key={id} href={`#${id}`} aria-current={tab === id ? "page" : undefined}
            className="flex h-11 items-center gap-2 whitespace-nowrap rounded-t-lg border-b-2 border-transparent px-3 text-sm text-text-muted hover:bg-surface-2 hover:text-text-main aria-[current=page]:border-primary aria-[current=page]:font-semibold aria-[current=page]:text-text-main">
            {label}{waiting(key) > 0 && <span className="rounded-full bg-danger px-2 text-xs font-bold leading-5 text-on-primary">{waiting(key)}<span className="sr-only"> menunggu</span></span>}
          </a>
        ))}
      </nav>
      <View overview={overview} onChange={overview.reload} />
    </div>
  );
}
