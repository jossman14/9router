// Regression: combo-level circuit breaker. A member that fails 3x in a row
// (e.g. srbyte 502s) is skipped for the cooldown while at least one healthy
// member exists, so subsequent requests go straight to a healthy member.
// Success or a request-scoped 4xx resets the strike count. Fail-open:
// if every member is cooling down, the full rotation is still attempted.
// Failover is fail-fast: within one request each member is checked exactly once
// and errors move to the next member immediately, with no waiting.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { handleComboChat, _setBreakerOptions, resetComboRotation } from "../../open-sse/services/combo.js";
import { TRANSIENT_COOLDOWN_MS } from "../../open-sse/config/errorConfig.js";

const silentLog = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function okChat(answer = "hello") {
  return jsonResponse({
    id: "chatcmpl-test",
    object: "chat.completion",
    choices: [{ index: 0, message: { role: "assistant", content: answer }, finish_reason: "stop" }],
  });
}

function badGateway() {
  return jsonResponse({ error: { message: "bad gateway", type: "server_error" } }, 502);
}

const TEST_COOLDOWN_MS = 120;

beforeEach(() => {
  _setBreakerOptions({ cooldownMs: TEST_COOLDOWN_MS, reset: true });
});

afterEach(() => {
  // Restore production cooldown and clear state so other suites are unaffected.
  _setBreakerOptions({ cooldownMs: TRANSIENT_COOLDOWN_MS, reset: true });
});

async function run(handleSingleModel, models = ["m1", "m2"]) {
  return handleComboChat({
    body: { model: "combo/test", messages: [{ role: "user", content: "hi" }] },
    models,
    handleSingleModel,
    log: silentLog,
    comboName: "testcombo",
    comboStrategy: "fallback",
  });
}

describe("combo circuit breaker", () => {
  it("skips a member after 3 consecutive 502s and routes to the healthy one", async () => {
    const calls = [];
    let m1Fail = true;
    const handleSingleModel = vi.fn(async (_body, modelStr) => {
      calls.push(modelStr);
      if (modelStr === "m1" && m1Fail) return badGateway();
      return okChat(`from ${modelStr}`);
    });

    // Request 1: m1 fails 502 -> fallthrough -> m2 serves.
    let res = await run(handleSingleModel);
    expect(res.status).toBe(200);
    expect(calls).toEqual(["m1", "m2"]);
    // Request 2: m1 fails again (2nd strike).
    calls.length = 0;
    await run(handleSingleModel);
    expect(calls).toEqual(["m1", "m2"]);
    // Request 3: m1 hits the 3-strike threshold but still runs (not yet open).
    calls.length = 0;
    await run(handleSingleModel);
    expect(calls).toEqual(["m1", "m2"]);
    // Request 4: breaker is open -> m1 is skipped, m2 answers directly.
    calls.length = 0;
    res = await run(handleSingleModel);
    expect(res.status).toBe(200);
    expect(calls).toEqual(["m2"]);
    expect(await res.text()).toContain("from m2");

    // After the cooldown elapses, m1 is retried again (still failing here).
    m1Fail = false;
    await new Promise((resolve) => setTimeout(resolve, TEST_COOLDOWN_MS + 60));
    calls.length = 0;
    res = await run(handleSingleModel);
    expect(calls[0]).toBe("m1");
    expect(await res.text()).toContain("from m1");
  }, 10000);

  it("resets strikes when the member succeeds", async () => {
    const calls = [];
    let fail = true;
    const handleSingleModel = async (_body, modelStr) => {
      calls.push(modelStr);
      if (modelStr === "m1") {
        if (fail) return badGateway();
        // Succeed exactly twice (2 strikes) then keep failing: the success
        // must reset the counter, so the breaker never opens.
        return okChat(`from ${modelStr}`);
      }
      return okChat(`from ${modelStr}`);
    };
    // 2 strikes...
    for (let i = 0; i < 2; i++) await run(handleSingleModel);
    // ...success resets...
    fail = false;
    await run(handleSingleModel);
    // ...break closed again: 2 more strikes must not open the breaker.
    fail = true;
    for (let i = 0; i < 2; i++) await run(handleSingleModel);
    calls.length = 0;
    await run(handleSingleModel);
    expect(calls).toEqual(["m1", "m2"]);
  });

  it("resets strikes on request-scoped 4xx (request's fault, not the member's)", async () => {
    const calls = [];
    const handleSingleModel = async (_body, modelStr) => {
      calls.push(modelStr);
      if (modelStr === "m1") {
        return jsonResponse({ error: { message: "Request validation failed" } }, 400);
      }
      return badGateway(); // m2 also fails so we observe breaker state via call order
    };
    for (let i = 0; i < 10; i++) await run(handleSingleModel);
    // m1's request-scoped 400s never open a breaker (they reset strikes). m2's
    // 502s accumulate, so from request 4 onward the cooldown-skipped m2 leaves
    // only m1: request 1 tries [m1, m2] (2 calls), request 2 tries [m1, m2]
    // (2), request 3 tries [m1, m2] (2), requests 4–10 try [m1] only (7).
    expect(calls.length).toBe(3 * 2 + 7 * 1);
  });

  it("strict skip: open member never retried mid-cooldown even when healthy members fail", async () => {
    const calls = [];
    // m2 stays healthy; m1 cooldown means it must not appear on request 4+.
    // On request 4, m2 also returns 500 — the failure should surface from m2
    // alone, without ever touching the breaker-open m1.
    let m2Fail = false;
    const handleSingleModel = async (_body, modelStr) => {
      calls.push(modelStr);
      if (modelStr === "m1") return badGateway();
      return m2Fail
        ? jsonResponse({ error: { message: "boom" } }, 500)
        : okChat(`from ${modelStr}`);
    };
    for (let i = 0; i < 3; i++) await run(handleSingleModel);
    m2Fail = true;
    calls.length = 0;
    const res = await run(handleSingleModel);
    expect(calls).toEqual(["m2"]); // m1 skipped by cooldown, m2 attempted
    expect(res.status).toBe(500);  // m2's live error surfaces, m1 not retried
  });

  it("fail-open: single-member combo is never fully skipped", async () => {
    const handleSingleModel = async () => badGateway();
    for (let i = 0; i < 5; i++) {
      const res = await run(handleSingleModel, ["only"]);
      expect(res.status).toBe(502);
    }
  });

  it("fail-fast: one request checks each member exactly once with no waiting", async () => {
    const calls = [];
    const timestamps = [];
    const handleSingleModel = async (_body, modelStr) => {
      calls.push(modelStr);
      timestamps.push(Date.now());
      if (modelStr === "m1" || modelStr === "m2") {
        return jsonResponse({ error: { message: "boom", type: "server_error" } }, 502);
      }
      return okChat(`from ${modelStr}`);
    };
    const started = Date.now();
    const res = await run(handleSingleModel, ["m1", "m2", "m3"]);
    const elapsed = Date.now() - started;
    expect(res.status).toBe(200);
    // Each member attempted exactly once, in order, no repeats, no stalling:
    // the first error must hand off to the next member immediately.
    expect(calls).toEqual(["m1", "m2", "m3"]);
    expect(elapsed).toBeLessThan(2000);
    expect(await res.text()).toContain("from m3");
  });

  it("resetComboRotation clears open breaker state", async () => {
    const calls = [];
    const handleSingleModel = async (_body, modelStr) => {
      calls.push(modelStr);
      return modelStr === "m1" ? badGateway() : okChat(`from ${modelStr}`);
    };
    for (let i = 0; i < 3; i++) await run(handleSingleModel);
    calls.length = 0;
    await run(handleSingleModel);
    expect(calls).toEqual(["m2"]); // breaker open -> m1 skipped
    resetComboRotation("testcombo");
    calls.length = 0;
    await run(handleSingleModel);
    expect(calls).toEqual(["m1", "m2"]); // cleared -> m1 retried first again
  });
});

describe("combo — local rpm/concurrency cap spills over", () => {
  const localLimit = () => new Response(JSON.stringify({ error: { message: "limit" } }), {
    status: 429, headers: { "content-type": "application/json", "x-9router-local-limit": "1" },
  });

  it("serves from the next member and keeps the first member primary", async () => {
    const calls = [];
    const handler = async (_b, m) => { calls.push(m); return m === "m1" ? localLimit() : okChat(); };
    for (let i = 0; i < 4; i++) expect((await run(handler)).status).toBe(200);
    // Never tripped: m1 is still tried first on every request.
    expect(calls).toEqual(["m1", "m2", "m1", "m2", "m1", "m2", "m1", "m2"]);
  });
});
