// Admin side of the store. src/dashboardGuard.js lists /api/sales in
// ALWAYS_PROTECTED, so every request here already carries a dashboard session.
import { getCombos } from "@/lib/localDb";
import { getStock } from "@/lib/store/stock";
import { kieCredit } from "@/lib/store/kieCredit";
import { followSource, resellerState, setOnSale, syncNow } from "@/lib/store/reseller";
import { dispatch } from "@/lib/store/http";
import { getStoreConfig, manualPay, setStoreConfig } from "@/lib/store/config";
import { markVerified, setPassword } from "@/lib/store/accounts";
import { gatewayOn } from "@/lib/store/gateway";
import { mailOn } from "@/lib/store/mail";
import * as orders from "@/lib/store/orders";
import * as reports from "@/lib/store/reports";
import * as tickets from "@/lib/store/tickets";

export const dynamic = "force-dynamic";

const routes = {
  "GET overview": async () => {
    const [numbers, config, { rate, providers }] = await Promise.all([reports.salesOverview(), getStoreConfig(), resellerState()]);
    return { ...numbers, rate, open: config.open, hasContact: !!config.contact, sellKie: config.sellKie, kie: providers.kie?.status || null, canPay: gatewayOn() || manualPay(config) };
  },
  "GET orders": async ({ query }) => ({ orders: await orders.listOrders({ status: query.get("status") || undefined, limit: 200 }) }),
  "POST orders/:id/confirm": ({ id }) => orders.confirmOrder(id),
  "POST orders/:id/cancel": ({ id }) => orders.cancelOrder(id),
  "GET catalog": async () => {
    const [packages, prices, combos, stock, reseller, config] = await Promise.all([orders.listPackages({ all: true }), reports.listPrices({ all: true }), getCombos(), getStock(), resellerState(), getStoreConfig()]);
    return { packages, prices, combos: combos.map((c) => c.name), stock, reseller, config };
  },
  "POST resell": async ({ body: { sellOwn, sellMoyra, sellKenari, sellKie, markupPct } }) => {
    await setStoreConfig({ sellOwn, sellMoyra, sellKenari, sellKie, markupPct });
    await syncNow();
  },
  "POST packages": async ({ body }) => ({ id: await reports.savePackage(body) }),
  "POST prices": ({ body }) => reports.savePrice(body),
  "POST prices/sale": ({ body }) => setOnSale(body.model, body.on === true),
  "POST prices/auto": ({ body }) => followSource(body.model),
  "GET kie-credit": () => kieCredit(),
  "POST prices/delete": ({ body }) => reports.deletePrice(body.model),
  "GET customers": async ({ query }) => ({ customers: await reports.listCustomers(query.get("q") || "") }),
  "POST customers/:id/active": ({ id, body }) => reports.setCustomerActive(id, body.isActive === true),
  "POST customers/:id/balance": ({ id, body }) => reports.adjustBalance(id, body.amountIdr, body.note),
  "POST customers/:id/password": async ({ id, body }) => { await setPassword(id, body.password); },
  "POST customers/:id/verify": ({ id }) => markVerified(id),
  "GET codes": async () => ({ codes: await reports.listCodes() }),
  "POST codes": async ({ body }) => ({ code: await orders.createCode(body) }),
  "POST codes/revoke": ({ body }) => reports.revokeCode(body.code),
  "GET tickets": async () => ({ tickets: await tickets.listTickets() }),
  "GET tickets/:id": ({ id }) => tickets.getTicket(id),
  "POST tickets/:id": ({ id, body }) => tickets.replyTicket(id, body.body),
  "POST tickets/:id/close": ({ id }) => tickets.closeTicket(id),
  "GET config": async () => ({ ...(await getStoreConfig()), autoPay: gatewayOn(), mail: mailOn() }),
  "POST config": ({ body }) => setStoreConfig(body),
};

const handle = async (request, { params }) => dispatch(routes, request, (await params).path);

export { handle as GET, handle as POST };
