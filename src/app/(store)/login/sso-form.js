"use client";

// Only for SSO, or a dashboard without an admin email. Everyone else signs in at /masuk.
import { useEffect, useState } from "react";
import Link from "next/link";
import Button from "@/shared/components/Button";
import { AuthFrame } from "../pages";
import { field, Field, Loading, Notice, PasswordInput } from "../ui";

const DASHBOARD = "/dashboard";

async function post(url, body, method = "POST") {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
}

export default function LoginPage() {
  const [auth, setAuth] = useState(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const id = setInterval(() => setWait((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [wait]);

  useEffect(() => {
    fetch("/api/auth/status", { signal: AbortSignal.timeout(5000) })
      .then((r) => (r.ok ? r.json() : {}))
      .then((d) => (d.authenticated === true || d.requireLogin === false ? window.location.replace(DASHBOARD) : setAuth(d)))
      .catch(() => setAuth({})); // the password form still works
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { ok, status, data } = await post("/api/auth/login", { email, password });
      if (ok) return window.location.assign(DASHBOARD);
      if (status === 401) setError("Email atau kata sandi salah.");
      else if (status === 429) {
        setError("Terlalu banyak percobaan.");
        setWait(Number(data.retryAfter) || 60);
      } else setError(data.error || "Tidak bisa masuk. Coba lagi.");
    } catch {
      setError("Tidak bisa menghubungi server. Coba lagi.");
    } finally {
      setBusy(false);
    }
    return undefined;
  };

  const foot = <>Pelanggan? <Link className="font-semibold underline underline-offset-4" href="/masuk">Masuk di sini</Link></>;
  if (!auth) return <AuthFrame title="Masuk admin" foot={foot}><Loading what="cara masuk" /></AuthFrame>;

  const sso = ["sso", "oidc", "saml", "both"].includes(auth.authMode);
  const type = auth.ssoType || (auth.authMode === "saml" ? "saml" : "oidc");
  const ready = sso && (type === "saml" ? auth.samlConfigured : auth.oidcConfigured);

  return (
    <AuthFrame title="Masuk admin" foot={foot}>
      {ready && <Button type="button" size="lg" fullWidth variant={auth.authMode === "both" ? "secondary" : "primary"} onClick={() => window.location.assign(`/api/auth/${type}/start`)}>{type === "saml" ? auth.samlLoginLabel : auth.oidcLoginLabel}</Button>}
      {(!ready || auth.authMode === "both") && (
        <form onSubmit={submit} className="flex flex-col gap-4">
          {auth.adminEmail && <Field label="Email"><input className={field} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" /></Field>}
          <Field label="Kata sandi"><PasswordInput required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></Field>
          <Notice>{error}</Notice>
          <Button type="submit" size="lg" fullWidth loading={busy} disabled={wait > 0}>{wait > 0 ? `Tunggu ${wait} detik` : "Masuk"}</Button>
          <p className="text-sm text-text-muted">Lupa kata sandi admin? Atur ulang dari komputer server: buka <code>9router</code>, pilih Settings, lalu Reset Password.</p>
        </form>
      )}
      {!sso ? null : !ready && <p className="text-sm text-text-muted">Login {type.toUpperCase()} aktif, tetapi pengaturannya belum lengkap.</p>}
    </AuthFrame>
  );
}
