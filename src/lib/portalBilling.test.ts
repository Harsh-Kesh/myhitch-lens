import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import {
  handlePortalSubscriptionEvent,
  mapPortalStatus,
  parsePortalPlanKey,
  portalPlanKey,
  rowFromSnapshot,
  type CallbackDeps,
} from "@/lib/portalBilling";
import {
  cancelPortalPlatformIntent,
  changePortalPlan,
  createPortalCheckout,
  createPortalPlatformIntent,
  getPortalPlatformIntent,
  platformPaymentOutcome,
  getPortalSubscription,
  portalIsTestEnvironment,
  signPortalCallback,
  subscriptionsViaPortal,
  verifyPortalCallbackSignature,
  type PortalSubscription,
} from "@/lib/portalPayments";

const sub = (over: Partial<PortalSubscription> = {}): PortalSubscription => ({
  id: "sub_1",
  status: "active",
  cancel_at_period_end: false,
  cancel_at: null,
  current_period_end: 1_900_000_000,
  quantities: { base: 1 },
  metadata: { app: "lens", plan_key: "creator_month", auth0_user_id: "auth0|u1" },
  ...over,
});

// ── plan keys and the row a snapshot becomes ─────────────────────────────────────────────────────

describe("plan keys", () => {
  test("a plan and interval make a plan_key and back", () => {
    assert.equal(portalPlanKey("business", "year"), "business_year");
    assert.deepEqual(parsePortalPlanKey("creator_month"), { plan: "creator", interval: "month" });
    for (const bad of ["free_month", "creator", "creator_week", "lens_creator_month", "", null, undefined, 5]) {
      assert.equal(parsePortalPlanKey(bad), null, String(bad));
    }
  });
  test("Stripe statuses map onto the three Lens knows", () => {
    assert.equal(mapPortalStatus("active"), "active");
    assert.equal(mapPortalStatus("trialing"), "active");
    assert.equal(mapPortalStatus("past_due"), "past_due");
    assert.equal(mapPortalStatus("unpaid"), "past_due");
    assert.equal(mapPortalStatus("canceled"), "canceled");
    for (const s of ["incomplete", "incomplete_expired", "paused", "whatever"]) assert.equal(mapPortalStatus(s), "incomplete");
  });
});

describe("rowFromSnapshot", () => {
  test("the plan and interval come from plan_key, the rest from the subscription", () => {
    const row = rowFromSnapshot("professional_year", sub());
    assert.deepEqual(row, {
      plan: "professional",
      interval: "year",
      status: "active",
      stripeSubscriptionId: "sub_1",
      currentPeriodEnd: new Date(1_900_000_000 * 1000),
      cancelAtPeriodEnd: false,
      extraSeats: 0,
      portalPlanKey: "professional_year",
    });
  });
  test("extra seats count only on Business; a cancellation at the period end (flag or date) is a cancellation", () => {
    assert.equal(rowFromSnapshot("business_month", sub({ quantities: { base: 1, seat: 3 } }))?.extraSeats, 3);
    assert.equal(rowFromSnapshot("creator_month", sub({ quantities: { base: 1, seat: 3 } }))?.extraSeats, 0);
    assert.equal(rowFromSnapshot("business_month", sub({ cancel_at_period_end: true }))?.cancelAtPeriodEnd, true);
    assert.equal(rowFromSnapshot("business_month", sub({ cancel_at: 1_900_000_000 }))?.cancelAtPeriodEnd, true);
    assert.equal(rowFromSnapshot("business_month", sub({ current_period_end: null }))?.currentPeriodEnd, null);
  });
  test("a plan change still waiting for the bank is not applied (base is missing), nor is an unknown plan", () => {
    assert.equal(rowFromSnapshot("creator_year", sub({ quantities: {} })), null);
    assert.equal(rowFromSnapshot("creator_year", sub({ quantities: { base: 2 } })), null);
    assert.equal(rowFromSnapshot("nonsense", sub()), null);
  });
});

// ── the Portal's signed callback ─────────────────────────────────────────────────────────────────

describe("verifyPortalCallbackSignature", () => {
  const secret = "mhc_test_secret";
  const body = JSON.stringify({ id: "evt_1", type: "subscription.updated" });
  const now = 1_800_000_000;
  const ts = String(now);
  const good = signPortalCallback(secret, ts, body);

  test("the exact header the Portal builds is accepted", () => {
    assert.deepEqual(verifyPortalCallbackSignature(secret, body, ts, good, now), { ok: true });
    assert.match(good, /^sha256=[0-9a-f]{64}$/);
  });
  test("a wrong secret, a changed body or a changed timestamp is a bad signature", () => {
    assert.deepEqual(verifyPortalCallbackSignature("other", body, ts, good, now), { ok: false, reason: "bad_signature" });
    assert.deepEqual(verifyPortalCallbackSignature(secret, body + " ", ts, good, now), { ok: false, reason: "bad_signature" });
    assert.deepEqual(verifyPortalCallbackSignature(secret, body, String(now + 1), good, now), { ok: false, reason: "bad_signature" });
    assert.deepEqual(verifyPortalCallbackSignature(secret, body, ts, good.slice(0, -1), now), { ok: false, reason: "bad_signature" });
    assert.deepEqual(verifyPortalCallbackSignature(secret, body, "12.5", good, now), { ok: false, reason: "bad_signature" });
  });
  test("a missing header is refused", () => {
    assert.deepEqual(verifyPortalCallbackSignature(secret, body, null, good, now), { ok: false, reason: "missing" });
    assert.deepEqual(verifyPortalCallbackSignature(secret, body, ts, null, now), { ok: false, reason: "missing" });
  });
  test("a timestamp more than 5 minutes old (or ahead) is stale, even with a valid signature", () => {
    const old = String(now - 301);
    assert.deepEqual(verifyPortalCallbackSignature(secret, body, old, signPortalCallback(secret, old, body), now), { ok: false, reason: "stale" });
    const ahead = String(now + 301);
    assert.deepEqual(verifyPortalCallbackSignature(secret, body, ahead, signPortalCallback(secret, ahead, body), now), { ok: false, reason: "stale" });
    const edge = String(now - 300);
    assert.deepEqual(verifyPortalCallbackSignature(secret, body, edge, signPortalCallback(secret, edge, body), now), { ok: true });
  });
});

describe("the callback route", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });
  const call = async (headers: Record<string, string>, body: string) => {
    const { POST } = await import("@/app/api/portal/payments/callback/route");
    return POST(new Request("https://lens.test/api/portal/payments/callback", { method: "POST", headers, body }));
  };
  const signed = (secret: string, body: string) => {
    const ts = String(Math.floor(Date.now() / 1000));
    return { "x-portal-timestamp": ts, "x-portal-signature": signPortalCallback(secret, ts, body) };
  };

  test("without a secret configured it refuses with 503", async () => {
    delete process.env.PORTAL_PAYMENTS_CALLBACK_SECRET;
    assert.equal((await call({}, "{}")).status, 503);
  });
  test("an unsigned, badly signed or stale request is 400 and nothing is parsed", async () => {
    process.env.PORTAL_PAYMENTS_CALLBACK_SECRET = "mhc_x";
    assert.equal((await call({}, "{}")).status, 400);
    assert.equal((await call({ "x-portal-timestamp": String(Math.floor(Date.now() / 1000)), "x-portal-signature": "sha256=00" }, "{}")).status, 400);
    const stale = String(Math.floor(Date.now() / 1000) - 3600);
    assert.equal((await call({ "x-portal-timestamp": stale, "x-portal-signature": signPortalCallback("mhc_x", stale, "{}") }, "{}")).status, 400);
  });
  test("a correctly signed body that is not JSON is 400", async () => {
    process.env.PORTAL_PAYMENTS_CALLBACK_SECRET = "mhc_x";
    assert.equal((await call(signed("mhc_x", "not json"), "not json")).status, 400);
  });
  test("a correctly signed event of a kind Lens does not use is acknowledged and ignored", async () => {
    process.env.PORTAL_PAYMENTS_CALLBACK_SECRET = "mhc_x";
    const body = JSON.stringify({ id: "evt_9", type: "charge.refunded" });
    const res = await call(signed("mhc_x", body), body);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { received: true, result: "ignored_type" });
  });
});

// ── what to do with a subscription event ─────────────────────────────────────────────────────────

describe("handlePortalSubscriptionEvent", () => {
  const log: string[] = [];
  const deps = (over: Partial<CallbackDeps> = {}): CallbackDeps => ({
    findUserId: async () => "user_1",
    fetchLive: async () => ({ subscription: sub() }),
    apply: async (userId, planKey, s) => {
      log.push(`apply ${userId} ${planKey} ${s.id} ${s.status}`);
      return true;
    },
    end: async (userId, id) => {
      log.push(`end ${userId} ${id}`);
      return true;
    },
    ...over,
  });
  const event = (over: Record<string, unknown> = {}) => ({
    id: "evt_1",
    type: "subscription.updated",
    plan_key: "creator_month",
    auth0_user_id: "auth0|u1",
    subscription: sub(),
    ...over,
  });
  beforeEach(() => {
    log.length = 0;
  });

  test("an update re-reads the subscription and writes THAT, not the event's own snapshot", async () => {
    const live = sub({ status: "past_due", metadata: {}, quantities: { base: 1, seat: 2 } });
    const result = await handlePortalSubscriptionEvent(event({ subscription: sub({ status: "active" }) }), deps({ fetchLive: async () => ({ subscription: live }) }));
    assert.equal(result, "applied");
    assert.deepEqual(log, ["apply user_1 creator_month sub_1 past_due"]);
  });
  test("the same event delivered twice does the same thing twice (idempotent), an old one cannot undo a newer state", async () => {
    const d = deps();
    assert.equal(await handlePortalSubscriptionEvent(event(), d), "applied");
    assert.equal(await handlePortalSubscriptionEvent(event(), d), "applied");
    assert.deepEqual(log, ["apply user_1 creator_month sub_1 active", "apply user_1 creator_month sub_1 active"]);
    log.length = 0;
    // an event from long ago says "active"; the Portal says it has since ended -> it ends, it is not resurrected
    assert.equal(await handlePortalSubscriptionEvent(event(), deps({ fetchLive: async () => ({ subscription: null }) })), "ended");
    assert.deepEqual(log, ["end user_1 sub_1"]);
  });
  test("subscription.deleted ends the plan without asking the Portal", async () => {
    let asked = false;
    const result = await handlePortalSubscriptionEvent(event({ type: "subscription.deleted" }), deps({ fetchLive: async () => { asked = true; return { subscription: null }; } }));
    assert.equal(result, "ended");
    assert.equal(asked, false);
    assert.deepEqual(log, ["end user_1 sub_1"]);
  });
  test("invoice.payment_failed is applied like an update (the live state says past_due)", async () => {
    const result = await handlePortalSubscriptionEvent(event({ type: "invoice.payment_failed" }), deps({ fetchLive: async () => ({ subscription: sub({ status: "past_due" }) }) }));
    assert.equal(result, "applied");
    assert.deepEqual(log, ["apply user_1 creator_month sub_1 past_due"]);
  });
  test("an ended subscription that is no longer the user's current one changes nothing", async () => {
    const result = await handlePortalSubscriptionEvent(event({ type: "subscription.deleted" }), deps({ end: async () => false }));
    assert.equal(result, "ignored_not_current");
  });
  test("a change still waiting for the bank is acknowledged but not applied", async () => {
    const result = await handlePortalSubscriptionEvent(event(), deps({ apply: async () => false }));
    assert.equal(result, "ignored_pending");
  });
  test("other kinds, incomplete events, unknown plans and unknown users are acknowledged and ignored", async () => {
    assert.equal(await handlePortalSubscriptionEvent(event({ type: "payment_intent.succeeded" }), deps()), "ignored_type");
    assert.equal(await handlePortalSubscriptionEvent(event({ plan_key: undefined }), deps()), "ignored_incomplete");
    assert.equal(await handlePortalSubscriptionEvent(event({ auth0_user_id: null }), deps()), "ignored_incomplete");
    assert.equal(await handlePortalSubscriptionEvent(event({ subscription: undefined }), deps()), "ignored_incomplete");
    assert.equal(await handlePortalSubscriptionEvent(event({ plan_key: "pass_enterprise" }), deps()), "ignored_unknown_plan");
    assert.equal(await handlePortalSubscriptionEvent(event(), deps({ findUserId: async () => null })), "ignored_unknown_user");
    assert.equal(await handlePortalSubscriptionEvent(event(), deps({ fetchLive: async () => "unknown_plan" })), "ignored_unknown_plan");
    assert.deepEqual(log, []);
  });
  test("when the Portal cannot be asked (or the database fails) it THROWS, so the Portal and Stripe retry", async () => {
    await assert.rejects(() => handlePortalSubscriptionEvent(event(), deps({ fetchLive: async () => { throw new Error("portal down"); } })), /portal down/);
    await assert.rejects(() => handlePortalSubscriptionEvent(event(), deps({ findUserId: async () => { throw new Error("db"); } })), /db/);
    await assert.rejects(() => handlePortalSubscriptionEvent(event(), deps({ apply: async () => { throw new Error("db"); } })), /db/);
    await assert.rejects(() => handlePortalSubscriptionEvent(event({ type: "subscription.deleted" }), deps({ end: async () => { throw new Error("db"); } })), /db/);
  });
});

// ── the client fails closed ──────────────────────────────────────────────────────────────────────

describe("the Portal client", () => {
  const saved = { ...process.env };
  beforeEach(() => {
    process.env.NEXT_PUBLIC_PORTAL_URL = "https://portal.test/";
    process.env.PORTAL_PAYMENTS_TOKEN = "mhp_test_token";
    delete process.env.PORTAL_PAYMENTS_URL;
  });
  afterEach(() => {
    process.env = { ...saved };
  });
  const reply = (status: number, body: unknown, calls: { url: string; init: RequestInit }[] = []) =>
    (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
    }) as typeof fetch;
  const input = { auth0_user_id: "auth0|u1", plan_key: "creator_month" };

  test("it posts JSON with the bearer token to the Portal, the trailing slash removed", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const result = await getPortalSubscription(input, { fetchImpl: reply(200, { subscription: null, payment_method: null }, calls) });
    assert.deepEqual(result, { ok: true, data: { subscription: null, payment_method: null } });
    assert.equal(calls[0].url, "https://portal.test/api/payments/billing/subscriptions/status");
    const headers = calls[0].init.headers as Record<string, string>;
    assert.equal(headers.Authorization, "Bearer mhp_test_token");
    assert.equal(calls[0].init.method, "POST");
    assert.deepEqual(JSON.parse(String(calls[0].init.body)), input);
  });
  test("no token or no URL is `unavailable` and never reaches the network (fail closed)", async () => {
    let called = false;
    const spy = (async () => { called = true; return new Response("{}"); }) as typeof fetch;
    delete process.env.PORTAL_PAYMENTS_TOKEN;
    assert.deepEqual(await getPortalSubscription(input, { fetchImpl: spy }), { ok: false, code: "unavailable", status: 503, message: "Payments are not configured yet." });
    process.env.PORTAL_PAYMENTS_TOKEN = "mhp_x";
    delete process.env.NEXT_PUBLIC_PORTAL_URL;
    const result = await getPortalSubscription(input, { fetchImpl: spy });
    assert.equal(result.ok, false);
    assert.equal(called, false);
  });
  test("a network error, a timeout, a 5xx and an unreadable answer are all `unavailable`", async () => {
    const down = (async () => { throw new Error("ECONNRESET"); }) as typeof fetch;
    assert.equal((await getPortalSubscription(input, { fetchImpl: down })).ok, false);
    const slow = ((_: unknown, init?: RequestInit) => new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as typeof fetch;
    const timedOut = await getPortalSubscription(input, { fetchImpl: slow, timeoutMs: 20 });
    assert.deepEqual([timedOut.ok, !timedOut.ok && timedOut.code], [false, "unavailable"]);
    const bad = await getPortalSubscription(input, { fetchImpl: reply(500, "<html>boom</html>") });
    assert.deepEqual([bad.ok, !bad.ok && bad.code, !bad.ok && bad.status], [false, "unavailable", 503]);
    const unreadable = await getPortalSubscription(input, { fetchImpl: reply(200, "not json") });
    assert.deepEqual([unreadable.ok, !unreadable.ok && unreadable.code], [false, "unavailable"]);
  });
  test("the contract's error codes come back typed; an unknown code on a 4xx is invalid_request", async () => {
    const refused = await createPortalCheckout(
      { ...input, success_url: "https://lens.test/a", cancel_url: "https://lens.test/b" },
      { fetchImpl: reply(409, { error: { code: "invalid_state", message: "already subscribed" } }) },
    );
    assert.deepEqual(refused, { ok: false, code: "invalid_state", status: 409, message: "already subscribed" });
    const odd = await changePortalPlan({ auth0_user_id: "a", from_plan_key: "creator_month", to_plan_key: "creator_year" }, { fetchImpl: reply(418, { error: { code: "teapot", message: "x" } }) });
    assert.deepEqual([odd.ok, !odd.ok && odd.code], [false, "invalid_request"]);
  });
  test("one-time payments to MYHitch go to platform-intents with a purpose; the ceiling refusal comes back as fee_too_high", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const made = await createPortalPlatformIntent(
      { auth0_user_id: "auth0|u1", amount_cents: 999, currency: "aud", capture_method: "automatic", metadata: { purpose: "lens_article", lensOrderId: "o1" } },
      { fetchImpl: reply(200, { payment_intent_id: "pi_1", client_secret: "pi_1_secret_x", publishable_key: "pk_test_x", livemode: false }, calls) },
    );
    assert.equal(calls[0].url, "https://portal.test/api/payments/platform-intents");
    assert.deepEqual(JSON.parse(String(calls[0].init.body)).metadata, { purpose: "lens_article", lensOrderId: "o1" });
    assert.equal(made.ok && made.data.payment_intent_id, "pi_1");

    const capped = await createPortalPlatformIntent(
      { auth0_user_id: "auth0|u1", amount_cents: 19999, currency: "aud", capture_method: "automatic", metadata: { purpose: "lens_ad" } },
      { fetchImpl: reply(422, { error: { code: "fee_too_high", message: "This app may not take a platform charge of that size." } }) },
    );
    assert.deepEqual([capped.ok, !capped.ok && capped.code], [false, "fee_too_high"]);

    const seen: { url: string; init: RequestInit }[] = [];
    await getPortalPlatformIntent("pi_1", { fetchImpl: reply(200, { payment_intent: { id: "pi_1", status: "succeeded" } }, seen) });
    await cancelPortalPlatformIntent("pi_1", { fetchImpl: reply(200, { payment_intent: { id: "pi_1", status: "canceled" } }, seen) });
    assert.deepEqual(seen.map((c) => c.url), ["https://portal.test/api/payments/platform-intents/status", "https://portal.test/api/payments/platform-intents/cancel"]);
    assert.deepEqual(JSON.parse(String(seen[1].init.body)), { payment_intent_id: "pi_1" });
  });
  test("a one-time payment's Stripe status: only succeeded is paid; a cancelled one can be replaced, an open one must be dropped first", () => {
    assert.equal(platformPaymentOutcome("succeeded"), "paid");
    assert.equal(platformPaymentOutcome("processing"), "processing");
    assert.equal(platformPaymentOutcome("requires_capture"), "processing");
    assert.equal(platformPaymentOutcome("canceled"), "dead");
    for (const s of ["requires_payment_method", "requires_confirmation", "requires_action", "anything"]) assert.equal(platformPaymentOutcome(s), "open");
  });
  test("SUBSCRIPTIONS_VIA_PORTAL is on only when it says true", () => {
    for (const [value, expected] of [["true", true], ["1", false], ["TRUE", false], ["", false], [undefined, false]] as const) {
      if (value === undefined) delete process.env.SUBSCRIPTIONS_VIA_PORTAL;
      else process.env.SUBSCRIPTIONS_VIA_PORTAL = value;
      assert.equal(subscriptionsViaPortal(), expected, String(value));
    }
  });
  test("only a development Portal counts as a test environment (it gates the pay-nothing plan switch)", () => {
    for (const [url, expected] of [
      ["http://localhost:3000", true],
      ["https://dev.portal.example.com", true],
      ["https://portal-staging.example.com", false],
      ["https://staging.portal.example.com", true],
      ["https://business.myhitch.com.au", false],
      ["https://portal.example.com", false],
      ["not a url", false],
    ] as const) {
      process.env.NEXT_PUBLIC_PORTAL_URL = url;
      assert.equal(portalIsTestEnvironment(), expected, url);
    }
    delete process.env.NEXT_PUBLIC_PORTAL_URL;
    assert.equal(portalIsTestEnvironment(), false);
  });
});
