import { Archivo } from "next/font/google";
import { DEFAULTS, getStoreConfig, publicUrl } from "@/lib/store/config";
import "./store.css";

// One family, two widths: expanded for headings and readouts, normal for text.
const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-store" });

export async function generateMetadata() {
  const { storeName } = await getStoreConfig();
  const title = `${storeName}: token AI prabayar`;
  const description = "Beli token, buat kunci API, dan pakai banyak model AI lewat satu alamat. Bayar di muka, tanpa tagihan bulanan.";
  // The preview picture carries the default name; a renamed store goes without it.
  const images = storeName === DEFAULTS.storeName ? [{ url: "/toko/og.png", width: 1200, height: 630 }] : [];
  return {
    title, description, metadataBase: publicUrl() ? new URL(publicUrl()) : undefined,
    openGraph: { title, description, images, siteName: storeName, locale: "id_ID", type: "website" },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

export default function StoreLayout({ children }) {
  return <div lang="id" className={`${archivo.variable} store min-h-dvh bg-bg text-text-main`}>{children}</div>;
}
