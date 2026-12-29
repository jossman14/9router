import { cookies } from "next/headers";
import { listPackages } from "@/lib/store/orders";
import { listPrices } from "@/lib/store/reports";
import { getStoreConfig } from "@/lib/store/config";
import { readSession, STORE_COOKIE } from "@/lib/store/accounts";
import Shop from "./shop";

export const dynamic = "force-dynamic";

export default async function Page() {
  const [packages, prices, config, user] = await Promise.all([
    listPackages(), listPrices(), getStoreConfig(), readSession((await cookies()).get(STORE_COOKIE)?.value)]);
  const { storeName, open, contact, announcement, minTopupIdr, freeDailyRequests } = config;
  return <Shop packages={packages} prices={prices} loggedIn={!!user} config={{ storeName, open, contact, announcement, minTopupIdr, freeDailyRequests }} />;
}
