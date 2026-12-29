"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { cn } from "@/shared/utils/cn";
import { api, Icon, Loading, LoadError, Meter, Notice, panel, rpMicro, StoreHeader, tok, useApi, VerifyBanner } from "../../ui";
import { TABS } from "./tabs";
import { Orders, Overview, textLeft, Wallet } from "./billing";
import { Guide, Keys, Prices, Studio, Usage } from "./usage";
import { Invite, Settings, Support } from "./more";

const VIEWS = { "": Overview, pesanan: Orders, saldo: Wallet, kunci: Keys, studio: Studio, katalog: Prices, pemakaian: Usage, panduan: Guide, undang: Invite, bantuan: Support, pengaturan: Settings };
const BOTTOM = ["", "pesanan", "kunci", "pemakaian"]; // the four a customer opens most, on a phone

function NavLink({ tab, current, badge }) {
  const on = tab.id === current;
  return (
    <Link href={`/akun/${tab.id}`} aria-current={on ? "page" : undefined}
      className={cn("flex h-11 items-center gap-3 rounded-lg px-3 text-sm lg:h-9", on ? "bg-surface-3 font-semibold" : "text-text-muted hover:bg-surface-2 hover:text-text-main")}>
      <Icon name={tab.icon} />{tab.label}
      {badge > 0 && <span className="ml-auto rounded-md bg-primary px-1.5 text-xs font-bold leading-5 text-on-primary">{badge}<span className="sr-only"> menunggu dibayar</span></span>}
    </Link>
  );
}

function Nav({ current, me, onLogout }) {
  // Nothing to earn by inviting while both bonuses are off.
  const shown = TABS.filter((t) => t.id !== "undang" || current === "undang" || me?.config.referralPct > 0 || me?.config.loyaltyPct > 0);
  const groups = [...new Set(TABS.map((t) => t.group))];
  return (
    <>
      {groups.map((g) => (
        <div key={g} className="mb-5 lg:mb-4">
          <p className="px-3 pb-1 text-xs font-medium text-text-muted">{g}</p>
          {shown.filter((t) => t.group === g).map((t) => <NavLink key={t.id} tab={t} current={current} badge={t.id === "pesanan" ? me?.pendingOrders : 0} />)}
        </div>
      ))}
      <button type="button" onClick={onLogout} className="flex h-11 w-full items-center gap-3 lg:h-9 rounded-lg px-3 text-sm text-text-muted hover:bg-surface-2 hover:text-text-main"><Icon name="logout" />Keluar</button>
    </>
  );
}

export default function Account({ tab }) {
  const { data: me, error, reload } = useApi("store/me");
  const menu = useRef(null);
  const View = VIEWS[tab];
  const current = TABS.find((t) => t.id === tab);
  const logout = async () => { await api("store/logout", {}); window.location.assign("/"); };
  const text = me && textLeft(me.subs);

  return (
    <>
      <StoreHeader name={me?.config.storeName || "Setrum"} user action={["/beli", "Beli token"]} wide />
      <div className="lg:grid lg:grid-cols-[248px_1fr]">
        <nav aria-label="Akun" className="sticky top-[calc(3.75rem+1px)] hidden h-[calc(100dvh-3.75rem-1px)] flex-col self-start overflow-y-auto border-r border-border p-3 pt-5 lg:flex">
          <Nav current={tab} me={me} onLogout={logout} />
          {me && tab !== "" && (
            <div className={`${panel} mt-auto shrink-0 p-4 text-sm`}>
              <p className="flex justify-between gap-2"><span className="text-text-muted">Token paket</span><b className="tabular-nums">{tok(text.left)}</b></p>
              <Meter left={text.left} total={text.total} label="Token paket tersisa" className="mt-2" thin />
              <p className="mt-3 flex justify-between gap-2"><span className="text-text-muted">Saldo</span><b className="tabular-nums">{rpMicro(me.user.balanceMicro)}</b></p>
            </div>
          )}
        </nav>
        <main id="isi" className="mx-auto w-full min-w-0 max-w-6xl px-4 pb-28 pt-6 sm:px-6 lg:px-10 lg:pb-16 lg:pt-9">
          <h1 className="rise mb-6 text-2xl sm:text-3xl">{current.label}</h1>
          {me?.user.mustVerify && <VerifyBanner email={me.user.email} />}
          {me?.config.announcement && <div className="mb-6"><Notice tone="info">{me.config.announcement}</Notice></div>}
          {me ? <div key={tab} className="enter"><View me={me} reloadMe={reload} /></div> : error ? <LoadError error={error} reload={reload} /> : <Loading what="akun" />}
        </main>
      </div>

      <nav aria-label="Menu utama" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
        {TABS.filter((t) => BOTTOM.includes(t.id)).map((t) => (
          <Link key={t.id} href={`/akun/${t.id}`} aria-current={t.id === tab ? "page" : undefined} className="group flex h-16 flex-col items-center justify-center gap-0.5 text-xs text-text-muted aria-[current=page]:font-bold aria-[current=page]:text-text-main">
            <span className="grid h-7 w-12 place-items-center rounded-lg group-aria-[current=page]:bg-primary group-aria-[current=page]:text-on-primary"><Icon name={t.icon} /></span>{t.label}
          </Link>
        ))}
        <button type="button" aria-haspopup="dialog" onClick={() => menu.current.showModal()} className={cn("flex h-16 flex-col items-center justify-center gap-0.5 text-xs", BOTTOM.includes(tab) ? "text-text-muted" : "font-bold text-text-main")}>
          <span className={cn("grid h-7 w-12 place-items-center rounded-lg", !BOTTOM.includes(tab) && "bg-primary text-on-primary")}><Icon name="menu" /></span>Lainnya
        </button>
      </nav>
      <dialog ref={menu} aria-label="Semua halaman akun" onClick={(e) => { if (e.target === e.currentTarget || e.target.closest("a")) menu.current.close(); }}
        className="m-0 mt-auto max-h-[85dvh] w-full max-w-none overflow-y-auto rounded-t-2xl border-t border-border bg-surface p-4 text-text-main lg:hidden">
        <div className="mb-2 flex items-center justify-between"><p className="wide px-3 text-lg">Menu</p><button type="button" aria-label="Tutup menu" onClick={() => menu.current.close()} className="grid size-11 place-items-center rounded-lg hover:bg-surface-2"><Icon name="close" /></button></div>
        <Nav current={tab} me={me} onLogout={logout} />
      </dialog>
    </>
  );
}
