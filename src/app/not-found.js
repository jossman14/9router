import Link from "next/link";
import StoreLayout, { generateMetadata as storeMetadata } from "./(store)/layout";
import { Logo } from "./(store)/ui";
import { getStoreConfig } from "@/lib/store/config";

export const dynamic = "force-dynamic";
export const generateMetadata = async () => ({ ...(await storeMetadata()), title: "Halaman tidak ditemukan" });

export default async function NotFound() {
  const { storeName } = await getStoreConfig();
  return (
    <StoreLayout>
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-start justify-center px-5 py-12">
        <Logo name={storeName} />
        <h1 className="mt-10 text-4xl sm:text-5xl">Halaman ini tidak ada</h1>
        <p className="mt-4 text-lg text-text-muted">Tautannya mungkin salah ketik atau sudah dipindah.</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/" className="flex h-12 items-center rounded-lg bg-primary px-6 font-semibold text-on-primary hover:bg-primary-hover">Ke halaman depan</Link>
          <Link href="/akun" className="flex h-12 items-center rounded-lg border border-border px-6 font-semibold hover:bg-surface-2">Buka akun</Link>
        </div>
      </main>
    </StoreLayout>
  );
}
