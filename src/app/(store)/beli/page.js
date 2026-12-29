import { cookies } from "next/headers";
import { listPackages } from "@/lib/store/orders";
import { listPrices } from "@/lib/store/reports";
import { getStoreConfig, manualPay, publicUrl } from "@/lib/store/config";
import { gatewayOn } from "@/lib/store/gateway";
import { readSession, STORE_COOKIE } from "@/lib/store/accounts";
import Shop from "./shop";

export const dynamic = "force-dynamic";

export default async function Page() {
  const [packages, prices, config, user] = await Promise.all([
    listPackages(), listPrices(), getStoreConfig(), readSession((await cookies()).get(STORE_COOKIE)?.value)]);
  const { storeName, open, contact, announcement, minTopupIdr, freeDailyRequests } = config;
  const autoPay = gatewayOn();
  return <Shop packages={packages} prices={prices} loggedIn={!!user} origin={publicUrl()}
    config={{ storeName, open, contact, announcement, minTopupIdr, freeDailyRequests, autoPay, canPay: autoPay || manualPay(config) }} />;
}
