"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { cn } from "@/shared/utils/cn";
import ThemeToggle from "@/shared/components/ThemeToggle";

export async function api(path, body, method = body === undefined ? "GET" : "POST") {
  const res = await fetch(`/api/${path}`, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || "Tidak bisa menghubungi server. Coba lagi."), { status: res.status });
  return data;
}

/** Loads `path`; `reload` refetches. `data` stays on screen while reloading. */
export function useApi(path) {
  const [state, setState] = useState({ data: null, error: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    api(path).then((data) => live && setState({ data, error: null })).catch((error) => live && setState((s) => ({ ...s, error })));
    return () => { live = false; };
  }, [path, tick]);
  return { ...state, reload: useCallback(() => setTick((t) => t + 1), []) };
}

/** Runs one submit at a time and keeps its error message. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (fn) => {
    setBusy(true);
    setError("");
    try {
      return await fn();
    } catch (e) {
      setError(e.message);
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

export const rp = (n) => `Rp${Math.round(Number(n) || 0).toLocaleString("id-ID")}`;
/** Balances and usage are micro-rupiah; small charges need decimals to be visible. */
export const rpMicro = (micro) => {
  const v = (Number(micro) || 0) / 1e6;
  return `${v < 0 ? "-" : ""}Rp${Math.abs(v).toLocaleString("id-ID", { maximumFractionDigits: v !== 0 && Math.abs(v) < 100 ? 2 : 0 })}`;
};
export const tok = (n) => {
  const v = Number(n) || 0;
  for (const [div, unit] of [[1e9, "miliar"], [1e6, "juta"], [1e3, "ribu"]]) {
    if (v >= div) return `${(v / div).toLocaleString("id-ID", { maximumFractionDigits: 1 })} ${unit}`;
  }
  return v.toLocaleString("id-ID");
};
export const KIND = { text: "Teks", image: "Gambar", video: "Video" };
/** An amount of what a package counts: tokens, images or videos. */
export const amount = (kind, n) => kind === "image" ? `${tok(n)} gambar` : kind === "video" ? `${tok(n)} video` : `${tok(n)} token`;
export const when = (iso) => iso ? new Date(iso).toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";

export const field = "h-11 w-full rounded-lg border border-border bg-surface px-3 text-base text-text-main placeholder:text-text-subtle focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-text-main sm:text-sm";
export const panel = "rounded-xl border border-border bg-surface";

export function Field({ label, hint, children }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium">
      {label}
      {children}
      {hint && <span className="text-xs font-normal text-text-muted">{hint}</span>}
    </label>
  );
}

export function Notice({ tone = "danger", children }) {
  if (!children) return null;
  const tones = { danger: "border-danger/40 text-danger", success: "border-success/40 text-success", info: "border-border text-text-main" };
  return <p role={tone === "danger" ? "alert" : "status"} className={cn("rounded-lg border bg-surface-2 px-3 py-2.5 text-sm", tones[tone])}>{children}</p>;
}

export function Loading({ what }) {
  return <p role="status" className="py-10 text-sm text-text-muted">Memuat {what}…</p>;
}

export function LoadError({ error, reload }) {
  return (
    <div className="py-6">
      <Notice>{error.message}</Notice>
      <button type="button" onClick={reload} className="mt-3 h-11 rounded-lg border border-border px-4 text-sm font-medium hover:bg-surface-2">Muat ulang</button>
    </div>
  );
}

export function Copy({ text, label = "Salin", className }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* the text stays selectable */ }
      }}
      className={cn("h-10 shrink-0 rounded-lg border border-border px-3 text-sm font-medium hover:bg-surface-2", className)}
    >
      <span aria-live="polite">{done ? "Tersalin" : label}</span>
    </button>
  );
}

export function Icon({ name, className }) {
  return <span aria-hidden="true" className={cn("material-symbols-outlined text-[20px]", className)}>{name}</span>;
}

/** How much is left of something that runs out. */
export function Meter({ left, total, label, className, thin }) {
  const pct = total > 0 ? Math.min(100, Math.max(0, (left / total) * 100)) : 0;
  return (
    <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} className={cn("meter", thin ? "h-2.5" : "h-4", className)}>
      <span style={{ width: `${left > 0 ? Math.max(pct, 1.5) : 0}%` }} />
    </div>
  );
}

/** Product renders in public/toko, drawn by Codex. Decorative, so no alt text. */
export function Art({ name, size, className, eager }) {
  // eslint-disable-next-line @next/next/no-img-element -- already sized and compressed
  return <img src={`/toko/${name}.webp`} alt="" width={size} height={size} loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : "auto"} className={cn("h-auto max-w-full object-contain", className)} />;
}

/** Why a list is empty and the one thing that fills it. */
export function Empty({ art, title, children }) {
  return (
    <div className={`${panel} flex flex-col items-center rounded-3xl px-6 py-10 text-center`}>
      <Art name={art} size={220} />
      <p className="wide mt-4 text-xl">{title}</p>
      <div className="mt-2 flex max-w-sm flex-col items-center gap-5 text-text-muted">{children}</div>
    </div>
  );
}

export function Logo({ name, href = "/" }) {
  return (
    <Link href={href} className="wide flex h-11 items-center gap-2.5 text-lg">
      <img src="/favicon.svg" alt="" width="32" height="32" />
      {name}
    </Link>
  );
}

export function StoreHeader({ name, user, links }) {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-bg">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-1 px-4 sm:px-6">
        <div className="mr-auto flex items-center gap-6"><Logo name={name} />
          {links && <nav aria-label="Halaman ini" className="hidden md:flex">{links.map(([href, label]) => <a key={href} href={href} className="flex h-11 items-center rounded-lg px-3 text-sm text-text-muted hover:text-text-main">{label}</a>)}</nav>}
        </div>
        <ThemeToggle className="size-11" />
        {user ? (
          <Link href="/akun" className="flex h-11 items-center rounded-lg px-3 text-sm font-semibold hover:bg-surface-2">Akun saya</Link>
        ) : (
          <>
            <Link href="/masuk" className="flex h-11 items-center rounded-lg px-3 text-sm font-semibold hover:bg-surface-2">Masuk</Link>
            <Link href="/daftar" className="flex h-11 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-on-primary hover:bg-primary-hover">Daftar</Link>
          </>
        )}
      </div>
    </header>
  );
}
