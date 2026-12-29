"use client";

import { useState } from "react";
import Link from "next/link";
import Button from "@/shared/components/Button";
import { AuthFrame } from "./pages";
import { api, field, Field, Notice, useAction, useApi } from "./ui";

// Only a page on this site. Let the browser parse it: "//evil", "/\evil" and "/<tab>/evil" all leave the site.
const safeNext = (v) => {
  try {
    const url = new URL(v || "/akun", window.location.origin);
    return url.origin === window.location.origin ? url.href : "/akun";
  } catch {
    return "/akun";
  }
};

export default function AuthForm({ mode, next, refCode }) {
  const signup = mode === "daftar";
  const { data } = useApi("store/info");
  const { busy, error, run } = useAction();
  const [form, setForm] = useState({ name: "", email: "", password: "", ref: refCode || "" });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const closed = signup && data && !data.config.open;

  const submit = async (e) => {
    e.preventDefault();
    if (await run(() => api(signup ? "store/register" : "store/login", form))) window.location.assign(safeNext(next));
  };

  return (
    <AuthFrame title={signup ? "Buat akun" : "Masuk"} foot={<>
      {signup ? "Sudah punya akun? " : "Belum punya akun? "}
      <Link className="font-semibold underline underline-offset-4" href={signup ? "/masuk" : "/daftar"}>{signup ? "Masuk" : "Daftar"}</Link>
      {!signup && <p className="mt-3 text-text-muted">Pengelola toko? <Link className="underline underline-offset-4" href="/login">Masuk sebagai admin</Link></p>}
    </>}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {closed && <Notice tone="info">Pendaftaran sedang ditutup.</Notice>}
        {signup && <Field label="Nama"><input className={field} value={form.name} onChange={set("name")} autoComplete="name" maxLength={60} /></Field>}
        <Field label="Email" hint={signup && data?.config.mail ? "Kami kirim tautan verifikasi ke alamat ini." : undefined}><input className={field} type="email" required value={form.email} onChange={set("email")} autoComplete="email" /></Field>
        <Field label="Kata sandi" hint={signup ? "Minimal 8 karakter." : undefined}>
          <input className={field} type="password" required minLength={signup ? 8 : undefined} maxLength={72} value={form.password} onChange={set("password")} autoComplete={signup ? "new-password" : "current-password"} />
        </Field>
        {signup && refCode && <p className="text-sm text-text-muted">Kamu diundang dengan kode {refCode}.</p>}
        <Notice>{error}</Notice>
        <Button type="submit" size="lg" loading={busy} disabled={closed} fullWidth>{signup ? "Buat akun" : "Masuk"}</Button>
        {signup
          ? <p className="text-sm text-text-muted">Dengan mendaftar kamu menyetujui <Link className="underline" href="/ketentuan">ketentuan dan privasi</Link>.</p>
          : <Link className="self-start text-sm underline underline-offset-4" href="/lupa-sandi">Lupa kata sandi?</Link>}
      </form>
    </AuthFrame>
  );
}
