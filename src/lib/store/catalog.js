// What a purchase can be spent on. Shared by the shop, the order check and billing,
// so nothing is sold that no model would accept.

/**
 * Does a package pay for this model? One without a model list covers the seller's own
 * stock only: resold models cost real money per token, some of them hundreds of times
 * what a package token sells for. The seller can still list one by name.
 */
export const covers = (allowedModels, price) => (allowedModels.length ? allowedModels.includes(price.model) : !price.balanceOnly);

/** Models on sale that a package covers. */
export const usableModels = (prices, pkg) => prices.filter((p) => p.kind === pkg.kind && covers(pkg.allowedModels, p));

/** A model with a balance price; the others are free or come with a package. */
export const paidFromBalance = (p) => !p.isFree && (p.kind === "text" ? p.inputIdr + p.outputIdr > 0 : p.unitIdr > 0);
