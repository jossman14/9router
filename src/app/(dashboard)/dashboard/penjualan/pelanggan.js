"use client";

import { useState } from "react";
import Button from "@/shared/components/Button";
import { api, Copy, field, Field, Notice, panel, rp, rpMicro, tok, useAction, useApi, when } from "@/app/(store)/ui";
import { Thread } from "@/app/(store)/akun/[[...tab]]/more";
import { Dialog, Ready, Section } from "./bagian";

export function Customers({ onChange }) {
  const [q, setQ] = useState("");
  const source = useApi(`sales/customers?q=${encodeURIComponent(q)}`);
  const { busy, error, run } = useAction();
  const [edit, setEdit] = useState(null); // { id, kind: "balance" | "password", value, note }
  const [msg, setMsg] = useState("");
  const act = (path, body, done) => run(async () => { await api(path, body); setMsg(done); setEdit(null); source.reload(); onChange(); });
  return (
    <Section title="Pelanggan">
      <div className="mb-4 mt-4 max-w-sm"><Field label="Cari email atau nama"><input className={field} type="search" value={q} onChange={(e) => setQ(e.target.value)} /></Field></div>
      <Notice tone="success">{msg}</Notice><Notice>{error}</Notice>
      <Ready source={source} what="pelanggan">{({ customers }) => !customers.length ? <p className="text-text-muted">{q ? "Tidak ada yang cocok." : "Belum ada pelanggan yang mendaftar."}</p> : (
        <ul className="mt-2 divide-y divide-border-subtle border-t border-border-subtle">
          {customers.map((c) => (
            <li key={c.id} className="py-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="mr-auto min-w-0 text-sm"><span className="break-all font-semibold">{c.email}</span>{!c.isActive && <span className="text-danger"> (dinonaktifkan)</span>}{!c.emailVerifiedAt && <span className="text-text-muted"> (email belum diverifikasi)</span>}<span className="block tabular-nums text-text-muted">Saldo {rpMicro(c.balanceMicro)}, token paket {tok(c.tokensLeft)}, daftar {when(c.createdAt)}</span></span>
                <Button variant="outline" className="h-10" onClick={() => setEdit({ id: c.id, kind: "balance", value: "", note: "" })}>Ubah saldo</Button>
                <details className="relative">
                  <summary className="flex h-10 cursor-pointer items-center rounded-lg border border-border px-4 text-sm font-semibold hover:bg-surface-2">Lainnya<span className="sr-only"> untuk {c.email}</span></summary>
                  <div className="absolute right-0 z-10 mt-1 flex w-56 flex-col rounded-lg border border-border bg-surface p-1 shadow-lg">
                {!c.emailVerifiedAt && <Button variant="ghost" className="h-10" disabled={busy} onClick={() => act(`sales/customers/${c.id}/verify`, {}, "Email ditandai terverifikasi.")}>Tandai terverifikasi</Button>}
                <Button variant="ghost" className="h-10" onClick={() => setEdit({ id: c.id, kind: "password", value: "" })}>Reset kata sandi</Button>
                <Button variant="ghost" className="h-10" disabled={busy} onClick={() => { if (!c.isActive || confirm(`Nonaktifkan ${c.email}? Semua kuncinya langsung berhenti.`)) act(`sales/customers/${c.id}/active`, { isActive: !c.isActive }, c.isActive ? "Pelanggan dinonaktifkan." : "Pelanggan diaktifkan."); }}>{c.isActive ? "Nonaktifkan" : "Aktifkan"}</Button>
                  </div>
                </details>
              </div>
              {edit?.id === c.id && (
                <form className="mt-4 flex flex-wrap items-end gap-3 border-t border-border pt-4" onSubmit={(e) => { e.preventDefault(); if (edit.kind === "balance") act(`sales/customers/${c.id}/balance`, { amountIdr: Number(edit.value), note: edit.note }, "Saldo diubah."); else act(`sales/customers/${c.id}/password`, { password: edit.value }, "Kata sandi diganti. Kirimkan ke pelanggan dan minta segera diganti."); }}>
                  {edit.kind === "balance" ? <>
                    <Field label="Tambah saldo (Rp)" hint="Pakai minus untuk mengurangi."><input className={field} type="number" required value={edit.value} onChange={(e) => setEdit({ ...edit, value: e.target.value })} /></Field>
                    <Field label="Alasan" hint="Terlihat oleh pelanggan."><input className={field} maxLength={200} value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></Field>
                  </> : <Field label="Kata sandi sementara" hint="Minimal 8 karakter."><input className={field} required minLength={8} maxLength={72} autoComplete="off" value={edit.value} onChange={(e) => setEdit({ ...edit, value: e.target.value })} /></Field>}
                  <Button type="submit" size="lg" loading={busy}>Simpan</Button><Button size="lg" variant="ghost" onClick={() => setEdit(null)}>Batal</Button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}</Ready>
    </Section>
  );
}

export function Codes() {
  const source = useApi("sales/codes");
  const catalog = useApi("sales/catalog");
  const { busy, error, run } = useAction();
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ amountIdr: 10000, packageId: "", maxUses: 1, days: 30 });
  const num = (key, label, hint) => <Field label={label} hint={hint}><input className={field} type="number" min={0} required value={form[key]} onChange={(e) => setForm({ ...form, [key]: Number(e.target.value) })} /></Field>;
  return (
    <Section title="Kode hadiah" note="Bagikan kode ini ke pelanggan. Mereka menukarnya di halaman Saldo untuk mendapat saldo atau paket." action={<Button size="lg" onClick={() => setAdding(true)}>Buat kode</Button>}>
      {adding && <Dialog onClose={() => setAdding(false)} title="Buat kode">
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run(async () => { await api("sales/codes", form); setAdding(false); source.reload(); }); }}>
        {num("amountIdr", "Saldo yang didapat (Rp)")}
        <Field label="Paket yang didapat (opsional)"><select className={field} value={form.packageId} onChange={(e) => setForm({ ...form, packageId: e.target.value })}><option value="">Tidak ada</option>{catalog.data?.packages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        {num("maxUses", "Bisa dipakai berapa kali", "Setiap pelanggan hanya bisa memakai sekali.")}
        {num("days", "Berlaku (hari)", "0 berarti tanpa batas waktu.")}
        <div className="flex flex-col items-start gap-3 sm:col-span-2"><Notice>{error}</Notice><Button type="submit" size="lg" loading={busy}>Buat kode</Button></div>
      </form>
      </Dialog>}
      {!adding && error && <div className="mt-4"><Notice>{error}</Notice></div>}
      <Ready source={source} what="kode">{({ codes }) => !codes.length ? <p className="mt-6 text-sm text-text-muted">Belum ada kode.</p> : (
        <ul className="mt-4 divide-y divide-border-subtle border-t border-border-subtle">
          {codes.map((c) => (
            <li key={c.code} className="flex flex-wrap items-center gap-3 py-4 text-sm">
              <span className="mr-auto min-w-0"><code className="break-all font-semibold">{c.code}</code><span className="block text-text-muted">{[c.amountIdr > 0 && rp(c.amountIdr), c.packageName].filter(Boolean).join(" + ")}, terpakai {c.usedCount} dari {c.maxUses}{c.expiresAt && `, sampai ${when(c.expiresAt)}`}</span></span>
              <Copy text={c.code} />
              {c.usedCount < c.maxUses && <Button variant="ghost" className="h-10" disabled={busy} onClick={() => run(async () => { await api("sales/codes/revoke", { code: c.code }); source.reload(); })}>Hentikan</Button>}
            </li>
          ))}
        </ul>
      )}</Ready>
    </Section>
  );
}

const TICKET = { open: "Perlu dibalas", answered: "Sudah dibalas", closed: "Ditutup" };

export function Tickets({ onChange }) {
  const source = useApi("sales/tickets");
  const { busy, error, run } = useAction();
  const [ticket, setTicket] = useState(null);
  const back = () => { setTicket(null); source.reload(); onChange(); };
  if (ticket) {
    return (
      <div className={`${panel} max-w-3xl p-5`}>
        <div className="mb-4 flex flex-wrap items-center gap-2"><Button variant="ghost" className="h-10" onClick={back}>Kembali ke daftar</Button>{ticket.status !== "closed" && <Button variant="outline" className="h-10" disabled={busy} onClick={() => run(async () => { await api(`sales/tickets/${ticket.id}/close`, {}); back(); })}>Tutup tiket</Button>}</div>
        <h2 className="mb-4 text-lg font-semibold">{ticket.subject}</h2>
        <Thread ticket={ticket} onReply={async (body) => { setTicket(await api(`sales/tickets/${ticket.id}`, { body })); onChange(); }} />
      </div>
    );
  }
  return (
    <Section title="Tiket pelanggan">
      <Notice>{error}</Notice>
      <Ready source={source} what="tiket">{({ tickets }) => !tickets.length ? <p className="mt-4 text-sm text-text-muted">Belum ada tiket dari pelanggan.</p> : (
        <ul className="mt-4 divide-y divide-border-subtle border-t border-border-subtle">
          {tickets.map((t) => <li key={t.id}><button type="button" className="flex min-h-12 w-full flex-wrap justify-between gap-2 px-2 py-3 text-left text-sm hover:bg-surface-2" onClick={() => run(async () => setTicket(await api(`sales/tickets/${t.id}`)))}><span><span className="font-medium">{t.subject}</span><span className="block text-text-muted">{t.email}</span></span><span className="text-text-muted">{TICKET[t.status]}, {when(t.updatedAt)}</span></button></li>)}
        </ul>
      )}</Ready>
    </Section>
  );
}
