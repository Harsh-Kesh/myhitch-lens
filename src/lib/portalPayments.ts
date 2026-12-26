import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Client for the Portal Payments API (the MYHitch Business portal owns the Stripe platform; Lens holds no Stripe
 * key of its own for plan billing). Same design as MYHitch Pass: every call is a JSON POST authenticated with
 * `Authorization: Bearer <PORTAL_PAYMENTS_TOKEN>`, every non-2xx answers `{ error: { code, message } }`, and this
 * module FAILS CLOSED: an unset token or URL, a timeout, a network error or an unreadable answer all come back as
 * `unavailable` (503). Nothing here ever falls back to another Stripe account.
 *
 * Lens uses two of the three kinds of money: recurring plans (the Subscriptions routes below) and one-time payments to
 * MYHitch itself, publishing an approved article or an approved ad (the Portal's "platform fees", platform-intents
 * below). Contract: the Portal repo's docs/PAYMENTS-API.md.
 *
 * The Portal calls Lens back on /api/portal/payments/callback, signed with `X-Portal-Signature`: see
 * verifyPortalCallbackSignature.
 */

export type PortalPaymentsErrorCode =
  | "unauthorized"
  | "app_inactive"
  | "no_account"
  | "not_ready"
  | "invalid_request"
  | "fee_too_high"
  | "amount_too_small"
  | "not_found"
  | "client_secret_mismatch"
  | "account_invalid"
  | "invalid_state"
  | "unavailable"
  | "stripe_error";

const KNOWN_CODES = new Set<string>([
  "unauthorized", "app_inactive", "no_account", "not_ready", "invalid_request", "fee_too_high",
  "amount_too_small", "not_found", "client_secret_mismatch", "account_invalid", "invalid_state", "unavailable", "stripe_error",
]);

export type PortalResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: PortalPaymentsErrorCode; status: number; message: string };

const DEFAULT_TIMEOUT_MS = 10_000;

export interface PortalCallOptions {
  idempotencyKey?: string;
  timeoutMs?: number;
  /** Test seam: the fetch to use. */
  fetchImpl?: typeof fetch;
}

/** The Portal's base URL: PORTAL_PAYMENTS_URL, else the origin Lens already uses for sign-in. */
function baseUrl(): string | null {
  const raw = process.env.PORTAL_PAYMENTS_URL || process.env.NEXT_PUBLIC_PORTAL_URL;
  return raw ? raw.replace(/\/+$/, "") : null;
}

/** True when this deployment can talk to the Portal Payments API at all. */
export function portalPaymentsConfigured(): boolean {
  return !!baseUrl() && !!process.env.PORTAL_PAYMENTS_TOKEN;
}

/**
 * The switch for Lens plan billing: "true" bills plans through the Portal, anything else keeps the old Lens-owned
 * Stripe account. Rollback is unsetting it.
 */
export function subscriptionsViaPortal(): boolean {
  return process.env.SUBSCRIPTIONS_VIA_PORTAL === "true";
}

/**
 * True when the Portal this deployment talks to is a development one (localhost, or a host with a dev / staging /
 * test / sandbox label such as dev.example.com). Lens cannot see the Portal's Stripe mode, so the "switch plans
 * without paying" test tool uses this instead of the old "not a live key" check.
 */
export function portalIsTestEnvironment(): boolean {
  const base = baseUrl();
  if (!base) return false;
  try {
    const host = new URL(base).hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host.endsWith(".localhost")) return true;
    return host.split(".").some((label) => ["dev", "development", "staging", "stage", "test", "sandbox", "qa", "preview"].includes(label));
  } catch {
    return false;
  }
}

const UNAVAILABLE = (message: string): PortalResult<never> => ({ ok: false, code: "unavailable", status: 503, message });

async function call<T>(path: string, body: unknown, opts: PortalCallOptions = {}): Promise<PortalResult<T>> {
  const base = baseUrl();
  const token = process.env.PORTAL_PAYMENTS_TOKEN;
  if (!base || !token) {
    console.error("[portalPayments] the Portal URL or PORTAL_PAYMENTS_TOKEN is not set; refusing (fail closed).");
    return UNAVAILABLE("Payments are not configured yet.");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const res = await (opts.fetchImpl ?? fetch)(`${base}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(opts.idempotencyKey ? { "Idempotency-Key": opts.idempotencyKey } : {}),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
      cache: "no-store",
    });

    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }

    if (res.ok) {
      if (parsed && typeof parsed === "object") return { ok: true, data: parsed as T };
      console.error(`[portalPayments] ${path} answered ${res.status} with an unreadable body`);
      return UNAVAILABLE("Payments are temporarily unavailable.");
    }

    const err = (parsed as { error?: { code?: unknown; message?: unknown } } | null)?.error;
    const rawCode = typeof err?.code === "string" ? err.code : "";
    const message = typeof err?.message === "string" ? err.message : "Payment request failed.";
    if (KNOWN_CODES.has(rawCode)) {
      return { ok: false, code: rawCode as PortalPaymentsErrorCode, status: res.status, message };
    }
    // An error the contract doesn't name: a 5xx is the Portal being unwell, anything else a bad request.
    console.error(`[portalPayments] ${path} answered ${res.status} with an unknown error code`, { code: rawCode });
    return res.status >= 500 ? UNAVAILABLE("Payments are temporarily unavailable.") : { ok: false, code: "invalid_request", status: res.status, message };
  } catch (err) {
    console.error(`[portalPayments] ${path} failed`, { name: err instanceof Error ? err.name : "unknown" });
    return UNAVAILABLE("Payments are temporarily unavailable.");
  } finally {
    clearTimeout(timer);
  }
}

// ── Subscriptions (billing) ─────────────────────────────────────────────────────────────────────
// Lens knows only a `plan_key` ("creator_month", "business_year", ...) and the user's Auth0 id; the Portal maps the
// plan to Stripe prices. See the Portal's docs/PAYMENTS-API.md ("Subscriptions").

export interface PortalSubscription {
  id: string;
  /** Stripe's own status: active | past_due | canceled | incomplete | ... */
  status: string;
  cancel_at_period_end: boolean;
  /** Unix seconds, or null. */
  cancel_at: number | null;
  current_period_end: number | null;
  /**
   * Quantity per plan item key, e.g. { base: 1, seat: 3 }, counted against the plan the subscription's `plan_key`
   * names. `base` is 1 only once the subscription really is on that plan: while a plan change waits for the
   * customer's bank it is missing.
   */
  quantities: Record<string, number>;
  /** What the checkout was started with (Lens: lensUserId, plan, interval) plus app / plan_key / auth0_user_id. */
  metadata: Record<string, string>;
}

export interface PortalCardOnFile {
  brand: string;
  last4: string;
  exp_month: number;
  exp_year: number;
}

/** What a native PaymentSheet needs. */
export interface PortalPaymentSheetKeys {
  client_secret: string;
  customer_id: string;
  ephemeral_key: string;
  publishable_key: string;
}

export function createPortalCheckout(
  input: {
    auth0_user_id: string;
    plan_key: string;
    quantities?: Record<string, number>;
    email?: string;
    name?: string;
    /** Must be on this site's own origin (the Portal refuses anything else). */
    success_url: string;
    cancel_url: string;
    metadata?: Record<string, string>;
  },
  opts?: PortalCallOptions,
): Promise<PortalResult<{ url: string | null; session_id: string | null; resumed?: boolean; subscription?: PortalSubscription }>> {
  // `resumed: true` (url null): the organizer already had the plan and had cancelled it, so nothing was created or
  // charged: it was resumed (the period they paid for carries on).
  return call("/api/payments/billing/checkout-sessions", input, opts);
}

export function verifyPortalCheckoutSession(
  sessionId: string,
  opts?: PortalCallOptions,
): Promise<PortalResult<{ session: { id: string; status: string | null; metadata: Record<string, string> }; plan_key: string | null; subscription: PortalSubscription | null }>> {
  return call("/api/payments/billing/checkout-sessions/verify", { session_id: sessionId }, opts);
}

export function createPortalBillingSession(input: { auth0_user_id: string; return_url: string }, opts?: PortalCallOptions): Promise<PortalResult<{ url: string }>> {
  return call("/api/payments/billing/portal-sessions", input, opts);
}

/** `subscription: null` means none (an answer, not an error). */
export function getPortalSubscription(
  input: { auth0_user_id: string; plan_key: string },
  opts?: PortalCallOptions,
): Promise<PortalResult<{ subscription: PortalSubscription | null; payment_method: PortalCardOnFile | null }>> {
  return call("/api/payments/billing/subscriptions/status", input, opts);
}

/**
 * A business's own subscription terms (NexBoard plan 13zz66): a percentage off (-) or on top of (+) the list price of
 * every active Lens subscription of that customer (planKey null), from its first renewal at or after effectiveFrom,
 * until effectiveUntil. Idempotent on termsId. Path and body as the NexBoard build brief for the Portal states.
 */
export function adjustPortalSubscription(
  input: { termsId: string; auth0UserId: string; planKey: string | null; adjustBp: number; effectiveFrom: string | null; effectiveUntil: string | null },
  opts?: PortalCallOptions,
): Promise<PortalResult<{ status: "applied" | "scheduled" | "refused"; reason: string | null }>> {
  return call("/api/billing/subscriptions/adjust", input, opts);
}

export function updatePortalSubscription(
  input: { auth0_user_id: string; plan_key: string; action: "cancel" | "resume" | "set_quantity"; item?: string; quantity?: number },
  opts?: PortalCallOptions,
): Promise<PortalResult<{ subscription: PortalSubscription }>> {
  return call("/api/payments/billing/subscriptions/update", input, opts);
}

/**
 * Upgrade, downgrade or switch the billing interval of an active subscription. `requires_action` is set when the
 * bank needs the customer: the change waits until the PaymentSheet confirms it.
 */
export function changePortalPlan(
  input: { auth0_user_id: string; from_plan_key: string; to_plan_key: string },
  opts?: PortalCallOptions,
): Promise<PortalResult<{ subscription: PortalSubscription; requires_action: PortalPaymentSheetKeys | null }>> {
  return call("/api/payments/billing/subscriptions/change-plan", input, opts);
}

/** Subscribe from the native app: a subscription waiting for its first payment, and the PaymentSheet's keys. */
export function createPortalPaymentSheet(
  input: { auth0_user_id: string; plan_key: string; quantities?: Record<string, number>; email?: string; name?: string; metadata?: Record<string, string> },
  opts?: PortalCallOptions,
): Promise<PortalResult<(PortalPaymentSheetKeys & { subscription_id: string }) | { resumed: true; subscription: PortalSubscription }>> {
  return call("/api/payments/billing/subscriptions/payment-sheet", input, opts);
}

// ── One-time payments to MYHitch (the Portal's "platform fees") ─────────────────────────────────
// A charge on the Portal's own Stripe account: the money lands in MYHitch's balance. The browser confirms it with the
// returned publishable key (Stripe's Payment Element); no webhook, Lens reads the state with `status`. The Portal
// refuses a charge above the app's `payment_apps.platform_charge_max_cents` (0 by default) with `fee_too_high`.

/** A one-time payment as the Portal reports it (never the client secret). `status` is Stripe's own. */
export interface PortalPlatformPayment {
  id: string;
  status: string;
  amount: number;
  currency: string;
  metadata: Record<string, string>;
  refunded: boolean;
  receipt_url: string | null;
  created: number;
}

export function createPortalPlatformIntent(
  input: {
    auth0_user_id: string;
    amount_cents: number;
    currency: "aud";
    capture_method: "automatic" | "manual";
    receipt_email?: string;
    /** `purpose` (^[a-z0-9_]{1,40}$) is required and becomes the Portal ledger's kind. */
    metadata: Record<string, string> & { purpose: string };
  },
  opts?: PortalCallOptions,
): Promise<PortalResult<{ payment_intent_id: string; client_secret: string; publishable_key: string; livemode: boolean }>> {
  return call("/api/payments/platform-intents", input, opts);
}

export function getPortalPlatformIntent(paymentIntentId: string, opts?: PortalCallOptions): Promise<PortalResult<{ payment_intent: PortalPlatformPayment }>> {
  return call("/api/payments/platform-intents/status", { payment_intent_id: paymentIntentId }, opts);
}

/** Drops an unpaid payment (nothing is charged). `invalid_state` when it was already taken. Idempotent. */
export function cancelPortalPlatformIntent(paymentIntentId: string, opts?: PortalCallOptions): Promise<PortalResult<{ payment_intent: PortalPlatformPayment }>> {
  return call("/api/payments/platform-intents/cancel", { payment_intent_id: paymentIntentId }, opts);
}

/** What a payment's Stripe status means for the order it pays for. */
export function platformPaymentOutcome(status: string): "paid" | "processing" | "open" | "dead" {
  switch (status) {
    case "succeeded":
      return "paid";
    case "processing":
    case "requires_capture":
      return "processing";
    case "canceled":
      return "dead";
    default:
      return "open"; // requires_payment_method, requires_confirmation, requires_action
  }
}

// ── Portal -> Lens callback signature ──────────────────────────────────────────────────────────

/** A callback older (or newer) than this is rejected, so a captured request cannot be replayed later. */
export const CALLBACK_TOLERANCE_SECONDS = 5 * 60;

/** `sha256=<hex HMAC-SHA256(secret, "<timestamp>.<rawBody>")>`: exactly what the Portal sends. */
export function signPortalCallback(secret: string, timestamp: string, rawBody: string): string {
  return `sha256=${createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex")}`;
}

export type CallbackSignatureCheck = { ok: true } | { ok: false; reason: "missing" | "stale" | "bad_signature" };

export function verifyPortalCallbackSignature(
  secret: string,
  rawBody: string,
  timestampHeader: string | null,
  signatureHeader: string | null,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): CallbackSignatureCheck {
  if (!timestampHeader || !signatureHeader) return { ok: false, reason: "missing" };
  const ts = Number(timestampHeader);
  if (!Number.isInteger(ts)) return { ok: false, reason: "bad_signature" };
  if (Math.abs(nowSeconds - ts) > CALLBACK_TOLERANCE_SECONDS) return { ok: false, reason: "stale" };

  const expected = Buffer.from(signPortalCallback(secret, timestampHeader, rawBody));
  const actual = Buffer.from(signatureHeader);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return { ok: false, reason: "bad_signature" };
  return { ok: true };
}
