"use client";

// Pages reached from an email, and the frame they share with sign-in and sign-up.
import { useEffect, useState } from "react";
import Link from "next/link";
import Button from "@/shared/components/Button";
import { api, Art, field, Field, Loading, Logo, Notice, PasswordInput, useAction, useApi } from "./ui";

export function AuthFrame({ title, children, foot }) {
  const { data } = useApi("store/info");
  const name = data?.config.storeName || "Setrum";
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <aside className="hidden flex-col justify-between overflow-hidden bg-primary p-12 text-on-primary lg:flex">
        <Logo name={name} />
        <Art name="colok" size={480} eager className="plug-in mx-auto w-full max-w-md" />
        <p className="wide max-w-lg text-5xl leading-[1.02]">Bayar di muka. Pakai sampai habis.</p>
      </aside>
      <main id="isi" className="mx-auto rise flex w-full max-w-md flex-col justify-center px-5 py-10">
        <div className="mb-8 lg:hidden"><Logo name={name} /></div>
        <h1 className="text-3xl">{title}</h1>
        <div className="mt-6 flex flex-col gap-4">{typeof children === "function" ? children(data?.config) : children}</div>
        {foot && <div className="mt-6 text-sm">{foot}</div>}
      </main>
    </div>
  );
}

const linkCls = "font-semibold underline underline-offset-4";
const linkToken = () => new URLSearchParams(window.location.hash.slice(1)).get("token") || "";

export function Forgot() {
  const { busy, error, run } = useAction();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  return (
    <AuthFrame title="Lupa kata sandi" foot={<Link className={linkCls} href="/masuk">Kembali ke halaman masuk</Link>}>
      {(config) => config && !config.mail ? <p className="text-text-muted">Reset lewat email belum tersedia. {config.contact ? `Hubungi ${config.contact}.` : "Coba lagi nanti."}</p>
        : sent ? <p role="status" className="leading-relaxed">Kalau <b>{email}</b> terdaftar, tautan untuk membuat kata sandi baru sudah kami kirim. Tautan berlaku 1 jam. Cek juga folder spam.</p> : (
          <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); run(async () => { await api("store/forgot", { email }); setSent(true); }); }}>
            <Field label="Email akunmu"><input className={field} type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            <Notice>{error}</Notice>
            <Button type="submit" size="lg" loading={busy} fullWidth>Kirim tautan</Button>
          </form>
        )}
    </AuthFrame>
  );
}

export function Reset() {
  const { busy, error, run } = useAction();
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  return (
    <AuthFrame title="Buat kata sandi baru" foot={!done && <Link className={linkCls} href="/lupa-sandi">Minta tautan baru</Link>}>
      {done ? (
        <>
          <p role="status">Kata sandi sudah diganti. Semua perangkat lain sudah dikeluarkan.</p>
          <Link href="/masuk" className="flex h-11 items-center justify-center rounded-lg bg-primary font-semibold text-on-primary hover:bg-primary-hover">Masuk</Link>
        </>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); run(async () => {
          await api("store/reset", { token: linkToken(), password });
          window.history.replaceState(null, "", window.location.pathname); setDone(true);
        }); }}>
          <Field label="Kata sandi baru" hint="Minimal 8 karakter."><PasswordInput required minLength={8} maxLength={72} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <Notice>{error}</Notice>
          <Button type="submit" size="lg" loading={busy} fullWidth>Simpan kata sandi</Button>
        </form>
      )}
    </AuthFrame>
  );
}

export function Verify() {
  const [state, setState] = useState(null);
  useEffect(() => {
    api("store/verify", { token: linkToken() }).then(() => setState("ok"), (e) => setState(e.message));
  }, []);
  return (
    <AuthFrame title="Verifikasi email">
      {!state ? <Loading what="hasil verifikasi" /> : state === "ok" ? (
        <>
          <Art name="lunas" size={200} />
          <p role="status">Emailmu sudah terverifikasi. Kamu bisa membeli token dan membuat kunci API.</p>
          <Link href="/beli" className="flex h-11 items-center justify-center rounded-lg bg-primary font-semibold text-on-primary hover:bg-primary-hover">Beli token</Link>
          <Link href="/akun" className="text-center text-sm font-semibold underline underline-offset-4">Buka akun</Link>
        </>
      ) : <><Notice>{state}</Notice><p className="text-sm text-text-muted">Masuk ke akunmu, lalu tekan “Kirim ulang” untuk mendapat tautan baru.</p><Link className={linkCls} href="/akun">Buka akun</Link></>}
    </AuthFrame>
  );
}
