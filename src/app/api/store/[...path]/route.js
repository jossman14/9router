import { cookies } from "next/headers";
import { shouldUseSecureCookie } from "@/lib/auth/dashboardSession";
import { checkLock, recordFail, recordSuccess, getClientIp } from "@/lib/auth/loginLimiter";
import { dispatch, json, readText } from "@/lib/store/http";
import { getStoreConfig, manualPay, StoreError } from "@/lib/store/config";
import * as accounts from "@/lib/store/accounts";
import { gatewayOn, qrPng, validSignature } from "@/lib/store/gateway";
import { mailOn } from "@/lib/store/mail";
import { getSettings } from "@/lib/localDb";
import { POST as adminLogin } from "@/app/api/auth/login/route";
import * as orders from "@/lib/store/orders";
import * as reports from "@/lib/store/reports";
import * as tickets from "@/lib/store/tickets";

export const dynamic = "force-dynamic";

const SIGNUPS_PER_HOUR = 5;
const SIGNUPS_TOTAL_HOUR = 60; // holds even when the IP is spoofed
const PASSWORDS_PER_HOUR = 10;
const MESSAGES_PER_HOUR = 30;
const REDEEMS_PER_HOUR = 20;
const NEW_KEYS_PER_HOUR = 20;
const LOGINS_PER_IP_HOUR = 60;
const LOGINS_PER_EMAIL_HOUR = 30; // holds even when the IP is spoofed
const ORDERS_PER_HOUR = 30;
const MAILS_PER_ADDRESS_HOUR = 3;
const MAIL_REQUESTS_PER_IP_HOUR = 10;
const MAX_WEBHOOK = 20_000;
const hits = new Map(); // bucket → timestamps in the last hour
const knownSignIns = new Set(); // "ip|email" that got in since the last restart

// ponytail: in-memory, so a restart resets it; same trade-off as loginLimiter.
function limitPerHour(bucket, max) {
  const now = Date.now();
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v.at(-1) > 3600_000) hits.delete(k);
  const recent = (hits.get(bucket) || []).filter((t) => now - t < 3600_000);
  if (recent.length >= max) throw new StoreError("Terlalu banyak percobaan. Coba lagi dalam satu jam.", 429);
  hits.set(bucket, [...recent, now]);
}

// Cloudflare overwrites cf-connecting-ip, but anyone reaching this port directly can forge it.
// Set STORE_TRUST_CF_IP=true only when customers arrive through Cloudflare.
const clientIp = (request) =>
  (process.env.STORE_TRUST_CF_IP === "true" && request.headers.get("cf-connecting-ip")) || getClientIp(request);

async function signIn(request, user, version) {
  (await cookies()).set(accounts.STORE_COOKIE, await accounts.createSession(user.id, version), {
    httpOnly: true, secure: shouldUseSecureCookie(request), sameSite: "lax", path: "/", maxAge: accounts.SESSION_MAX_AGE,
  });
  return { user };
}

/** One sign-in form for everyone: the admin's address goes through the dashboard's own check and lockout. */
async function signInAdmin(request, email, password) {
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  const res = await adminLogin(new Request(request.url, { method: "POST", headers, body: JSON.stringify({ email, password: String(password ?? "") }) }));
  if (res.status === 429) throw new StoreError("Terlalu banyak percobaan. Coba lagi beberapa menit lagi.", 429);
  return res.ok; // otherwise the address may still be a customer's
}

const publicConfig = (c) => ({
  open: c.open, storeName: c.storeName, contact: c.contact, announcement: c.announcement, minTopupIdr: c.minTopupIdr,
  freeDailyRequests: c.freeDailyRequests, referralPct: c.referralPct, loyaltyPct: c.loyaltyPct, loyaltyMinIdr: c.loyaltyMinIdr,
  canPay: gatewayOn() || manualPay(c), autoPay: gatewayOn(), mail: mailOn(),
});

const publicRoutes = {
  "GET info": async () => {
    const [config, packages, prices] = await Promise.all([getStoreConfig(), orders.packagesOnSale(), reports.publicPrices()]);
    return { config: publicConfig(config), packages, prices };
  },
  "POST register": async ({ request, body }) => {
    limitPerHour(`signup:${clientIp(request)}`, SIGNUPS_PER_HOUR);
    limitPerHour("signup", SIGNUPS_TOTAL_HOUR);
    const user = await accounts.registerUser(body);
    try {
      limitPerHour(`mail:${user.email}`, MAILS_PER_ADDRESS_HOUR);
      accounts.sendVerification(user); // not awaited: signing up must not wait for the mail server
    } catch { /* over the mail limit; the account page can send it later */ }
    return signIn(request, user);
  },
  "POST login": async ({ request, body }) => {
    const ip = clientIp(request);
    const email = String(body.email || "").trim().toLowerCase().slice(0, 254);
    const isAdmin = !!email && email === (await getSettings()).adminEmail;
    const bucket = `store:${ip}|${email}`; // nothing may be awaited between this check and recordFail
    const lock = checkLock(bucket);
    if (lock.locked) throw new StoreError(`Terlalu banyak percobaan. Coba lagi dalam ${lock.retryAfter} detik.`, 429);
    limitPerHour(`login:${ip}`, LOGINS_PER_IP_HOUR);
    // Someone else's failed guesses must not keep the owner out where they signed in before,
    // nor the admin at all: this is their only form, and the address is easy to guess.
    if (!isAdmin && !knownSignIns.has(`${ip}|${email}`)) limitPerHour(`login:${email}`, LOGINS_PER_EMAIL_HOUR);
    recordFail(bucket); // before the slow hash, so parallel guesses all count
    if (isAdmin && await signInAdmin(request, email, body.password)) {
      recordSuccess(bucket);
      return { admin: true };
    }
    const { user, tokenVersion } = await accounts.loginUser(email, body.password);
    recordSuccess(bucket);
    if (knownSignIns.size > 5000) knownSignIns.clear();
    if (ip !== "unknown") knownSignIns.add(`${ip}|${email}`);
    return signIn(request, user, tokenVersion);
  },
  "POST verify": ({ request, body }) => {
    limitPerHour(`verify:${clientIp(request)}`, LOGINS_PER_IP_HOUR);
    return accounts.verifyEmail(body.token);
  },
  // Same answer, and the same time to answer, whether or not the address has an account.
  "POST forgot": ({ request, body }) => {
    if (!mailOn()) throw new StoreError("Reset lewat email belum aktif. Hubungi admin.", 503);
    const email = String(body.email || "").trim().toLowerCase().slice(0, 254);
    limitPerHour(`forgot:${clientIp(request)}`, MAIL_REQUESTS_PER_IP_HOUR);
    limitPerHour(`mail:${email}`, MAILS_PER_ADDRESS_HOUR);
    accounts.sendReset(email).catch((e) => console.error("[store] reset:", e.message));
  },
  "POST reset": ({ request, body }) => {
    limitPerHour(`reset:${clientIp(request)}`, MAIL_REQUESTS_PER_IP_HOUR);
    return accounts.resetPassword(body.token, body.password);
  },
  "POST logout": async () => { (await cookies()).delete(accounts.STORE_COOKIE); },
};

function needVerified(user) {
  if (user.mustVerify) throw new StoreError("Verifikasi emailmu dulu. Tautannya sudah kami kirim.", 403);
}

const privateRoutes = {
  "POST verify/send": ({ user }) => {
    limitPerHour(`verify-mail:${user.id}`, MAILS_PER_ADDRESS_HOUR); // apart from "forgot", which strangers can use up
    accounts.sendVerification(user);
  },
  "GET me": async ({ user }) => {
    const [subs, keys, list, discountPct, config] = await Promise.all([
      reports.customerSubs(user.id), accounts.listKeys(user.id), orders.listOrders({ userId: user.id, status: "pending" }),
      orders.loyaltyDiscount(user.id), getStoreConfig()]);
    return { user, subs, keyCount: keys.length, pendingOrders: list.length, discountPct, config: publicConfig(config) };
  },
  "PATCH me": ({ user, body }) => accounts.setName(user.id, body.name),
  "POST password": async ({ request, user, body }) => {
    limitPerHour(`password:${user.id}`, PASSWORDS_PER_HOUR);
    return signIn(request, user, await accounts.setPassword(user.id, body.password, String(body.currentPassword ?? "")));
  },
  "GET keys": async ({ user }) => ({ keys: await accounts.listKeys(user.id) }),
  "POST keys": async ({ user, body }) => {
    needVerified(user);
    limitPerHour(`key:${user.id}`, NEW_KEYS_PER_HOUR);
    return { key: await accounts.createKey(user.id, body.name) };
  },
  "PATCH keys/:id": ({ user, id, body }) => accounts.updateKey(user.id, id, { isActive: body.isActive === true }),
  "DELETE keys/:id": ({ user, id }) => accounts.deleteKey(user.id, id),
  "GET orders": async ({ user }) => {
    const [list, c] = await Promise.all([orders.listOrders({ userId: user.id }), getStoreConfig()]);
    return { orders: list, payment: { auto: gatewayOn(), qrisImage: c.qrisImage, payInstructions: c.payInstructions, contact: c.contact } };
  },
  "POST orders": async ({ user, body }) => {
    needVerified(user);
    limitPerHour(`order:${user.id}`, ORDERS_PER_HOUR);
    return { order: await orders.createOrder(user.id, body) };
  },
  "POST orders/:id/check": async ({ user, id }) => ({ order: await orders.checkOrder(user.id, id) }),
  "GET orders/:id/qr": async ({ user, id }) => {
    const order = (await orders.listOrders({ userId: user.id, status: "pending" })).find((o) => o.id === id && o.gatewayId);
    if (!order) throw new StoreError("Pesanan tidak ditemukan", 404);
    return new Response(await qrPng(order.gatewayId), { headers: { "Content-Type": "image/png", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  },
  "POST orders/:id/claim": ({ user, id, body }) => orders.claimOrder(user.id, id, body.note),
  "POST orders/:id/cancel": ({ user, id }) => orders.cancelOrder(id, user.id),
  "GET wallet": async ({ user }) => ({ balanceMicro: user.balanceMicro, ledger: await reports.customerLedger(user.id) }),
  "GET usage": ({ user, query }) => reports.customerUsage(user.id, query.get("days") || 7),
  "POST redeem": ({ user, body }) => {
    needVerified(user);
    limitPerHour(`redeem:${user.id}`, REDEEMS_PER_HOUR);
    return orders.redeemCode(user.id, body.code);
  },
  "POST gift": async ({ user, body }) => {
    needVerified(user);
    return { code: await orders.createGift(user.id, body.amountIdr) };
  },
  "GET tickets": async ({ user }) => ({ tickets: await tickets.listTickets(user.id) }),
  "POST tickets": ({ user, body }) => {
    limitPerHour(`ticket:${user.id}`, MESSAGES_PER_HOUR);
    return tickets.createTicket(user.id, body);
  },
  "GET tickets/:id": ({ user, id }) => tickets.getTicket(id, user.id),
  "POST tickets/:id": ({ user, id, body }) => {
    limitPerHour(`ticket:${user.id}`, MESSAGES_PER_HOUR);
    return tickets.replyTicket(id, body.body, user.id);
  },
};

/** Payment gateway callback. The signature lets it in; the gateway's own record decides. */
async function paymentWebhook(request) {
  const raw = await readText(request, MAX_WEBHOOK).catch(() => "");
  if (!raw || !validSignature(raw, request.headers.get("x-gateway-signature"))) return json({ error: "Tanda tangan tidak valid" }, 401);
  try {
    const { invoice } = JSON.parse(raw);
    await orders.settleFromGateway(String(invoice?.order_id || ""));
    return json({ ok: true });
  } catch (e) {
    console.error("[store] payment webhook:", e.message); // a non-2xx makes the gateway retry
    return json({ error: "Coba lagi" }, 503);
  }
}

async function handle(request, { params }) {
  const { path } = await params;
  if (request.method === "POST" && path.join("/") === "bayar") return paymentWebhook(request);
  if (publicRoutes[`${request.method} ${path.join("/")}`]) return dispatch(publicRoutes, request, path);
  const user = await accounts.readSession((await cookies()).get(accounts.STORE_COOKIE)?.value);
  if (!user) return json({ error: "Silakan masuk dulu" }, 401);
  return dispatch(privateRoutes, request, path, { user });
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
