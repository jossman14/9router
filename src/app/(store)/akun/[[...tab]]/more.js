"use client";

import { useState } from "react";
import Button from "@/shared/components/Button";
import { api, Copy, field, Field, Loading, LoadError, Notice, panel, rp, useAction, useApi, when } from "../../ui";

export function Invite({ me }) {
  const { referralPct, loyaltyPct, loyaltyMinIdr } = me.config;
  const link = `${typeof window === "undefined" ? "" : window.location.origin}/daftar?ref=${me.user.refCode}`;
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <p className="leading-relaxed text-text-muted">
        {referralPct ? `Kamu dapat saldo ${referralPct}% dari pembayaran pertama setiap teman yang mendaftar lewat tautan ini.` : "Bonus undangan sedang tidak aktif. Tautanmu tetap mencatat teman yang mendaftar."}
      </p>
      <div className="flex items-center gap-2"><code className="min-w-0 flex-1 break-all rounded-lg bg-surface-2 px-3 py-2.5 text-sm">{link}</code><Copy text={link} /></div>
      {loyaltyPct > 0 && loyaltyMinIdr > 0 && (
        <p className="leading-relaxed text-text-muted">
          {me.discountPct > 0 ? `Potongan pelanggan setia ${me.discountPct}% aktif untuk setiap paket.` : `Setelah total pembayaranmu mencapai ${rp(loyaltyMinIdr)}, setiap paket dipotong ${loyaltyPct}%.`}
        </p>
      )}
    </div>
  );
}

const TICKET = { open: "Menunggu balasan", answered: "Sudah dibalas", closed: "Ditutup" };

export function Thread({ ticket, onReply }) {
  const { busy, error, run } = useAction();
  const [body, setBody] = useState("");
  return (
    <>
      <ul className="flex flex-col gap-4">
        {ticket.messages.map((m) => (
          <li key={m.id}><p className="text-xs text-text-muted">{m.fromAdmin ? "Admin" : "Pelanggan"}, {when(m.createdAt)}</p><p className="mt-1 whitespace-pre-wrap break-words">{m.body}</p></li>
        ))}
      </ul>
      <form className="mt-5 flex flex-col items-start gap-3" onSubmit={(e) => { e.preventDefault(); run(async () => { await onReply(body); setBody(""); }); }}>
        <textarea aria-label="Balasan" required rows={3} maxLength={4000} className={`${field} h-auto py-2.5`} value={body} onChange={(e) => setBody(e.target.value)} />
        <Notice>{error}</Notice>
        <Button type="submit" size="lg" loading={busy}>Kirim balasan</Button>
      </form>
    </>
  );
}

export function Support({ me }) {
  const list = useApi("store/tickets");
  const [ticket, setTicket] = useState(null);
  const [form, setForm] = useState({ subject: "", body: "" });
  const { busy, error, run } = useAction();
  if (ticket) {
    return (
      <div className={`${panel} p-5`}>
        <Button variant="ghost" className="mb-3 h-10" onClick={() => { setTicket(null); list.reload(); }}>Kembali ke daftar</Button>
        <h2 className="mb-4 text-lg font-semibold">{ticket.subject}</h2>
        <Thread ticket={ticket} onReply={async (body) => setTicket(await api(`store/tickets/${ticket.id}`, { body }))} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-8">
      <form className="flex max-w-xl flex-col items-start gap-3 *:w-full" onSubmit={(e) => { e.preventDefault(); run(async () => { setTicket(await api("store/tickets", form)); setForm({ subject: "", body: "" }); }); }}>
        <Field label="Judul"><input className={field} required maxLength={120} value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></Field>
        <Field label="Masalahnya apa?" hint="Jangan kirim kunci API atau kata sandi."><textarea className={`${field} h-auto py-2.5`} required rows={4} maxLength={4000} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></Field>
        <Notice>{error}</Notice>
        <Button type="submit" size="lg" loading={busy}>Kirim tiket</Button>
        {me.config.contact && <p className="text-sm text-text-muted">Kontak langsung: {me.config.contact}</p>}
      </form>
      <section>
        <h2 className="text-lg font-semibold">Tiket saya</h2>
        {!list.data ? (list.error ? <LoadError error={list.error} reload={list.reload} /> : <Loading what="tiket" />)
          : !list.data.tickets.length ? <p className="mt-2 text-text-muted">Belum ada tiket.</p> : (
            <ul className={`${panel} mt-3 divide-y divide-border-subtle`}>
              {list.data.tickets.map((t) => (
                <li key={t.id}><button type="button" className="flex min-h-12 w-full flex-wrap justify-between gap-2 px-4 py-3 text-left text-sm hover:bg-surface-2" onClick={() => run(async () => setTicket(await api(`store/tickets/${t.id}`)))}>
                  <span className="font-medium">{t.subject}</span><span className="text-text-muted">{TICKET[t.status]}, {when(t.updatedAt)}</span>
                </button></li>
              ))}
            </ul>
          )}
      </section>
    </div>
  );
}

export function Settings({ me, reloadMe }) {
  const profile = useAction();
  const secret = useAction();
  const [name, setName] = useState(me.user.name);
  const [pw, setPw] = useState({ currentPassword: "", password: "" });
  const [msg, setMsg] = useState("");
  return (
    <div className="flex max-w-md flex-col gap-10">
      <Notice tone="success">{msg}</Notice>
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); profile.run(async () => { await api("store/me", { name }, "PATCH"); setMsg("Nama disimpan."); reloadMe(); }); }}>
        <Field label="Email"><input className={field} value={me.user.email} readOnly /></Field>
        <Field label="Nama"><input className={field} required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Notice>{profile.error}</Notice>
        <Button type="submit" size="lg" loading={profile.busy}>Simpan nama</Button>
      </form>
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); secret.run(async () => { await api("store/password", pw); setPw({ currentPassword: "", password: "" }); setMsg("Kata sandi diganti. Perangkat lain sudah dikeluarkan."); }); }}>
        <h2 className="text-lg font-semibold">Ganti kata sandi</h2>
        <Field label="Kata sandi lama"><input className={field} type="password" required autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></Field>
        <Field label="Kata sandi baru" hint="Minimal 8 karakter."><input className={field} type="password" required minLength={8} maxLength={72} autoComplete="new-password" value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} /></Field>
        <Notice>{secret.error}</Notice>
        <Button type="submit" size="lg" variant="secondary" loading={secret.busy}>Ganti kata sandi</Button>
      </form>
    </div>
  );
}
