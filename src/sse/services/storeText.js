// Text requests bought with a customer key: what they will cost is set aside first,
// so many requests sent at once cannot spend the same balance.
import { errorResponse } from "open-sse/utils/error.js";
import { roughInputTokens } from "open-sse/utils/usageTracking.js";
import { holdText } from "@/lib/store/billing.js";

const LIMIT_FIELDS = ["max_tokens", "max_completion_tokens", "max_output_tokens"];

/** `{ release }`, or `{ denied }`. Lowers the answer limit in `body` to what the customer can pay for. */
export async function holdRequest(ctx, body, endpoint, embeddingTokens = 0) {
  const asked = LIMIT_FIELDS.map((k) => Number(body[k])).filter((n) => n > 0);
  const hold = await holdText({
    userId: ctx.ownerId, model: ctx.billedModel,
    input: embeddingTokens || roughInputTokens(body),
    output: embeddingTokens ? 1 : asked.length ? Math.max(...asked) : 0,
  });
  if (!hold.ok) {
    return { denied: errorResponse(402, "Sisa token atau saldo tidak cukup untuk permintaan sebesar ini, termasuk yang masih berjalan. Isi ulang di halaman /beli.", { "x-should-retry": "false" }) };
  }
  if (hold.maxOutput && !embeddingTokens) capOutput(body, endpoint, hold.maxOutput);
  return { release: hold.release };
}

function capOutput(body, endpoint, max) {
  const present = LIMIT_FIELDS.filter((k) => body[k] !== undefined);
  if (!present.length) present.push(/\/responses/.test(endpoint || "") ? "max_output_tokens" : "max_tokens");
  for (const k of present) body[k] = Number(body[k]) > 0 ? Math.min(Number(body[k]), max) : max;
  // Claude refuses a thinking budget that does not fit in the answer.
  if (Number(body.thinking?.budget_tokens) >= max) delete body.thinking;
}
