import "server-only";

/**
 * Client for the MYHitch portal's Accounts API: a university asks Lens to create its students' accounts, and the
 * portal (which owns Auth0) creates them. Lens never creates, sees or chooses a password.
 *
 * Contract, for the portal team (POST, JSON both ways):
 *
 *   POST {PORTAL_ACCOUNTS_URL or NEXT_PUBLIC_PORTAL_URL}/api/lens/accounts
 *   Authorization: Bearer <PORTAL_ACCOUNTS_TOKEN>
 *   Idempotency-Key: <stable per institution + email>
 *   { "email": "kim@student.uni.edu.au", "flow": "student",
 *     "organisation": { "name": "ZZ Coastal University", "slug": "zz-coastal" },
 *     "sign_in_url": "https://<lens>/auth/student?u=zz-coastal" }
 *
 *   200 { "status": "created" }  no Auth0 user had that email: the portal made one with NO password, plus its portal
 *                                profile with no business onboarding, and emailed an Auth0 "Set your password" link
 *                                (password-change ticket, marks the email verified, ~7 days, then sign_in_url).
 *   200 { "status": "resent" }   the account exists but has never signed in: a new "Set your password" link was sent.
 *   200 { "status": "exists" }   the person already has a MYHitch login: nothing was sent (Lens's invite covers it).
 *   4xx/5xx { "error": { "code": "unauthorized" | "invalid_request" | "rate_limited" | "unavailable", "message" } }
 *
 * The portal must refuse any `sign_in_url` that isn't on Lens's own origin. This module FAILS CLOSED: an unset URL or
 * token, a timeout, a network error or an unreadable answer all come back as `unavailable`.
 */

export type PortalAccountStatus = "created" | "resent" | "exists";
export type PortalAccountsErrorCode = "unauthorized" | "invalid_request" | "rate_limited" | "unavailable";

export type PortalAccountResult =
  | { ok: true; status: PortalAccountStatus }
  | { ok: false; code: PortalAccountsErrorCode; status: number; message: string };

export interface PortalAccountRequest {
  email: string;
  flow: "student";
  organisation: { name: string; slug: string };
  sign_in_url: string;
}

const STATUSES = new Set<string>(["created", "resent", "exists"]);
const CODES = new Set<string>(["unauthorized", "invalid_request", "rate_limited", "unavailable"]);
const DEFAULT_TIMEOUT_MS = 10_000;

function baseUrl(): string | null {
  const raw = process.env.PORTAL_ACCOUNTS_URL || process.env.NEXT_PUBLIC_PORTAL_URL;
  return raw ? raw.replace(/\/+$/, "") : null;
}

/** True when this deployment can ask the portal to create accounts. Without it, Console offers invitations only. */
export function portalAccountsConfigured(): boolean {
  return !!baseUrl() && !!process.env.PORTAL_ACCOUNTS_TOKEN;
}

const UNAVAILABLE = (message: string): PortalAccountResult => ({ ok: false, code: "unavailable", status: 503, message });

/** Reads the portal's answer. Exported for tests. */
export function readPortalAccountAnswer(httpStatus: number, body: unknown): PortalAccountResult {
  if (httpStatus >= 200 && httpStatus < 300) {
    const status = (body as { status?: unknown } | null)?.status;
    if (typeof status === "string" && STATUSES.has(status)) return { ok: true, status: status as PortalAccountStatus };
    console.error(`[portalAccounts] answered ${httpStatus} without a known status`);
    return UNAVAILABLE("Account creation is temporarily unavailable.");
  }
  const err = (body as { error?: { code?: unknown; message?: unknown } } | null)?.error;
  const code = typeof err?.code === "string" ? err.code : "";
  const message = typeof err?.message === "string" ? err.message.slice(0, 300) : "The portal refused the request.";
  if (CODES.has(code)) return { ok: false, code: code as PortalAccountsErrorCode, status: httpStatus, message };
  if (httpStatus >= 500) return UNAVAILABLE("Account creation is temporarily unavailable.");
  return { ok: false, code: "invalid_request", status: httpStatus, message };
}

/** Ask the portal to create (or re-send the link for) one student's account. */
export async function requestPortalAccount(
  input: PortalAccountRequest,
  opts: { idempotencyKey?: string; timeoutMs?: number; fetchImpl?: typeof fetch } = {},
): Promise<PortalAccountResult> {
  const base = baseUrl();
  const token = process.env.PORTAL_ACCOUNTS_TOKEN;
  if (!base || !token) return UNAVAILABLE("Account creation isn't turned on yet.");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const res = await (opts.fetchImpl ?? fetch)(`${base}/api/lens/accounts`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(opts.idempotencyKey ? { "Idempotency-Key": opts.idempotencyKey } : {}),
      },
      body: JSON.stringify(input),
      signal: controller.signal,
      cache: "no-store",
      redirect: "error",
    });
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    return readPortalAccountAnswer(res.status, parsed);
  } catch (err) {
    console.error("[portalAccounts] request failed", { name: err instanceof Error ? err.name : "unknown" });
    return UNAVAILABLE("Account creation is temporarily unavailable.");
  } finally {
    clearTimeout(timer);
  }
}
