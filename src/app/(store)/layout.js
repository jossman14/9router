import { Archivo } from "next/font/google";
import { getStoreConfig } from "@/lib/store/config";
import "./store.css";

// One family, two widths: expanded for headings and readouts, normal for text.
const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-store" });

export async function generateMetadata() {
  const { storeName } = await getStoreConfig();
  return { title: `${storeName}: token AI prabayar`, description: "Beli token, buat kunci API, dan pakai banyak model AI lewat satu alamat. Bayar di muka, tanpa tagihan bulanan." };
}

export default function StoreLayout({ children }) {
  return <div lang="id" className={`${archivo.variable} store min-h-dvh bg-bg text-text-main`}>{children}</div>;
}
