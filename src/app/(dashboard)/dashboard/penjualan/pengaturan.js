"use client";

import { useState } from "react";
import Button from "@/shared/components/Button";
import { api, field, Field, Notice, panel, tok, useAction, useApi } from "@/app/(store)/ui";
import { More, Ready } from "./bagian";

export default function Config({ onChange }) {
  const source = useApi("sales/config");
  const catalog = useApi("sales/catalog");
  return <Ready source={source} what="pengaturan">{(data) => <ConfigForm onSaved={onChange} initial={data} packages={catalog.data?.packages || []} />}</Ready>;
}

function ConfigForm({ onSaved, initial, packages }) {
  const [form, setForm] = useState(initial);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  const set = (key, value) => { setSaved(false); setForm({ ...form, [key]: value }); };
  const text = (key, label, hint, rows) => <Field label={label} hint={hint}>{rows ? <textarea className={`${field} h-auto py-2.5`} rows={rows} value={form[key]} onChange={(e) => set(key, e.target.value)} /> : <input className={field} value={form[key]} onChange={(e) => set(key, e.target.value)} />}</Field>;
  const num = (key, label, hint) => <Field label={label} hint={hint}><input className={field} type="number" required value={form[key]} onChange={(e) => set(key, Number(e.target.value))} /></Field>;
  const readQris = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => set("qrisImage", reader.result);
    reader.readAsDataURL(file);
  };
  return (
    <form className="flex max-w-3xl flex-col gap-6" onSubmit={(e) => { e.preventDefault(); run(async () => { setForm(await api("sales/config", form)); setSaved(true); onSaved(); }); }}>
      <section className={`${panel} flex flex-col gap-4 p-4 sm:p-6`}>
        <div><h2 className="text-lg font-semibold">Pembayaran</h2>
        <p className="mt-1 text-sm text-text-muted">{initial.autoPay ? "QRIS otomatis lewat bayar.nusawangsa.com aktif. Pesanan lunas sendiri." : "QRIS otomatis belum aktif. Isi salah satu di bawah; selama keduanya kosong, pelanggan tidak bisa membuat pesanan."}</p></div>
        {num("minTopupIdr", "Isi saldo minimal (Rp)")}
        <More open={!initial.autoPay} label={`Pembayaran manual${initial.autoPay ? " (hanya dipakai kalau QRIS otomatis mati)" : ""}`}>
        <div className="flex flex-col gap-4">
        <Field label="Gambar QRIS" hint="PNG, JPG, atau WebP, maksimal 500 KB."><input type="file" accept="image/png,image/jpeg,image/webp" className="text-sm" onChange={(e) => readQris(e.target.files[0])} /></Field>
        {form.qrisImage && <div className="flex items-end gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- local data URL preview */}
          <img src={form.qrisImage} alt="QRIS yang dipakai sekarang" width={160} height={160} className="size-40 rounded-lg bg-white object-contain p-2" /><Button variant="outline" className="h-10" onClick={() => set("qrisImage", "")}>Hapus gambar</Button></div>}
        {text("payInstructions", "Rekening atau petunjuk bayar", "Nama bank, nomor rekening, dan nama pemilik.", 3)}
        </div>
        </More>
      </section>
      <section className={`${panel} flex flex-col gap-4 p-4 sm:p-6`}>
        <h2 className="text-lg font-semibold">Toko</h2>
        <label className="flex h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-5 accent-primary" checked={form.open} onChange={(e) => set("open", e.target.checked)} />Terima pendaftaran dan pesanan</label>
        {text("storeName", "Nama toko")}
        {text("contact", "Kontak pelanggan", "Nomor WhatsApp, Telegram, atau email.")}
        {text("announcement", "Pengumuman", "Tampil di toko dan akun pelanggan. Kosongkan kalau tidak perlu.", 2)}
      </section>
      <section className={`${panel} flex flex-col gap-4 p-4 sm:p-6`}>
        <h2 className="text-lg font-semibold">Batas dan bonus</h2>
        {num("freeDailyRequests", "Permintaan gratis per hari", "Untuk model yang ditandai gratis, per pelanggan.")}
        {num("maxKeys", "Kunci API per pelanggan")}
        <Field label="Paket hadiah pendaftaran" hint={initial.mail ? "Diberikan setelah email diverifikasi. Satu orang tetap bisa punya banyak email, jadi pilih paket kecil." : "Pengiriman email belum aktif, jadi satu orang bisa mendaftar berkali-kali. Pilih paket kecil."}><select className={field} value={form.signupPackageId} onChange={(e) => set("signupPackageId", e.target.value)}><option value="">Tidak ada</option>{packages.map((p) => <option key={p.id} value={p.id}>{p.name}, {tok(p.tokenQuota)} token</option>)}</select></Field>
        {num("referralPct", "Bonus undangan (%)", "Dari pembayaran pertama teman yang diundang. 0 berarti mati.")}
        {num("loyaltyMinIdr", "Total pembayaran untuk jadi pelanggan setia (Rp)")}
        {num("loyaltyPct", "Potongan paket pelanggan setia (%)", "0 berarti mati. Jangan melebihi untung paketmu: paket yang untung 28% sudah rugi kalau dipotong 22%.")}
      </section>
      <div className={`${panel} sticky bottom-3 z-10 flex flex-wrap items-center gap-3 p-3 shadow-lg`}><Button type="submit" size="lg" loading={busy}>Simpan pengaturan</Button><div className="min-w-0 flex-1"><Notice>{error}</Notice>{saved && <Notice tone="success">Pengaturan disimpan.</Notice>}</div></div>
    </form>
  );
}
