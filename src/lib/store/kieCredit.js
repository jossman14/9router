// The Kie.ai account: its balance, and how fast it runs down. Kie keeps no history,
// so every balance read here is written down; spending is the drop between two readings.
import { getProviderConnections } from "../localDb.js";
import { getAdapter } from "../db/driver.js";

const KIE = "https://api.kie.ai";
const USD_PER_CREDIT = 0.005;
const DAY_MS = 86_400_000;
const KEEP_DAYS = 90;
const SHOW_DAYS = 14;
const RATE_DAYS = 7; // the average that predicts when it runs out
const FRESH_MS = 60_000;
const NOISE_USD = 0.0001;

/** Kie answers errors with HTTP 200 and a code in the body. */
export async function kieData(path, init) {
  const res = await fetch(`${KIE}${path}`, { ...init, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  if (json?.code !== 200) throw new Error(`code ${json?.code}: ${json?.msg}`);
  return json.data;
}

export const kieAccount = async () => (await getProviderConnections({ provider: "kie" })).find((c) => c.isActive !== false && c.apiKey);

/** Asks Kie for the balance in dollars and writes it down. */
export async function readKieCredit(apiKey) {
  const credits = await kieData("/api/v1/chat/credit", { headers: { Authorization: `Bearer ${apiKey}` } });
  if (!Number.isFinite(credits)) throw new Error("no credit balance");
  const usd = credits * USD_PER_CREDIT;
  const db = await getAdapter();
  const at = new Date().toISOString();
  db.transaction(() => {
    const [last, older] = db.all(`SELECT id, usd FROM storeCredit ORDER BY id DESC LIMIT 2`);
    // While nothing changes, one row marks where the balance came to rest and one the latest look.
    if (last?.usd === usd && older?.usd === usd) db.run(`UPDATE storeCredit SET at = ? WHERE id = ?`, [at, last.id]);
    else db.run(`INSERT INTO storeCredit(usd, at) VALUES(?, ?)`, [usd, at]);
    db.run(`DELETE FROM storeCredit WHERE at < ?`, [new Date(Date.now() - KEEP_DAYS * DAY_MS).toISOString()]);
  });
  return usd;
}

const jakartaDay = (ms) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);

/** Readings `{ usd, at }`, oldest first → spending per day, top-ups, and the days left at the recent pace. */
export function creditHistory(readings, now = Date.now()) {
  const spent = new Map();
  const topups = [];
  const since = now - RATE_DAYS * DAY_MS;
  let recent = 0;
  for (let i = 1; i < readings.length; i += 1) {
    const drop = readings[i - 1].usd - readings[i].usd;
    const at = Date.parse(readings[i].at);
    if (drop < -NOISE_USD) topups.push({ usd: -drop, at: readings[i].at });
    if (drop <= NOISE_USD) continue;
    spent.set(jakartaDay(at), (spent.get(jakartaDay(at)) || 0) + drop);
    if (at >= since) recent += drop;
  }
  const first = readings.length ? Date.parse(readings[0].at) : now;
  const perDay = recent / Math.min(RATE_DAYS, Math.max(1, (now - first) / DAY_MS));
  const usd = readings.at(-1)?.usd ?? null;
  return {
    usd, perDay, daysLeft: usd !== null && perDay > 0 ? usd / perDay : null, since: readings[0]?.at ?? null,
    days: Array.from({ length: SHOW_DAYS }, (_, i) => jakartaDay(now - (SHOW_DAYS - 1 - i) * DAY_MS)).map((key) => ({ key, usd: spent.get(key) || 0 })),
    topups: topups.slice(-5).reverse(),
  };
}

/** For the admin page: asks Kie again when the last look is over a minute old. */
export async function kieCredit() {
  const db = await getAdapter();
  const last = () => db.get(`SELECT at FROM storeCredit ORDER BY id DESC LIMIT 1`)?.at || null;
  const account = await kieAccount();
  let failed = false;
  if (account && Date.now() - (Date.parse(last()) || 0) > FRESH_MS) {
    try {
      await readKieCredit(account.apiKey);
    } catch (e) {
      console.error("[store] kie credit:", e.message);
      failed = true;
    }
  }
  return { connected: !!account, failed, checkedAt: last(), ...creditHistory(db.all(`SELECT usd, at FROM storeCredit ORDER BY id`)) };
}
