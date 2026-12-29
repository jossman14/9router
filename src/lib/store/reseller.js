// Fills the price list from the providers this store resells, at cost plus a markup.
// Runs hourly while the store is in use, because providers change prices without notice.
// A row the seller has edited (auto = 0) is never touched again.
import { PROVIDER_MODELS } from "open-sse/providers/index.js";
import { getTask, parseTask } from "open-sse/providers/kie/client.js";
import { MEDIA } from "open-sse/providers/kie/index.js";
import { modelKind } from "open-sse/providers/models/schema.js";
import { getProviderConnections, getProviderNodes } from "../localDb.js";
import { getAdapter } from "../db/driver.js";
import { settleVideoJob } from "./billing.js";
import { ALLOWANCE_COST, packRate } from "./catalog.js";
import { getStoreConfig, StoreError } from "./config.js";
import { kieAccount, kieData, readKieCredit } from "./kieCredit.js";
import { getStock } from "./stock.js";

const EVERY_MS = 60 * 60_000;
const RETRY_MS = 5 * 60_000;
const MAX_IDR = 10_000_000; // per 1M tokens; anything above is a typo upstream
const MAX_UNIT_IDR = 1_000_000; // per result, second or 1000 characters; same reason
const KIE_MIN_USD = 0.1;
const KIE_MAX_PAGES = 50;
const KIE_PARALLEL = 3;
const KIE_KEEPS_MS = 14 * 24 * EVERY_MS; // results and job states
// The unit a price row must be quoted in for the way a media model is billed.
const KIE_UNITS = {
  second: /^per second$/i,
  "1k": /^per 1,?000 characters\b/i,
  result: /^per (image|2 images|video|request|song|generation)$/i,
};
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
  kie: { setting: "sellKie" }, // built in, with its own loader below
};

/** One name per model, however each provider spells it. */
export const aliasOf = (id) => id.toLowerCase().replace(/[.:]/g, "-");
const typicalCost = (m) => Math.max(m.min, (m.input * TYPICAL.input + m.output * TYPICAL.output) / 1e6);
const priced = (idr, markup) => Math.ceil(idr * (1 + markup / 100));
const isText = (o) => !o.kind || o.kind === "text";

/**
 * Kie's price rows → what it can be sold as, at cost in rupiah. Chat: the registry's
 * chat models, at their dearest input and output rates. Media: the models whose price
 * row is there, in the expected unit, and whose default result the credit covers.
 */
export function kieOffers(records, rate, { creditUsd = Infinity, chat = PROVIDER_MODELS.kie || [], media = MEDIA } = {}) {
  const names = new Map(chat.filter((m) => modelKind(m) === "llm").map((m) => [m.id, m.name]));
  const tokens = new Map(); // id → dearest US$ per 1M
  for (const r of records) {
    if (r.interfaceType !== "chat" || !/^per (million|1M) tokens$/i.test(r.creditUnit)) continue;
    const [name, ...rest] = String(r.modelDescription).split(",");
    const id = name.trim().toLowerCase().replace(/[\s.]+/g, "-");
    const side = /output/i.test(rest.join()) ? "output" : /input|cache/i.test(rest.join()) ? "input" : null;
    if (!names.has(id) || !side) continue;
    const seen = tokens.get(id) || { input: 0, output: 0 };
    tokens.set(id, { ...seen, [side]: Math.max(seen[side], num(r.usdPrice)) });
  }
  const offers = [...tokens].map(([id, usd]) => (
    { id, upstream: `kie/${id}`, label: names.get(id), input: usd.input * rate, output: usd.output * rate, min: 0 }));
  for (const e of media) {
    const row = records.find((r) => r.modelDescription === e.price);
    const usd = num(row?.usdPrice);
    const size = e.per === "second" ? e.seconds?.default : 1;
    if (!(usd > 0) || !size || !KIE_UNITS[e.per || "result"]?.test(row.creditUnit) || usd * size > creditUsd + 1e-9) continue;
    offers.push({
      kind: e.kind, id: e.id, upstream: `kie/${e.id}`, label: e.name, cost: usd * rate, unitPer: e.per || "",
      maxSeconds: e.seconds ? e.seconds.max ?? Math.max(...e.seconds.values) : 0,
    });
  }
  return offers;
}

/**
 * The rows to sell. `offers`: text `{ model, upstream, label, input, output, min }` in rupiah
 * of cost per 1M tokens; media `{ kind, id, upstream, label, cost, unitPer, maxSeconds }`.
 * `own`: text offers from the seller's own account, which win over a resold copy and may be used by packages.
 * `rate`: rupiah per dollar, to work out how many package tokens a model uses.
 */
export function buildRows(offers, own, markup, rate = 0) {
  const best = new Map();
  const sellable = (o) => o.input > 0 && o.output > 0 && Math.max(o.input, o.output) * (1 + markup / 100) <= MAX_IDR;
  const resold = offers.filter((o) => isText(o) && !SKIP.test(o.id) && sellable(o));
  // Own models come first, except a second name for one that is sold anyway: there the resold offer adds a choice.
  const mine = new Map(own.filter((o) => sellable(o) && !(o.twin && resold.some((r) => aliasOf(r.id) === aliasOf(o.id)))).map((o) => [aliasOf(o.id), o]));
  for (const o of resold) {
    const model = aliasOf(o.id);
    if (mine.has(model)) continue;
    if (!best.has(model) || typicalCost(o) < typicalCost(best.get(model))) best.set(model, o);
  }
  const perTokens = { kind: "text", unitIdr: 0, unitPer: "", maxSeconds: 0 };
  const rows = new Map([...best, ...mine].map(([model, o]) => [model, {
    ...perTokens, model, label: o.label || "", upstream: o.upstream, costInputIdr: Math.ceil(o.input), costOutputIdr: Math.ceil(o.output),
    inputIdr: priced(o.input, markup), outputIdr: priced(o.output, markup), minIdr: priced(o.min || 0, markup), balanceOnly: mine.has(model) ? 0 : 1,
    // The allowance is bought at a discount; a resold model costs its full price.
    ...(rate > 0 && Object.fromEntries([["packInput", o.input], ["packOutput", o.output]].map(([k, idr]) => [k, packRate((idr / rate) * (mine.has(model) ? ALLOWANCE_COST : 1))]))),
  }]));
  for (const o of offers.filter((x) => !isText(x))) {
    const model = aliasOf(o.id);
    const unitIdr = priced(o.cost, markup);
    if (rows.has(model) || SKIP.test(o.id) || !(o.cost > 0) || !(unitIdr <= MAX_UNIT_IDR)) continue;
    rows.set(model, {
      model, label: o.label || "", upstream: o.upstream, kind: o.kind, unitIdr, unitPer: o.unitPer, maxSeconds: o.maxSeconds,
      costInputIdr: Math.ceil(o.cost), costOutputIdr: 0, inputIdr: 0, outputIdr: 0, minIdr: 0, balanceOnly: 1,
    });
  }
  return [...rows.values()];
}

async function readState(db) {
  const row = db.get(`SELECT value FROM kv WHERE scope = 'store' AND key = 'reseller'`);
  return row ? JSON.parse(row.value) : { at: 0, providers: {} };
}
const writeState = (db, state) => db.run(`INSERT INTO kv(scope, key, value) VALUES('store', 'reseller', ?) ON CONFLICT(scope, key) DO UPDATE SET value = excluded.value`, [JSON.stringify(state)]);

const NO_CREDIT = /insufficient[_ ](balance|credit|funds)|credits? insufficient/i;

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

/** The whole price list. One missing page fails the lot, so no model drops off by accident. */
async function kiePrices() {
  const page = async (pageNum) => {
    const data = await kieData("/client/v1/model-pricing/page", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pageNum, pageSize: 100, modelDescription: "", interfaceType: "" }),
    });
    if (!data?.records?.length) throw new Error("empty price page");
    return data;
  };
  const first = await page(1);
  const pages = num(first.pages);
  if (pages < 1 || pages > KIE_MAX_PAGES) throw new Error("unexpected page count");
  const records = [...first.records];
  const rest = Array.from({ length: pages - 1 }, (_, i) => i + 2);
  while (rest.length) {
    for (const data of await Promise.all(rest.splice(0, KIE_PARALLEL).map(page))) records.push(...data.records);
  }
  return records;
}

/** Refund failed jobs whose customer never came back to ask. */
async function settleKieJobs(db) {
  const ago = (ms) => new Date(Date.now() - ms).toISOString();
  const jobs = db.all(`SELECT * FROM storeJobs WHERE provider = 'kie' AND settled = 0 AND createdAt BETWEEN ? AND ? ORDER BY createdAt DESC LIMIT 50`, [ago(KIE_KEEPS_MS), ago(EVERY_MS / 2)]);
  const credentials = jobs.length ? await kieAccount() : null;
  if (!credentials) return;
  for (const job of jobs) {
    try {
      const { status } = parseTask(await getTask(job.id, credentials, AbortSignal.timeout(5000)));
      if (status === "failed" || status === "completed") await settleVideoJob(job, status === "failed");
    } catch (e) {
      console.error(`[store] kie job ${job.id}:`, e.message); // the next run asks again
    }
  }
}

async function loadKie(rate, before) {
  const name = "kie";
  const key = (await kieAccount())?.apiKey;
  if (!key) return { name, status: "missing", offers: [] };
  let creditUsd = before?.creditUsd;
  try {
    creditUsd = await readKieCredit(key);
    if (creditUsd < KIE_MIN_USD) return { name, prefix: name, status: "empty", creditUsd, offers: [] };
    if (!rate) throw new Error("no exchange rate");
    const records = await kiePrices();
    if (!kieOffers(records, rate).length) throw new Error("no known model in the price list");
    return { name, prefix: name, status: "ok", creditUsd, offers: kieOffers(records, rate, { creditUsd }) };
  } catch (e) {
    console.error("[store] kie prices:", e.message);
    return { name, prefix: name, status: "failed", creditUsd, offers: [] };
  }
}

async function sync() {
  const db = await getAdapter();
  await settleKieJobs(db); // also when Kie is no longer sold
  const [config, nodes, before] = await Promise.all([getStoreConfig(), getProviderNodes(), readState(db)]);
  const names = Object.keys(PROVIDERS).filter((n) => config[PROVIDERS[n].setting]);
  const rate = await usdIdr(before);
  const loaded = await Promise.all(names.map((n) => (n === "kie" ? loadKie(rate, before.providers[n]) : loadProvider(n, nodes, before.providers[n]))));
  const stock = config.sellOwn ? await getStock() : null;
  // Also when sold out: customers with a package still use them; createOrder stops new sales.
  const own = (rate && stock?.offers || []).map((o) => ({ ...o, input: o.input * rate, output: o.output * rate }));
  const offers = loaded.flatMap((l) => l.offers);
  const rows = buildRows(offers, own, config.markupPct, rate);

  const at = new Date().toISOString();
  const kept = loaded.filter((l) => l.status === "failed" && l.prefix).map((l) => `${l.prefix}/`); // no answer: leave its prices as they are
  const ownKept = stock?.prefix && !own.length ? `${stock.prefix}/` : null; // the same for the seller's own models
  if (ownKept) kept.push(ownKept);
  db.transaction(() => {
    const existing = new Map(db.all(`SELECT model, auto, upstream FROM storePrices`).map((r) => [r.model, r]));
    for (const r of rows) {
      const old = existing.get(r.model);
      if (old && ownKept && old.upstream?.startsWith(ownKept)) continue;
      if (old && !old.auto) continue;
      db.run(
        `INSERT INTO storePrices(model, label, kind, inputIdr, outputIdr, minIdr, unitIdr, unitPer, maxSeconds, costInputIdr, costOutputIdr, packInput, packOutput, upstream, balanceOnly, auto, isActive, updatedAt) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)
         ON CONFLICT(model) DO UPDATE SET label = excluded.label, kind = excluded.kind, inputIdr = excluded.inputIdr, outputIdr = excluded.outputIdr, minIdr = excluded.minIdr,
           unitIdr = excluded.unitIdr, unitPer = excluded.unitPer, maxSeconds = excluded.maxSeconds,
           costInputIdr = excluded.costInputIdr, costOutputIdr = excluded.costOutputIdr, packInput = excluded.packInput, packOutput = excluded.packOutput, upstream = excluded.upstream, balanceOnly = excluded.balanceOnly, isActive = 1 - COALESCE(storePrices.hidden, 0), updatedAt = excluded.updatedAt`,
        [r.model, r.label.slice(0, 80), r.kind, r.inputIdr, r.outputIdr, r.minIdr, r.unitIdr, r.unitPer, r.maxSeconds, r.costInputIdr, r.costOutputIdr, r.packInput ?? null, r.packOutput ?? null, r.upstream, r.balanceOnly, at]);
    }
    const names = new Set(rows.map((r) => r.model));
    for (const [model, old] of existing) {
      if (!old.auto && old.upstream) { // the seller's price stays; what the model costs at its own source does not
        const from = (list) => list.filter((o) => o.upstream === old.upstream);
        const [r] = buildRows(from(offers), from(own), config.markupPct, rate);
        if (r) db.run(`UPDATE storePrices SET costInputIdr = ?, costOutputIdr = ?, minIdr = ?, packInput = ?, packOutput = ? WHERE model = ?`, [r.costInputIdr, r.costOutputIdr, r.minIdr, r.packInput ?? null, r.packOutput ?? null, model]);
      }
      if (old.auto && !names.has(model) && !kept.some((p) => old.upstream?.startsWith(p))) db.run(`UPDATE storePrices SET isActive = 0 WHERE model = ?`, [model]);
    }
    const providers = Object.fromEntries(loaded.map((l) => [l.name, {
      status: l.status, prefix: l.prefix, models: rows.filter((r) => l.prefix && r.upstream.startsWith(`${l.prefix}/`)).length, creditUsd: l.creditUsd,
    }]));
    writeState(db, { at: Date.now(), rate, providers });
  });
}

/** Moyra publishes the bank rate it sells dollars at; asked even when Moyra is not sold. */
async function usdIdr(before) {
  try {
    const res = await fetch(PROVIDERS.moyra.url, { signal: AbortSignal.timeout(15_000) });
    const rate = num((await res.json()).fx?.usd_idr);
    if (rate >= 5000) return rate;
  } catch { /* use the last one */ }
  return before.rate || 0;
}

const REFUSAL_GAP_MS = 60_000;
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
  const { sellOwn, sellMoyra, sellKenari, sellKie } = await getStoreConfig();
  if (!sellOwn && !sellMoyra && !sellKenari && !sellKie) return;
  const state = await readState(await getAdapter());
  if (Date.now() - state.at >= EVERY_MS) syncPrices();
  else job.next = state.at + EVERY_MS;
}

/** A provider that refuses a customer's request for lack of credit is not sold through until it is topped up. */
export async function noteRefusal(upstream, text) {
  if (!upstream || !NO_CREDIT.test(text)) return;
  // A request dearer than what is left is refused while the balance is fine: do not sync for each one.
  const prefix = upstream.split("/")[0];
  const refused = (job.refused ??= new Map());
  if (Date.now() - (refused.get(prefix) || 0) < REFUSAL_GAP_MS) return;
  refused.set(prefix, Date.now());
  await job.running; // it would write back the state it started with
  const db = await getAdapter();
  const state = await readState(db);
  const name = Object.keys(state.providers).find((n) => state.providers[n].prefix && upstream.startsWith(`${state.providers[n].prefix}/`));
  if (!name || state.providers[name].status === "empty") return;
  console.error(`[store] ${name} is out of credit; its models are off sale until it is topped up`);
  writeState(db, { ...state, providers: { ...state.providers, [name]: { ...state.providers[name], status: "empty" } } });
  await syncPrices();
}

export const resellerState = async () => readState(await getAdapter());

/** One switch per model. An automatic row keeps following its source, on sale or not. */
export async function setOnSale(model, on) {
  const db = await getAdapter();
  const row = db.get(`SELECT auto FROM storePrices WHERE model = ?`, [String(model || "")]);
  if (!row) throw new StoreError("Model tidak ditemukan", 404);
  if (!on || !row.auto) {
    db.run(`UPDATE storePrices SET hidden = ?, isActive = ? WHERE model = ?`, [row.auto ? 1 : 0, on ? 1 : 0, model]);
    return;
  }
  // Only the sync knows whether the source still offers it, and at what price.
  db.run(`UPDATE storePrices SET hidden = 0 WHERE model = ?`, [model]);
  await syncNow();
  if (!db.get(`SELECT isActive FROM storePrices WHERE model = ?`, [model])?.isActive) throw new StoreError("Sumber model ini sedang mati atau tidak lagi menyediakannya. Nyalakan dulu sumbernya.", 409);
}

/** Undo a price typed by hand. */
export async function followSource(model) {
  const db = await getAdapter();
  if (!db.run(`UPDATE storePrices SET auto = 1, hidden = 0, isFree = 0 WHERE model = ? AND upstream IS NOT NULL`, [String(model || "")]).changes) throw new StoreError("Model ini tidak punya sumber harga otomatis", 409);
  await syncNow();
}

/** A run that starts after this call; one already under way may have read the old settings. */
export async function syncNow() {
  await job.running;
  await syncPrices();
}
