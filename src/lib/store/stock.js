// The seller's own Ollama Cloud account: its models, what they cost, and roughly how many
// tokens it can still deliver.
// Ollama Cloud sells dollars, not tokens: what is left of the allowance, divided by
// what a token has cost in the last seven days. An estimate, and shown as one.
import { getProviderConnections, getProviderNodes } from "../localDb.js";
import { getAdapter } from "../db/driver.js";

const HOST = "ollama.com"; // the only place this key is sent
const TTL_MS = 10 * 60_000;
const MIN_SAMPLE = 100_000; // fewer tokens than this say nothing about the price
const MIN_PRICES = 5; // fewer rows than this: the page changed, not the offer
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
  return { tokens: Math.floor((usd / usdPerM) * 1e6), share: allowance > 0 ? Math.min(1, usd / allowance) : null };
}

const read = async (path) => {
  const res = await fetch(`https://${HOST}/${path}`, { signal: AbortSignal.timeout(10_000), redirect: "error" });
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  return res;
};

/**
 * The chat models with their list price in dollars per 1M tokens. The prices are only on the
 * pricing page, as table rows: model, input, cached input, output. Off-peak rows are left out,
 * so a request is never charged below its cost.
 */
export function ownOffers(ids, html) {
  const prices = new Map();
  for (const [row] of html.matchAll(/<tr[\s>][\s\S]*?<\/tr>/g)) {
    const [name, input, , output] = [...row.matchAll(/<t[dh][\s>][\s\S]*?<\/t[dh]>/g)].map(([cell]) => cell.replace(/<[^>]*>/g, "").trim());
    const usd = [input, output].map((v) => (/^\$\d+(\.\d+)?$/.test(v || "") ? Number(v.slice(1)) : 0));
    if (usd[0] > 0 && usd[1] > 0) prices.set(name, { input: usd[0], output: usd[1] });
  }
  if (prices.size < MIN_PRICES) throw new Error("price page not understood");
  return ids
    // twin: this name is also listed by date, so the shop can do without it
    .map((id) => ({ id, twin: ids.some((other) => other.startsWith(`${id}:`)), ...(prices.get(id) || prices.get(id.split(":")[0])) }))
    .filter((o) => o.input);
}

async function load() {
  const node = (await getProviderNodes()).find((n) => { try { return new URL(n.baseUrl).hostname === HOST; } catch { return false; } });
  const key = node && (await getProviderConnections({ provider: node.id })).find((c) => c.isActive !== false && c.apiKey)?.apiKey;
  if (!key) return { offers: [] };
  const failed = (e) => console.error("[store] ollama:", e.message);
  const [offers, left] = await Promise.all([
    Promise.all([read("v1/models").then((r) => r.json()), read("pricing").then((r) => r.text())])
      .then(([list, html]) => ownOffers(list.data.map((m) => m.id), html).map((o) => ({ ...o, upstream: `${node.prefix}/${o.id}` })))
      .catch((e) => { failed(e); return cache.value?.offers || null; }),
    Promise.all([ask("balance", key), ask("usage", key)])
      .then(([balance, usage]) => estimate(balance, usage))
      .catch((e) => { failed(e); return cache.value; }),
  ]);
  return { tokens: left?.tokens, share: left?.share, offers, prefix: node.prefix };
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
  const { offers = null, prefix = null, tokens = null, share = null } = cache.value || {};
  // Tokens already sold are not for sale again. Free packages (the seller's own) are not a sale.
  const owed = owedTokens(await getAdapter());
  // offers: null while Ollama has not answered yet, [] without an account.
  return { offers, prefix, share, tokens: tokens === null ? null : Math.max(0, tokens - owed) };
}
