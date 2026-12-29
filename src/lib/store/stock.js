// Roughly how many tokens the seller can still deliver, and from which models.
// Ollama Cloud sells dollars, not tokens: what is left of the allowance, divided by
// what a token has cost in the last seven days. An estimate, and shown as one.
import { getCombos, getProviderConnections, getProviderNodes } from "../localDb.js";
import { getAdapter } from "../db/driver.js";

const COMBO = "ollama_cloud";
const HOST = "ollama.com"; // the only place this key is sent
const TTL_MS = 10 * 60_000;
const MIN_SAMPLE = 100_000; // fewer tokens than this say nothing about the price
let cache = { at: 0, value: null };
let loading = null;

async function ask(path, key) {
  const res = await fetch(`https://${HOST}/api/${path}`, { headers: { Authorization: `Bearer ${key}`, Accept: "application/json" }, signal: AbortSignal.timeout(5000), redirect: "error" });
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  return res.json();
}

/** Left over in dollars, and a week of use → tokens. Null when either is unknown. */
export function estimate(balance, usage) {
  const usd = Number(balance?.included?.balance_usd ?? NaN) + (Number(balance?.purchased?.balance_usd) || 0);
  const t = usage?.totals || {};
  const tokens = (Number(t.input_tokens) || 0) + (Number(t.output_tokens) || 0);
  if (!(usd >= 0) || !(t.usage_usd > 0) || tokens < MIN_SAMPLE) return null;
  const usdPerM = (t.usage_usd / tokens) * 1e6;
  const allowance = Number(balance.included.allowance_usd) || 0;
  return { tokens: Math.floor((usd / usdPerM) * 1e6), usdPerM, share: allowance > 0 ? Math.min(1, usd / allowance) : null };
}

async function load() {
  const [combos, nodes] = await Promise.all([getCombos(), getProviderNodes()]);
  const entries = (combos.find((c) => c.name === COMBO)?.models || []).filter((m) => typeof m === "string");
  const node = nodes.find((n) => { try { return new URL(n.baseUrl).hostname === HOST; } catch { return false; } });
  const models = node ? entries.filter((m) => m.startsWith(`${node.prefix}/`)) : [];
  const key = models.length && (await getProviderConnections({ provider: node.id })).find((c) => c.isActive !== false && c.apiKey)?.apiKey;
  if (!key) return { models, tokens: null, usdPerM: null };
  try {
    const [balance, usage] = await Promise.all([ask("balance", key), ask("usage", key)]);
    return { models, tokens: null, usdPerM: null, ...estimate(balance, usage) };
  } catch (e) {
    console.error("[store] stock:", e.message);
    return { ...cache.value, models };
  }
}

/** Tokens still to be delivered to customers who bought a package. */
export const owedTokens = (db) => Number(db.get(`SELECT COALESCE(SUM(MAX(tokenQuota - tokensUsed, 0)), 0) AS n FROM subscriptions WHERE status = 'active' AND kind = 'text' AND expiresAt > ?
    AND COALESCE(packageId, '') NOT IN (SELECT id FROM packages WHERE priceIdr = 0)`, [new Date().toISOString()]).n) || 0;

/** Cached; an old answer is served while a new one loads, so pages never wait for it twice. */
export async function getStock() {
  if (Date.now() - cache.at > TTL_MS && !loading) {
    loading = load().then((value) => { cache = { at: Date.now(), value }; }, (e) => console.error("[store] stock:", e.message)).finally(() => { loading = null; });
  }
  if (!cache.value) await loading;
  const { models = [], tokens = null, usdPerM = null, share = null } = cache.value || {};
  // Tokens already sold are not for sale again. Free packages (the seller's own) are not a sale.
  const owed = owedTokens(await getAdapter());
  return { models, usdPerM, share, tokens: tokens === null ? null : Math.max(0, tokens - owed) };
}
