"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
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
export const KIND = { text: "Teks", image: "Gambar", video: "Video", audio: "Suara", music: "Musik" };
const NOUN = { image: "gambar", video: "video", audio: "audio", music: "lagu" };
export const noun = (kind) => NOUN[kind] || "token";
/** What a media price is charged per; `unitPer` is "" (per result), "second" or "1k" (characters). */
export const unitName = (kind, unitPer) => unitPer === "second" ? "detik" : unitPer === "1k" ? "1.000 karakter" : noun(kind);
/** An amount of what a package counts: tokens or results. */
export const amount = (kind, n) => `${tok(n)} ${noun(kind)}`;
export const when = (iso) => iso ? new Date(iso).toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";

export const field = "h-11 w-full rounded-lg border border-border bg-surface px-3 text-base text-text-main placeholder:text-text-subtle focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-text-main sm:text-sm";
export const panel = "rounded-xl border border-border bg-surface";

const COUNT_MS = 650;
/** A number that runs to its new value instead of jumping. `format` must be a stable function. */
export function Count({ value, format = tok, from = value }) {
  const box = useRef(null);
  const at = useRef(from);
  useLayoutEffect(() => {
    const start = at.current;
    const show = (n) => { at.current = n; box.current.textContent = format(n); };
    if (start === value || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return show(value);
    let frame;
    let began;
    const step = (now) => {
      began ??= now;
      const t = Math.min(1, (now - began) / COUNT_MS);
      show(t === 1 ? value : Math.round(start + (value - start) * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    show(start);
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, format]);
  return <><span ref={box} aria-hidden="true">{format(value)}</span><span className="sr-only">{format(value)}</span></>;
}

export function Field({ label, hint, children }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium">
      {label}
      {children}
      {hint && <span className="text-xs font-normal text-text-muted">{hint}</span>}
    </label>
  );
}

export function PasswordInput(props) {
  const [show, setShow] = useState(false);
  return (
    <span className="relative block">
      <input {...props} type={show ? "text" : "password"} className={`${field} pr-24`} />
      <button type="button" aria-pressed={show} onClick={() => setShow(!show)} className="absolute inset-y-0 right-0 rounded-lg px-3 text-sm font-semibold text-text-muted hover:text-text-main">{show ? "Tutup" : "Lihat"}<span className="sr-only"> kata sandi</span></button>
    </span>
  );
}

export function Notice({ tone = "danger", children }) {
  if (!children) return null;
  const tones = { danger: "border-danger/40 text-danger", success: "border-success/40 text-success", info: "border-border text-text-main" };
  return <p role={tone === "danger" ? "alert" : "status"} className={cn("rounded-lg border bg-surface-2 px-3 py-2.5 text-sm", tones[tone])}>{children}</p>;
}

export function Loading({ what }) {
  return (
    <div role="status" className="flex max-w-xl flex-col gap-3 py-6">
      <p className="text-sm text-text-muted">Memuat {what}…</p>
      {["w-2/3", "w-full", "w-4/5"].map((w) => <span key={w} aria-hidden="true" className={cn("wait h-4 rounded bg-surface-3", w)} />)}
    </div>
  );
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
      <span aria-live="polite">{done ? <span className="pop">Tersalin</span> : label}</span>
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
    <div className={`${panel} flex flex-col items-center px-6 py-8 text-center`}>
      <Art name={art} size={150} />
      <p className="wide mt-3 text-lg">{title}</p>
      <div className="mt-2 flex max-w-sm flex-col items-center gap-5 text-sm text-text-muted">{children}</div>
    </div>
  );
}

export function Logo({ name, href = "/" }) {
  return (
    <Link href={href} className="wide flex h-10 items-center gap-2 text-lg">
      <img src="/favicon.svg" alt="" width="28" height="28" />
      {name}
    </Link>
  );
}

export function VerifyBanner({ email }) {
  const { busy, error, run } = useAction();
  const [sent, setSent] = useState(false);
  return (
    <div className={`${panel} mb-6 flex flex-wrap items-center gap-4 p-4`}>
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary text-on-primary"><Icon name="mail" /></span>
      <div className="mr-auto min-w-0 flex-1 basis-52 text-sm">
        <p className="font-semibold">Verifikasi emailmu untuk mulai membeli</p>
        <p className="break-words text-text-muted" role="status">{error || (sent ? "Tautan baru sudah dikirim. Cek juga folder spam." : `Buka tautan yang kami kirim ke ${email}.`)}</p>
      </div>
      <button type="button" disabled={busy} className="h-11 rounded-lg border border-border px-5 text-sm font-semibold hover:bg-surface-2" onClick={() => run(async () => { await api("store/verify/send", {}); setSent(true); })}>{busy ? "Mengirim…" : "Kirim ulang"}</button>
    </div>
  );
}

const headLink = "flex h-10 items-center rounded-lg px-3 text-sm font-medium hover:bg-surface-2";
const headButton = "flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-on-primary hover:bg-primary-hover";

/** `links` are the places on this page; `action` is the one button for someone signed in; `onSearch` adds a model search. */
export function StoreHeader({ name, user, links, action = ["/akun", "Akun saya"], next, onSearch, wide }) {
  const back = next ? `?next=${encodeURIComponent(next)}` : "";
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-bg">
      <a href="#isi" className="absolute left-4 top-2 z-10 -translate-y-20 rounded-lg bg-text-main px-4 py-3 text-sm font-semibold text-bg focus:translate-y-0">Langsung ke isi</a>
      <div className={cn("mx-auto flex h-15 items-center gap-1 px-4 sm:px-6", !wide && "max-w-7xl")}>
        <Logo name={name} />
        {onSearch && (
          <form role="search" className="ml-5 hidden w-60 lg:block" onSubmit={(e) => { e.preventDefault(); onSearch(new FormData(e.currentTarget).get("q")); }}>
            <SearchField name="q" label="Cari model" className="h-10" />
          </form>
        )}
        {links && <nav aria-label="Halaman ini" className="ml-auto hidden md:flex">{links.map(([href, label]) => <a key={href} href={href} className={cn(headLink, "text-text-muted hover:text-text-main")}>{label}</a>)}</nav>}
        <ThemeToggle labels={["Tampilan terang", "Tampilan gelap"]} className={cn("size-10 rounded-lg hover:bg-surface-2 dark:hover:bg-surface-2", links ? "max-md:ml-auto" : "ml-auto")} />
        {user ? <Link href={action[0]} className={headButton}>{action[1]}</Link> : (
          <>
            <Link href={`/masuk${back}`} className={headLink}>Masuk</Link>
            <Link href={`/daftar${back}`} className={headButton}>Daftar</Link>
          </>
        )}
      </div>
    </header>
  );
}

export function SearchField({ label, className, ...props }) {
  return (
    <span className="relative block">
      <Icon name="search" className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-text-muted" />
      <input {...props} type="search" aria-label={label} placeholder={label} className={cn(field, "pl-10", className)} />
    </span>
  );
}

const footLink = "inline-flex min-h-9 items-center text-text-muted hover:text-text-main hover:underline hover:underline-offset-4";
const FOOT = [
  ["Toko", [["/beli", "Beli token"], ["/#harga", "Harga paket"], ["/#model", "Daftar model"]]],
  ["Akun", [["/akun", "Akun saya"], ["/akun/kunci", "Kunci API"], ["/akun/pemakaian", "Pemakaian"]]],
  ["Bantuan", [["/akun/panduan", "Panduan API"], ["/#tanya", "Tanya jawab"], ["/akun/bantuan", "Kirim tiket"], ["/ketentuan", "Ketentuan dan privasi"]]],
];

export function StoreFooter({ name, contact }) {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto grid max-w-7xl gap-x-10 gap-y-8 px-4 py-12 text-sm sm:grid-cols-[1.6fr_repeat(3,1fr)] sm:px-6">
        <div><Logo name={name} /><p className="mt-2 max-w-xs text-text-muted">Isi dulu, pakai sampai habis.</p>{contact && <p className="mt-2 text-text-muted">Kontak: {contact}</p>}</div>
        {FOOT.map(([title, links]) => (
          <nav key={title} aria-label={title}><p className="mb-1 font-semibold">{title}</p><ul>{links.map(([href, label]) => <li key={href}><Link className={footLink} href={href}>{label}</Link></li>)}</ul></nav>
        ))}
      </div>
    </footer>
  );
}

export function Segments({ label, options, value, onChange }) {
  return (
    <div role="group" aria-label={label} className="seg flex flex-wrap rounded-lg border border-border bg-surface p-1">
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
          className="h-9 rounded-md px-3.5 text-sm font-medium text-text-muted hover:text-text-main">{text}</button>
      ))}
    </div>
  );
}

/** What one unit costs inside a package, so sizes can be compared. */
export const unitPrice = (p) => p.kind === "text" ? `${rp((p.priceIdr / p.tokenQuota) * 1e6)} per juta token paket` : `${rp(p.priceIdr / p.tokenQuota)} per ${noun(p.kind)}`;
