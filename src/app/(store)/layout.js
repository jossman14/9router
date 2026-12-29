import { getStoreConfig } from "@/lib/store/config";

export async function generateMetadata() {
  const { storeName } = await getStoreConfig();
  return { title: `${storeName}: akses model AI bayar per token`, description: "Beli token, buat kunci API, dan pakai banyak model AI lewat satu alamat." };
}

export default function StoreLayout({ children }) {
  return <div className="min-h-dvh bg-bg text-text-main">{children}</div>;
}
