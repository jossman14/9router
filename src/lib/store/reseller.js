// Fills the price list from the providers this store resells, at cost plus a markup.
// Runs hourly while the store is in use, because providers change prices without notice.
// A row the seller has edited (auto = 0) is never touched again.
import { getProviderConnections, getProviderNodes } from "../localDb.js";
import { getAdapter } from "../db/driver.js";
import { getStoreConfig } from "./config.js";
import { getStock } from "./stock.js";

const EVERY_MS = 60 * 60_000;
const RETRY_MS = 5 * 60_000;
const MAX_IDR = 10_000_000; // per 1M tokens; anything above is a typo upstream
// Safety removed, prompts used for training, or no paid service behind it: not for resale by default.
const SKIP = /abliterat|uncensor|cyber|contributor|free$/i;
// The request used to compare providers, so a per-request minimum counts.
const TYPICAL = { input: 10_000, output: 1_000 };

const num = (v) => Number(v) || 0;
/** The dearest rate a request could be charged at: long prompts and cache writes cost more. */
const worst = (rates, keys) => Math.max(0, ...rates.flatMap((r) => keys.map((k) => num(r?.[k]))));

const PROVIDERS = {
  kenari: {
    host: "kenari.id", setting: "sellKenari", url: "https://kenari.id/v1/models",
    parse: (json) => json.data.filter((m) => m.endpoints?.includes("chat") && m.pricing?.currency === "IDR").map((m) => {
      const rates = [m.pricing, ...(m.pricing.tiers || [])];
      return { id: m.id, label: m.name, input: worst(rates, ["input", "cache_write"]) / 1e6, output: worst(rates, ["output"]) / 1e6, min: 0 };
    }),
  },
  moyra: {
    host: "moyra.ai.id", setting: "sellMoyra", url: "https://moyra.ai.id/api/public/catalog",
    parse: (json) => {
      const rate = num(json.fx?.usd_idr);
      if (rate < 5000) throw new Error("no exchange rate");
      return json.models.filter((m) => m.capabilities?.includes("chat")).map((m) => (
        { id: m.id, label: m.name, input: worst([m.pricing, m.list_pricing], ["input", "cache_write"]) * rate, output: worst([m.pricing, m.list_pricing], ["output"]) * rate, min: num(json.min_charge_usd) * rate }));
    },
  },
};

/** One name per model, however each provider spells it. */
export const aliasOf = (id) => id.toLowerCase().replace(/[.:]/g, "-");
const typicalCost = (m) => Math.max(m.min, (m.input * TYPICAL.input + m.output * TYPICAL.output) / 1e6);
const priced = (idr, markup) => Math.ceil(idr * (1 + markup / 100));

/**
 * The rows to sell. `offers`: { model, upstream, label, input, output, min } in rupiah of cost.
 * `own`: models from the seller's flat allowance, which win over a resold copy and may be used by packages.
 */
export function buildRows(offers, own, markup, ownCost) {
  const best = new Map();
  for (const o of offers) {
    const model = aliasOf(o.id);
    if (SKIP.test(o.id) || !(o.input > 0) || !(o.output > 0) || Math.max(o.input, o.output) * (1 + markup / 100) > MAX_IDR) continue;
    if (!best.has(model) || typicalCost(o) < typicalCost(best.get(model))) best.set(model, o);
  }
  const rows = new Map([...best].map(([model, o]) => [model, {
    model, label: o.label || "", upstream: o.upstream, costInputIdr: Math.ceil(o.input), costOutputIdr: Math.ceil(o.output),
    inputIdr: priced(o.input, markup), outputIdr: priced(o.output, markup), minIdr: priced(o.min, markup), balanceOnly: 1,
  }]));
  for (const upstream of own) {
    const model = aliasOf(upstream.slice(upstream.indexOf("/") + 1));
    const market = rows.get(model);
    const flat = priced(ownCost || 0, markup); // 0 = packages only
    rows.set(model, {
      model, label: market?.label || "", upstream, costInputIdr: Math.ceil(ownCost || 0), costOutputIdr: Math.ceil(ownCost || 0),
      inputIdr: market?.inputIdr ?? flat, outputIdr: market?.outputIdr ?? flat, minIdr: 0, balanceOnly: 0,
    });
  }
  return [...rows.values()];
}

async function readState(db) {
  const row = db.get(`SELECT value FROM kv WHERE scope = 'store' AND key = 'reseller'`);
  return row ? JSON.parse(row.value) : { at: 0, providers: {} };
}
const writeState = (db, state) => db.run(`INSERT INTO kv(scope, key, value) VALUES('store', 'reseller', ?) ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value`, [JSON.stringify(state)]);

const NO_CREDIT = /insufficient[_ ](balance|credit|funds)/i;

/** Is there credit? Asks for a long answer, so the provider has to set aside a real amount for it. */
async function hasCredit(node, offers) {
  const key = (await getProviderConnections({ provider: node.id })).find((c) => c.isActive !== false && c.apiKey)?.apiKey;
  const model = offers.filter((o) => o.input > 0 && o.output < 40_000 && !SKIP.test(o.id)).sort((a, b) => b.output - a.output)[0];
  if (!key || !model) return false;
  try {
    const res = await fetch(`${node.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST", signal: AbortSignal.timeout(30_000), headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: model.id, max_tokens: 8000, messages: [{ role: "user", content: "Balas satu kata: ok" }] }),
    });
    return res.ok || (res.status !== 402 && res.status !== 401 && !NO_CREDIT.test(await res.text())); // one broken model says nothing about the credit
  } catch {
    return true;
  }
}

async function loadProvider(name, nodes, before) {
  const p = PROVIDERS[name];
  const node = nodes.find((n) => { try { return new URL(n.baseUrl).hostname === p.host; } catch { return false; } });
  if (!node) return { name, status: "missing", offers: [] };
  try {
    const res = await fetch(p.url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const offers = p.parse(await res.json()).map((o) => ({ ...o, upstream: `${node.prefix}/${o.id}` }));
    if (!offers.length) throw new Error("empty catalogue"); // a changed format must not take everything off sale
    // Checked on the first run and while empty; a paid check every hour would add up.
    const ok = before?.status === "ok" || await hasCredit(node, offers);
    return { name, prefix: node.prefix, status: ok ? "ok" : "empty", offers: ok ? offers : [] };
  } catch (e) {
    console.error(`[store] ${name} prices:`, e.message);
    return { name, prefix: node.prefix, status: "failed", offers: [] };
  }
}

async function sync() {
  const db = await getAdapter();
  const [config, nodes, before] = await Promise.all([getStoreConfig(), getProviderNodes(), readState(db)]);
  const names = Object.keys(PROVIDERS).filter((n) => config[PROVIDERS[n].setting]);
  const loaded = await Promise.all(names.map((n) => loadProvider(n, nodes, before.providers[n])));
  const rate = await usdIdr(before);
  const stock = config.sellOwn ? await getStock() : null;
  const own = stock?.models || []; // also when sold out: customers with a package still use them; createOrder stops new sales
  const rows = buildRows(loaded.flatMap((l) => l.offers), own, config.markupPct, stock?.usdPerM ? stock.usdPerM * rate : 0);

  const at = new Date().toISOString();
  const kept = loaded.filter((l) => l.status === "failed" && l.prefix).map((l) => `${l.prefix}/`); // no answer: leave its prices as they are
  db.transaction(() => {
    const existing = new Map(db.all(`SELECT model, auto, upstream FROM storePrices`).map((r) => [r.model, r]));
    for (const r of rows) {
      const old = existing.get(r.model);
      if (old && !old.auto) continue;
      db.run(
        `INSERT INTO storePrices(model, label, kind, inputIdr, outputIdr, minIdr, costInputIdr, costOutputIdr, upstream, balanceOnly, auto, isActive, updatedAt) VALUES(?, ?, 'text', ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)
         ON CONFLICT(model) DO UPDATE SET label = excluded.label, inputIdr = excluded.inputIdr, outputIdr = excluded.outputIdr, minIdr = excluded.minIdr,
           costInputIdr = excluded.costInputIdr, costOutputIdr = excluded.costOutputIdr, upstream = excluded.upstream, balanceOnly = excluded.balanceOnly, isActive = 1, updatedAt = excluded.updatedAt`,
        [r.model, r.label.slice(0, 80), r.inputIdr, r.outputIdr, r.minIdr, r.costInputIdr, r.costOutputIdr, r.upstream, r.balanceOnly, at]);
    }
    const names = new Set(rows.map((r) => r.model));
    for (const [model, old] of existing) {
      if (old.auto && !names.has(model) && !kept.some((p) => old.upstream?.startsWith(p))) db.run(`UPDATE storePrices SET isActive = 0 WHERE model = ?`, [model]);
    }
    const providers = Object.fromEntries(loaded.map((l) => [l.name, { status: l.status, prefix: l.prefix, models: rows.filter((r) => l.prefix && r.upstream.startsWith(`${l.prefix}/`)).length }]));
    writeState(db, { at: Date.now(), rate, providers });
  });
}

/** Moyra publishes the bank rate it sells dollars at. */
async function usdIdr(before) {
  try {
    const res = await fetch(PROVIDERS.moyra.url, { signal: AbortSignal.timeout(15_000) });
    const rate = num((await res.json()).fx?.usd_idr);
    if (rate >= 5000) return rate;
  } catch { /* use the last one */ }
  return before.rate || 0;
}

const job = (globalThis.__storeReseller ??= { running: null, next: 0 });

/** Refresh the list; one run at a time. */
export function syncPrices() {
  job.running ??= sync()
    .then(() => { job.next = Date.now() + EVERY_MS; }, (e) => { job.next = Date.now() + RETRY_MS; console.error("[store] price sync:", e.message); })
    .finally(() => { job.running = null; });
  return job.running;
}

/** Called on shop pages and customer requests: nobody waits, and an idle store asks nothing. */
export async function syncPricesIfDue() {
  if (job.running || Date.now() < job.next) return;
  job.next = Date.now() + RETRY_MS;
  const { sellOwn, sellMoyra, sellKenari } = await getStoreConfig();
  if (!sellOwn && !sellMoyra && !sellKenari) return;
  const state = await readState(await getAdapter());
  if (Date.now() - state.at >= EVERY_MS) syncPrices();
  else job.next = state.at + EVERY_MS;
}

/** A provider that refuses a customer's request for lack of credit is not sold through until it is topped up. */
export async function noteRefusal(upstream, text) {
  if (!NO_CREDIT.test(text)) return;
  await job.running; // it would write back the state it started with
  const db = await getAdapter();
  const state = await readState(db);
  const name = Object.keys(state.providers).find((n) => state.providers[n].prefix && upstream?.startsWith(`${state.providers[n].prefix}/`));
  if (!name || state.providers[name].status === "empty") return;
  console.error(`[store] ${name} is out of credit; its models are off sale until it is topped up`);
  writeState(db, { ...state, providers: { ...state.providers, [name]: { ...state.providers[name], status: "empty" } } });
  await syncPrices();
}

export const resellerState = async () => readState(await getAdapter());
