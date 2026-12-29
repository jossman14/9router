import { cookies } from "next/headers";
import { loyaltyDiscount, packagesOnSale } from "@/lib/store/orders";
import { publicPrices } from "@/lib/store/reports";
import { getStoreConfig, manualPay } from "@/lib/store/config";
import { gatewayOn } from "@/lib/store/gateway";
import { readSession, STORE_COOKIE } from "@/lib/store/accounts";
import { paidFromBalance } from "@/lib/store/catalog";
import { syncPricesIfDue } from "@/lib/store/reseller";

/** What the front page and the buying page both need. */
export async function shopData() {
  syncPricesIfDue().catch(() => {}); // logs its own errors
  const [packages, prices, config, user] = await Promise.all([
    packagesOnSale(), publicPrices(), getStoreConfig(), readSession((await cookies()).get(STORE_COOKIE)?.value)]);
  const { storeName, open, contact, announcement, minTopupIdr, freeDailyRequests } = config;
  const autoPay = gatewayOn();
  return {
    prices,
    packages,
    topupOpen: prices.some(paidFromBalance),
    user: user && { email: user.email, mustVerify: user.mustVerify, discountPct: await loyaltyDiscount(user.id) },
    config: { storeName, open, contact, announcement, minTopupIdr, freeDailyRequests, autoPay, canPay: autoPay || manualPay(config) },
  };
}
