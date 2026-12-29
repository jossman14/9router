import {
  getProviderCredentials,
  markAccountUnavailable,
  clearAccountError,
  extractApiKey,
  isValidApiKey,
} from "../services/auth.js";
import { enforceApiKeyRateLimit, enforceApiKeyAccess } from "../services/rateLimitGate.js";
import { getSettings, getProviderConnectionById } from "@/lib/localDb";
import { getModelInfo } from "../services/model.js";
import { getKeyAccessContext, enforceKeyAccess, enforceKeyAccessResolved, hideUpstreamError } from "../services/keyAccess.js";
import { finishVideoPoll, keepsAccount, storeMediaBody, withReservedUnit } from "../services/storeMedia.js";
import { getVideoJob } from "@/lib/store/billing.js";
import { handleVideoProxyCore, getVideoConfig, sanitizeSecrets } from "open-sse/handlers/videoCore.js";
import { errorResponse, unavailableResponse } from "open-sse/utils/error.js";
import { HTTP_STATUS } from "open-sse/config/runtimeConfig.js";
import { updateProviderCredentials, checkAndRefreshToken } from "../services/tokenRefresh.js";
import { withWorkerRefusal } from "@/lib/db/providerEligibility.js";

const NO_AUTH_VIDEO_PROVIDERS = new Set(["veoaifree-web"]);
import * as log from "../utils/logger.js";

// Video generation is xAI-only today; requests without a provider prefix
// (bare model id, or multipart bodies we deliberately don't parse) land here.
const DEFAULT_VIDEO_PROVIDER = "xai";

/**
 * Poll requests carry no model, so the provider comes from the pinned
 * connection (`x-connection-id`, returned on create) or an explicit
 * `?provider=` — falling back to the historical xAI default.
 */
async function resolveGetProvider(request, connectionId) {
  if (connectionId) {
    const conn = await getProviderConnectionById(connectionId).catch(() => null);
    if (conn?.provider && getVideoConfig(conn.provider)) return conn.provider;
  }
  const queried = new URL(request.url).searchParams.get("provider");
  if (queried && getVideoConfig(queried)) return queried;
  return DEFAULT_VIDEO_PROVIDER;
}

// Creation POSTs are billable jobs — only rotate to another account for
// errors that upstream rejects BEFORE creating a job (auth/quota). A 5xx may
// have created the job, so it is returned to the caller instead of re-sent.
const CREATE_ROTATION_STATUSES = new Set([
  HTTP_STATUS.UNAUTHORIZED,
  HTTP_STATUS.PAYMENT_REQUIRED,
  HTTP_STATUS.FORBIDDEN,
  HTTP_STATUS.RATE_LIMITED,
]);

async function requireValidApiKey(request) {
  const apiKey = extractApiKey(request);
  const settings = await getSettings();
  if (settings.requireApiKey) {
    if (!apiKey) return errorResponse(HTTP_STATUS.UNAUTHORIZED, "Missing API key");
    const valid = await isValidApiKey(apiKey);
    if (!valid) return errorResponse(HTTP_STATUS.UNAUTHORIZED, "Invalid API key");
  }
  // Per-API-key RPM rate limit + queue (same gate as chat/messages).
  const gateResult = await enforceApiKeyRateLimit(apiKey);
  if (gateResult?.limited) return gateResult.limited;
  if (gateResult?.release) {
    try { gateResult.release(); } catch {}
  }
  return null;
}

/**
 * Read the request body once, byte-preserving.
 * JSON bodies are additionally parsed so the `model` provider prefix can be
 * resolved (and stripped) — everything else is forwarded exactly as received.
 */
async function readForwardableBody(request) {
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const raw = await request.text();
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { error: errorResponse(HTTP_STATUS.BAD_REQUEST, "Invalid JSON body") };
    }
    return { raw, parsed, contentType };
  }
  // Multipart (or any other content type): forward the exact bytes — parsing
  // and re-encoding FormData would change the multipart boundary.
  const buf = Buffer.from(await request.arrayBuffer());
  return { raw: buf, parsed: null, contentType };
}

async function resolveVideoProvider(parsedBody) {
  if (!parsedBody?.model) return { provider: DEFAULT_VIDEO_PROVIDER, model: null };

  const modelStr = String(parsedBody.model);
  const modelInfo = await getModelInfo(modelStr);
  if (!modelInfo.provider) {
    return { error: errorResponse(HTTP_STATUS.BAD_REQUEST, "Combos are not supported for video generation") };
  }
  if (!getVideoConfig(modelInfo.provider)) {
    // Bare model ids (no explicit "provider/" prefix) fall back to the default
    // video provider — the prefix-less inference targets chat providers only.
    if (!modelStr.includes("/")) {
      return { provider: DEFAULT_VIDEO_PROVIDER, model: modelStr };
    }
    return { error: errorResponse(HTTP_STATUS.BAD_REQUEST, `Provider '${modelInfo.provider}' does not support video generation`) };
  }
  return { provider: modelInfo.provider, model: modelInfo.model };
}

function withConnectionHeader(response, connectionId) {
  if (!connectionId) return response;
  const headers = new Headers(response.headers);
  // Video jobs are account-bound upstream — clients echo this back as
  // `x-connection-id` on GET polls so the same account is used.
  headers.set("x-9router-connection-id", String(connectionId));
  return new Response(response.body, { status: response.status, headers });
}

/**
 * POST /v1/videos/{generations|edits|extensions} — async job creation proxy.
 */
async function doHandleVideoCreate(request, action) {
  const authError = await requireValidApiKey(request);
  if (authError) return authError;

  const bodyInfo = await readForwardableBody(request);
  if (bodyInfo.error) return bodyInfo.error;

  const access = await getKeyAccessContext(request);
  if (access?.store) return createSoldJob(request, access, action, bodyInfo.parsed);

  const resolved = await resolveVideoProvider(bodyInfo.parsed);
  if (resolved.error) return resolved.error;
  const { provider, model } = resolved;
  if (provider !== "kie" && new URL(request.url).pathname.includes("/audio/music")) {
    return errorResponse(HTTP_STATUS.BAD_REQUEST, "Music needs a model from a music provider, e.g. kie/suno-v6-1");
  }

  // Per-key access control: the routed provider/model must be listed. A body
  // we cannot read a model from (multipart) is denied for restricted keys.
  const keyAccessDenied = await enforceKeyAccessResolved(
    access, bodyInfo.parsed?.model ? String(bodyInfo.parsed.model) : "", provider, model
  );
  if (keyAccessDenied) return keyAccessDenied;

  // Fork gate: wildcard model allowlist + total-token quota.
  {
    const apiKey = extractApiKey(request);
    const denied = await enforceApiKeyAccess(apiKey, bodyInfo.parsed?.model || model);
    if (denied) return denied;
  }

  return sendVideoCreate(action, {
    provider, model, bodyInfo,
    preferredConnectionId: request.headers.get("x-connection-id") || null,
    idempotencyKey: request.headers.get("idempotency-key") || null, signal: request.signal,
  });
}

// A customer's video or music job. The gate comes first: their model name is the shop's
// own, and the price row (not the name) says what runs it.
async function createSoldJob(request, access, action, parsed) {
  const requested = parsed?.model ? String(parsed.model) : "";
  const denied = await enforceKeyAccess(access, requested) || await enforceApiKeyAccess(extractApiKey(request), requested);
  if (denied) return denied;

  const clean = storeMediaBody(access, access.kind, parsed);
  if (clean.error) return clean.error;
  const { provider, model, error } = await resolveVideoProvider({ model: access.upstream });
  if (error) return errorResponse(HTTP_STATUS.SERVICE_UNAVAILABLE, "Model ini sedang tidak tersedia. Pilih model lain.");
  access.videoProvider = provider;
  const body = { ...clean.body, model: access.upstream };
  // No Idempotency-Key and no chosen account: both could reach another customer's job.
  return withReservedUnit(access, access.kind, requested, () => sendVideoCreate(action, {
    provider, model, bodyInfo: { raw: JSON.stringify(body), parsed: body, contentType: "application/json" }, preferredConnectionId: null, idempotencyKey: null,
    prepaid: true,
  }), clean.quantity);
}

// A paid job is sent without the client's signal: hanging up must not cancel (and refund) work the provider has started.
async function sendVideoCreate(action, { provider, model, bodyInfo, preferredConnectionId, idempotencyKey, signal, prepaid }) {
  // Strip the provider prefix (e.g. "xai/grok-imagine-video") before forwarding;
  // otherwise forward the original bytes untouched.
  let forwardBody = bodyInfo.raw;
  if (bodyInfo.parsed && model && bodyInfo.parsed.model !== model) {
    forwardBody = JSON.stringify({ ...bodyInfo.parsed, model });
  }

  // noAuth providers — executor-driven generation, no credential needed
  if (NO_AUTH_VIDEO_PROVIDERS.has(provider)) {
    const result = await handleVideoProxyCore({
      provider,
      action,
      rawBody: forwardBody,
      contentType: bodyInfo.contentType || null,
      idempotencyKey: null,
      credentials: null,
      signal,
      log,
    });
    if (result.success) return result.response;
    return errorResponse(result.status || HTTP_STATUS.BAD_GATEWAY, result.error || "Video generation failed");
  }

  const excludeConnectionIds = new Set();
  let lastError = null;
  let lastStatus = null;

  while (true) {
    const credentials = await getProviderCredentials(provider, excludeConnectionIds, model, { preferredConnectionId });

    if (!credentials || credentials.allRateLimited) {
      if (credentials?.allRateLimited) {
        const errorMsg = lastError || credentials.lastError || "Unavailable";
        const status = lastStatus || Number(credentials.lastErrorCode) || HTTP_STATUS.SERVICE_UNAVAILABLE;
        return unavailableResponse(status, `[${provider}/${model || "video"}] ${errorMsg}`, credentials.retryAfter, credentials.retryAfterHuman);
      }
      if (excludeConnectionIds.size === 0) {
        return errorResponse(HTTP_STATUS.BAD_REQUEST, `No credentials for provider: ${provider}`);
      }
      return errorResponse(lastStatus || HTTP_STATUS.SERVICE_UNAVAILABLE, lastError || "All accounts unavailable");
    }

    const refreshedCredentials = await checkAndRefreshToken(provider, credentials);

    const result = await handleVideoProxyCore({
      provider,
      action,
      rawBody: forwardBody,
      contentType: bodyInfo.contentType || null,
      idempotencyKey,
      credentials: refreshedCredentials,
      signal,
      log,
      onCredentialsRefreshed: async (newCreds) => {
        await updateProviderCredentials(credentials.connectionId, {
          accessToken: newCreds.accessToken,
          refreshToken: newCreds.refreshToken,
          // Executor-driven web providers rotate their cookie credential in place.
          apiKey: newCreds.apiKey,
          providerSpecificData: newCreds.providerSpecificData,
          testStatus: "active",
        });
      },
    });

    if (result.success) {
      await clearAccountError(credentials.connectionId, credentials, model);
      log.info("VIDEO", `${provider.toUpperCase()} | ${action} accepted (connection ${credentials.connectionId})`);
      return withConnectionHeader(result.response, credentials.connectionId);
    }

    if (prepaid && keepsAccount(provider, result.status)) return result.response;

    // Record the failure (dashboard shows lastError/errorCode → user sees re-auth is needed)
    const { shouldFallback } = await markAccountUnavailable(
      credentials.connectionId, result.status, sanitizeSecrets(result.error, refreshedCredentials), provider, model
    );

    if (shouldFallback && CREATE_ROTATION_STATUSES.has(result.status)) {
      excludeConnectionIds.add(credentials.connectionId);
      lastError = result.error;
      lastStatus = result.status;
      continue;
    }

    return result.response;
  }
}

/**
 * GET /v1/videos/{request_id} — poll job status.
 * Jobs are account-bound upstream, so no cross-account rotation here: the
 * caller pins the creating account via `x-connection-id` (returned on create).
 */
async function doHandleVideoGet(request, requestId) {
  const authError = await requireValidApiKey(request);
  if (authError) return authError;

  if (!requestId) return errorResponse(HTTP_STATUS.BAD_REQUEST, "Missing video request id");

  // A customer may only poll a job they paid for, on the account that runs it.
  const access = await getKeyAccessContext(request);
  if (access?.store && access.denied) return access.denied;
  const job = access?.store ? await getVideoJob(access.ownerId, requestId) : null;
  if (access?.store && !job) return errorResponse(HTTP_STATUS.NOT_FOUND, access.kind === "music" ? "Musik tidak ditemukan." : "Video tidak ditemukan.");

  const preferredConnectionId = job ? job.connectionId : request.headers.get("x-connection-id") || null;
  const provider = job ? job.provider : await resolveGetProvider(request, preferredConnectionId);

  const credentials = await getProviderCredentials(provider, null, null, { preferredConnectionId });
  if (!credentials || credentials.allRateLimited) {
    if (job) return errorResponse(HTTP_STATUS.SERVICE_UNAVAILABLE, "Status belum bisa dicek. Coba lagi sebentar.");
    return errorResponse(HTTP_STATUS.BAD_REQUEST, `No credentials for provider: ${provider}`);
  }

  const refreshedCredentials = await checkAndRefreshToken(provider, credentials);

  const result = await handleVideoProxyCore({
    provider,
    requestId,
    credentials: refreshedCredentials,
    signal: request.signal,
    log,
    onCredentialsRefreshed: async (newCreds) => {
      await updateProviderCredentials(credentials.connectionId, {
        accessToken: newCreds.accessToken,
        refreshToken: newCreds.refreshToken,
        providerSpecificData: newCreds.providerSpecificData,
        testStatus: "active",
      });
    },
  });

  if (result.success) {
    await clearAccountError(credentials.connectionId, credentials, null);
    if (job) return finishVideoPoll(job, result.response);
    return withConnectionHeader(result.response, credentials.connectionId);
  }

  // A customer polling again and again must not lock the account for everyone, nor an old Kie job every Kie model.
  if (!job && provider !== "kie") {
    await markAccountUnavailable(
      credentials.connectionId, result.status, sanitizeSecrets(result.error, refreshedCredentials), provider, null
    );
  }
  return hideUpstreamError(access, result.response);
}

export const handleVideoCreate = withWorkerRefusal(doHandleVideoCreate);
export const handleVideoGet = withWorkerRefusal(doHandleVideoGet);
