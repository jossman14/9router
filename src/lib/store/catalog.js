// What a purchase can be spent on. Shared by the shop, the order check and billing,
// so nothing is sold that no model would accept.

const CASED = { gpt: "GPT", oss: "OSS", glm: "GLM", hy4: "HY4", deepseek: "DeepSeek", minimax: "MiniMax", mimo: "MiMo" };
/** The name to show: the seller's label, or the id made readable ("glm-5-4" → "GLM 5.4"). */
export const modelName = ({ label, model }) => (label && label !== model ? label
  : model.split("/").pop().replace(/(\d)-(\d)(?=-|$)/g, "$1.$2").split("-").filter(Boolean)
    .map((w) => CASED[w] || (/^[a-np-z]?[\d.]+[bk]?$/.test(w) ? w.toUpperCase() : /^o?\d/.test(w) ? w : w[0].toUpperCase() + w.slice(1))).join(" "));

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

/**
 * What 1M package tokens are worth in dollars of Ollama allowance. A model dearer than that
 * uses more than one package token per token, a cheaper one less, so no model can be used at
 * a loss. Fixed: changing it changes what packages already sold are worth.
 */
export const PACKAGE_USD_PER_M = 0.19;
/** What a dollar of allowance costs the seller: the plan gives US$60 for US$20. */
export const ALLOWANCE_COST = 1 / 3;
/** Input tokens per output token, wherever the shop estimates how far something goes. */
export const TYPICAL_INPUT = 3;

/** Package tokens per token of a model that costs the seller `usd` per 1M. Rounded up to two decimals. */
export const packRate = (usd) => Math.max(0.01, Math.ceil((usd / (PACKAGE_USD_PER_M * ALLOWANCE_COST)) * 100 - 1e-6) / 100);
/** Rows without a known cost (added by hand) go by their own price, on the safe side. */
const UNKNOWN_COST_IDR = 1000;
export const packRates = (price) => [[price.packInput, price.inputIdr], [price.packOutput, price.outputIdr]]
  .map(([known, idr]) => (known > 0 ? known : Math.max(1, Math.ceil((idr || 0) / (UNKNOWN_COST_IDR / 100)) / 100)));

/** Package tokens one request uses. */
export function packageTokens(price, input, output) {
  const [perInput, perOutput] = packRates(price);
  const least = price.minIdr > 0 ? (price.minIdr / (price.costInputIdr || price.inputIdr || price.minIdr)) * 1e6 * perInput : 0;
  return Math.ceil(Math.max(input * perInput + output * perOutput, least) - 1e-6);
}

/** Roughly how many tokens of this model a package of `quota` gives. */
export const modelTokens = (price, quota) => (quota * (TYPICAL_INPUT + 1)) / packageTokens(price, TYPICAL_INPUT * 1e6, 1e6) * 1e6;

/** Roughly how many tokens of this model a balance pays for. */
export function balanceTokens(price, idr) {
  const perMix = TYPICAL_INPUT * price.inputIdr + price.outputIdr;
  return perMix > 0 && idr > 0 && idr >= price.minIdr ? (idr * (TYPICAL_INPUT + 1) * 1e6) / perMix : 0;
}

/** Roughly how many tokens of this model a customer can still use right now, by what pays for them. */
export function tokensLeft(price, subs, balanceIdr) {
  const quota = subs.filter((s) => s.usable && s.kind === "text" && covers(s.allowedModels, price))
    .reduce((n, s) => n + Math.max(0, Math.min(s.tokenQuota - s.tokensUsed, s.weeklyQuota > 0 ? s.weeklyQuota - s.weekUsed : Infinity)), 0);
  return { pack: Math.floor(modelTokens(price, quota)), balance: Math.floor(balanceTokens(price, balanceIdr)) };
}

/** What a text package costs the seller when it is used up. */
export const packageCostIdr = (tokens, rate) => (tokens / 1e6) * PACKAGE_USD_PER_M * ALLOWANCE_COST * rate;
