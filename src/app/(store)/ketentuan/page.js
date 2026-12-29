import Link from "next/link";
import { getStoreConfig } from "@/lib/store/config";

export const dynamic = "force-dynamic";

const SECTIONS = [
  ["Yang kamu beli", "Token untuk memakai model AI lewat API kami. Token input dan output dihitung dari pemakaian yang dilaporkan penyedia model, atau diperkirakan jika penyedia tidak melaporkannya. Paket berisi token paket: setiap token input dan output memotong paket sebanyak angka × model itu di daftar model. Jumlah token per model di halaman beli adalah perkiraan untuk 3 token input per 1 token output."],
  ["Gambar, video, suara, dan musik", "Harganya per satuan yang tertulis di daftar model: per hasil (gambar, video, audio, atau lagu), per detik, atau per 1.000 karakter yang dibacakan (dibulatkan ke atas). Biayanya dipotong saat permintaan dikirim. Gambar dan video bisa memakai satu hasil dari paket yang mencakup modelnya, kalau tidak dari saldo; suara dan musik selalu dari saldo. Kalau pembuatan gagal, potongannya dikembalikan otomatis; untuk video dan musik, saat statusnya kamu cek atau paling lambat beberapa jam kemudian. Tautan hasil berlaku 14 hari, jadi unduh dan simpan sendiri filenya. Kamu bertanggung jawab atas isi yang kamu minta dan hasil yang kamu pakai, termasuk hak atas teks, lirik, dan suara yang dipakai atau ditiru."],
  ["Masa aktif dan kuota", "Sebagian paket membatasi pemakaian per 7 hari sejak paket aktif. Token paket hangus saat masa aktif paket berakhir. Saldo tidak punya masa kedaluwarsa. Paket yang lebih dulu berakhir dipakai lebih dulu, lalu saldo. Token paket berlaku untuk model bertanda Paket, atau model yang tertulis pada paketnya; model lain memakai saldo."],
  ["Pembayaran", "Bayar persis sebesar nominal yang tertera. Pembayaran QRIS dikenali otomatis; cara bayar lain diperiksa penjual. Isi saldo bertambah sebesar yang benar-benar dibayar. Pesanan yang tidak dibayar batal sendiri: QRIS dalam 15 menit, cara lain dalam 24 jam."],
  ["Ketersediaan model", "Model berasal dari penyedia pihak ketiga dan bisa berubah, melambat, atau berhenti. Jika sebuah model dihapus dari katalog, tokenmu tetap bisa dipakai untuk model lain yang termasuk dalam paket. Harga model mengikuti penyedianya dan bisa berubah; yang berlaku adalah harga dan angka × di daftar model saat permintaan dikirim. Sebagian model punya biaya minimum per permintaan, dan jumlahnya tertulis di daftar itu."],
  ["Pemakaian yang dilarang", "Jangan memakai layanan untuk kegiatan yang melanggar hukum, menyerang sistem lain, atau membagikan kunci API secara terbuka. Akun yang melanggar bisa dinonaktifkan."],
  ["Data yang kami simpan", "Email, nama, waktu verifikasi email, kata sandi dalam bentuk hash, riwayat pesanan, isi tiket bantuan, dan catatan pemakaian (model, jumlah token, waktu). Sistem juga dapat menyimpan cuplikan permintaan dan jawaban untuk menelusuri gangguan. Isi permintaanmu diteruskan ke penyedia model yang menjawabnya. Nomor dan nominal pesanan diteruskan ke layanan pembayaran kami, dan alamat emailmu dipakai untuk mengirim tautan verifikasi dan reset kata sandi."],
  ["Penghapusan akun", "Kirim tiket di halaman Bantuan pada akunmu untuk meminta akun dan datamu dihapus."],
];

export const metadata = { title: "Ketentuan dan privasi" };

export default async function Terms() {
  const { storeName, contact } = await getStoreConfig();
  return (
    <main id="isi" className="mx-auto max-w-2xl px-5 py-12">
      <Link href="/" className="inline-flex h-11 items-center text-sm font-semibold underline underline-offset-4">Kembali ke {storeName}</Link>
      <h1 className="mt-6 text-4xl">Ketentuan dan privasi</h1>
      {SECTIONS.map(([title, body]) => (
        <section key={title} className="mt-8">
          <h2 className="text-xl">{title}</h2>
          <p className="mt-2 leading-relaxed text-text-muted">{body}</p>
        </section>
      ))}
      {contact && <p className="mt-10 text-text-muted">Kontak: {contact}</p>}
    </main>
  );
}
