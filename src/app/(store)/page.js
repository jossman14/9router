import { modelName } from "@/lib/store/catalog";
import { publicUrl } from "@/lib/store/config";
import { getStock } from "@/lib/store/stock";
import { shopData } from "./shop-data";
import Landing from "./landing";

export const dynamic = "force-dynamic";

export default async function Page() {
  const [data, stock] = await Promise.all([shopData(), getStock()]);
  const own = data.prices.filter((p) => p.kind === "text" && !p.balanceOnly && !p.isFree);
  return <Landing {...data} origin={publicUrl()} stock={own.length && stock.tokens ? { tokens: stock.tokens, share: stock.share, models: own.map((p) => modelName(p)) } : null} />;
}
