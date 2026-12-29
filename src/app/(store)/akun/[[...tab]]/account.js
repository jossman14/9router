"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { cn } from "@/shared/utils/cn";
import { api, Icon, Loading, LoadError, Meter, Notice, rpMicro, StoreHeader, tok, useAction, useApi } from "../../ui";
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
      className={cn("flex h-11 items-center gap-3 rounded-lg px-3 text-sm lg:h-9", on ? "bg-text-main font-semibold text-bg" : "text-text-muted hover:bg-surface-2 hover:text-text-main")}>
      <Icon name={tab.icon} />{tab.label}
      {badge > 0 && <span className="ml-auto rounded-md bg-primary px-1.5 text-xs font-bold leading-5 text-on-primary">{badge}<span className="sr-only"> menunggu dibayar</span></span>}
    </Link>
  );
}

function Nav({ current, me, onLogout }) {
  const groups = [...new Set(TABS.map((t) => t.group))];
  return (
    <>
      {groups.map((g) => (
        <div key={g} className="mb-5 lg:mb-3">
          <p className="px-3 pb-1 text-xs text-text-muted">{g}</p>
          {TABS.filter((t) => t.group === g).map((t) => <NavLink key={t.id} tab={t} current={current} badge={t.id === "pesanan" ? me?.pendingOrders : 0} />)}
        </div>
      ))}
      <button type="button" onClick={onLogout} className="flex h-11 w-full items-center gap-3 lg:h-9 rounded-lg px-3 text-sm text-text-muted hover:bg-surface-2 hover:text-text-main"><Icon name="logout" />Keluar</button>
    </>
  );
}

function VerifyBanner({ email }) {
  const { busy, error, run } = useAction();
  const [sent, setSent] = useState(false);
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl bg-primary p-4 text-on-primary">
      <div className="mr-auto min-w-0 text-sm">
        <p className="font-bold">Verifikasi emailmu untuk mulai membeli</p>
        <p className="break-words" role="status">{error || (sent ? "Tautan baru sudah dikirim. Cek juga folder spam." : `Buka tautan yang kami kirim ke ${email}.`)}</p>
      </div>
      <button type="button" disabled={busy} className="h-11 rounded-lg bg-on-primary px-5 text-sm font-semibold text-primary hover:opacity-90" onClick={() => run(async () => { await api("store/verify/send", {}); setSent(true); })}>{busy ? "Mengirim…" : "Kirim ulang"}</button>
    </div>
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
      <StoreHeader name={me?.config.storeName || "Setrum"} user />
      <div className="mx-auto grid max-w-7xl gap-x-10 px-4 pb-28 sm:px-6 lg:grid-cols-[232px_1fr] lg:pb-16">
        <nav aria-label="Akun" className="sticky top-16 hidden max-h-[calc(100dvh-4rem)] self-start overflow-y-auto py-6 lg:block">
          {me && (
            <div className="ink mb-6 rounded-xl p-4">
              <p className="text-xs text-text-muted">Token paket</p>
              <p className="readout text-xl">{tok(text.left)}</p>
              <Meter left={text.left} total={text.total} label="Token paket tersisa" className="mt-2" thin />
              <p className="mt-3 text-xs text-text-muted">Saldo <span className="font-semibold tabular-nums text-text-main">{rpMicro(me.user.balanceMicro)}</span></p>
              <Link href="/beli" className="mt-3 flex h-10 items-center justify-center rounded-lg bg-primary text-sm font-semibold text-on-primary hover:bg-primary-hover">Isi token</Link>
            </div>
          )}
          <Nav current={tab} me={me} onLogout={logout} />
        </nav>
        <main className="min-w-0 py-6 lg:py-8">
          <h1 className="mb-6 text-3xl">{current.label}</h1>
          {me?.user.mustVerify && <VerifyBanner email={me.user.email} />}
          {me?.config.announcement && <div className="mb-6"><Notice tone="info">{me.config.announcement}</Notice></div>}
          {me ? <View me={me} reloadMe={reload} /> : error ? <LoadError error={error} reload={reload} /> : <Loading what="akun" />}
        </main>
      </div>

      <nav aria-label="Menu utama" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
        {TABS.filter((t) => BOTTOM.includes(t.id)).map((t) => (
          <Link key={t.id} href={`/akun/${t.id}`} aria-current={t.id === tab ? "page" : undefined} className="group flex h-16 flex-col items-center justify-center gap-0.5 text-xs text-text-muted aria-[current=page]:font-bold aria-[current=page]:text-text-main">
            <span className="grid h-7 w-12 place-items-center rounded-full group-aria-[current=page]:bg-primary group-aria-[current=page]:text-on-primary"><Icon name={t.icon} /></span>{t.label}
          </Link>
        ))}
        <button type="button" aria-haspopup="dialog" onClick={() => menu.current.showModal()} className={cn("flex h-16 flex-col items-center justify-center gap-0.5 text-xs", BOTTOM.includes(tab) ? "text-text-muted" : "font-bold text-text-main")}>
          <span className={cn("grid h-7 w-12 place-items-center rounded-full", !BOTTOM.includes(tab) && "bg-primary text-on-primary")}><Icon name="menu" /></span>Lainnya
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
