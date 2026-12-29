"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { cn } from "@/shared/utils/cn";
import { api, Loading, LoadError, Notice, rpMicro, StoreHeader, useApi } from "../../ui";
import { TABS } from "./tabs";
import { Orders, Overview, Wallet } from "./billing";
import { Guide, Keys, Prices, Studio, Usage } from "./usage";
import { Invite, Settings, Support } from "./more";

const VIEWS = { "": Overview, pesanan: Orders, saldo: Wallet, kunci: Keys, studio: Studio, katalog: Prices, pemakaian: Usage, panduan: Guide, undang: Invite, bantuan: Support, pengaturan: Settings };

export default function Account({ tab }) {
  const { data: me, error, reload } = useApi("store/me");
  const View = VIEWS[tab];
  const current = TABS.find((t) => t.id === tab);
  // On a phone the menu scrolls sideways; bring the open page into view.
  const active = useRef(null);
  // Braces matter: newer Chrome returns a promise here, and React would call it as the cleanup and crash on leaving.
  useEffect(() => { active.current?.scrollIntoView({ block: "nearest", inline: "center" }); }, []);
  const logout = async () => { await api("store/logout", {}); window.location.assign("/beli"); };

  return (
    <>
      <StoreHeader name={me?.config.storeName || "Jossman"} user />
      <div className="mx-auto grid max-w-6xl gap-x-10 px-4 pb-20 sm:px-6 lg:grid-cols-[200px_1fr]">
        <nav aria-label="Akun" className="-mx-4 flex gap-1 overflow-x-auto border-b border-border px-4 py-2 lg:mx-0 lg:flex-col lg:border-0 lg:px-0 lg:py-8">
          {TABS.map((t, i) => (
            <div key={t.id} className="contents">
              {t.group !== TABS[i - 1]?.group && <p className={`hidden px-3 pb-1 text-xs text-text-muted lg:block ${i ? "pt-5" : ""}`}>{t.group}</p>}
              <Link ref={t.id === tab ? active : undefined} href={`/akun/${t.id}`} aria-current={t.id === tab ? "page" : undefined}
                className={cn("flex h-11 shrink-0 items-center rounded-lg px-3 text-sm hover:bg-surface-2 lg:h-10", t.id === tab ? "bg-surface-3 font-semibold" : "text-text-muted")}>
                {t.label}
              </Link>
            </div>
          ))}
          <button type="button" onClick={logout} className="h-11 shrink-0 rounded-lg px-3 text-left text-sm text-text-muted hover:bg-surface-2 lg:h-10">Keluar</button>
        </nav>
        <main className="min-w-0 py-8">
          <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="text-2xl font-bold tracking-tight">{current.label}</h1>
            {me && tab !== "saldo" && <p className="text-sm text-text-muted">Saldo <span className="font-semibold tabular-nums text-text-main">{rpMicro(me.user.balanceMicro)}</span></p>}
          </div>
          {me?.config.announcement && <div className="mb-6"><Notice tone="info">{me.config.announcement}</Notice></div>}
          {me ? <View me={me} reloadMe={reload} /> : error ? <LoadError error={error} reload={reload} /> : <Loading what="akun" />}
        </main>
      </div>
    </>
  );
}
