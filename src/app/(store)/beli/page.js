import { shopData } from "../shop-data";
import Buy from "./buy";

export const dynamic = "force-dynamic";
export const metadata = { title: "Beli token" };

export default async function Page({ searchParams }) {
  const [data, query] = await Promise.all([shopData(), searchParams]);
  return <Buy {...data} wanted={{ paket: String(query.paket || ""), jumlah: Number(query.jumlah) || 1, saldo: Number(query.saldo) || 0 }} />;
}
