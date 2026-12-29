"use client";

import { useState } from "react";
import Link from "next/link";
import Button from "@/shared/components/Button";
import { api, field, Field, Notice, panel, useAction, useApi } from "./ui";

// Only a page on this site. Let the browser parse it: "//evil", "/\evil" and "/<tab>/evil" all leave the site.
const safeNext = (v) => {
  try {
    const url = new URL(v || "/akun", window.location.origin);
    return url.origin === window.location.origin ? url.pathname + url.search : "/akun";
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
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <Link href="/beli" className="mb-6 text-lg font-bold tracking-tight">{data?.config.storeName || "Jossman"}</Link>
      <form onSubmit={submit} className={`${panel} flex flex-col gap-4 p-5 sm:p-7`}>
        <h1 className="text-2xl font-bold tracking-tight">{signup ? "Buat akun" : "Masuk"}</h1>
        {closed && <Notice tone="info">Pendaftaran sedang ditutup.</Notice>}
        {signup && <Field label="Nama"><input className={field} value={form.name} onChange={set("name")} autoComplete="name" maxLength={60} /></Field>}
        <Field label="Email"><input className={field} type="email" required value={form.email} onChange={set("email")} autoComplete="email" /></Field>
        <Field label="Kata sandi" hint={signup ? "Minimal 8 karakter." : undefined}>
          <input className={field} type="password" required minLength={signup ? 8 : undefined} maxLength={72} value={form.password} onChange={set("password")} autoComplete={signup ? "new-password" : "current-password"} />
        </Field>
        {signup && refCode && <p className="text-sm text-text-muted">Kamu diundang dengan kode {refCode}.</p>}
        <Notice>{error}</Notice>
        <Button type="submit" size="lg" loading={busy} disabled={closed} fullWidth>{signup ? "Buat akun" : "Masuk"}</Button>
        {signup
          ? <p className="text-sm text-text-muted">Dengan mendaftar kamu menyetujui <Link className="underline" href="/ketentuan">ketentuan dan privasi</Link>.</p>
          : <p className="text-sm text-text-muted">Lupa kata sandi? Hubungi admin{data?.config.contact ? `: ${data.config.contact}` : ""}.</p>}
      </form>
      <p className="mt-5 text-sm">
        {signup ? "Sudah punya akun? " : "Belum punya akun? "}
        <Link className="font-semibold text-primary underline" href={signup ? "/masuk" : "/daftar"}>{signup ? "Masuk" : "Daftar"}</Link>
      </p>
    </main>
  );
}
