import "server-only";

import { createHash } from "node:crypto";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Server-only client for the MYHitch Business PORTAL's Supabase project
 * (identity, business profile, Stripe account). This is NOT Lens's own
 * database — that is Prisma / DATABASE_URL.
 *
 * Rules this file enforces:
 *  - Explicit column lists only. Never read id_type, id_number or
 *    business_documents; Lens has no need for identity documents.
 *  - Read-only against business data. The portal is the source of truth.
 *  - The single write is `consumeTicket` (atomic single-use SSO redemption).
 *  - The Auth0 user id only ever comes from a redeemed ticket or from an
 *    authenticated Lens user's PlatformIdentity — never from the browser.
 *  - Callers must tell "portal unavailable" (PortalDbError) apart from "not
 *    found" (null) and fail closed on the former.
 */

/** The portal could not be reached or returned an error. NOT the same as "not found". */
export class PortalDbError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PortalDbError";
  }
}

/** The audience Lens's tickets are minted for by the portal's /api/sso/lens. */
const TICKET_AUDIENCE = "lens";

let client: SupabaseClient | null = null;

function db(): SupabaseClient {
  if (client) return client;
  const url = process.env.PORTAL_SUPABASE_URL;
  const key = process.env.PORTAL_SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new PortalDbError("Portal database is not configured.");
  client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

export type PortalProfile = {
  profileId: string;
  auth0UserId: string;
  email: string;
  emailVerified: boolean;
  displayName: string | null;
};

export type PortalBusiness = {
  legalEntityName: string | null;
  tradingName: string | null;
  abn: string | null;
  reviewStatus: string | null;
  contactFullName: string | null;
  website: string | null;
  countryOfRegistration: string | null;
  businessDescription: string | null;
};

export type PortalStripeAccount = {
  accountId: string;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
};

/** The portal's profile for an Auth0 user, or null if none exists yet. */
export async function loadPortalProfile(auth0UserId: string): Promise<PortalProfile | null> {
  const { data, error } = await db()
    .from("profiles")
    .select("id, auth0_user_id, email, email_verified")
    .eq("auth0_user_id", auth0UserId)
    .maybeSingle();
  if (error) throw new PortalDbError(error.message);
  if (!data) return null;
  return {
    profileId: data.id as string,
    auth0UserId: data.auth0_user_id as string,
    email: data.email as string,
    emailVerified: data.email_verified === true,
    // The portal dropped profiles.display_name (the name now comes from the business contact / email).
    displayName: null,
  };
}

/** The portal business profile (identity-document columns deliberately excluded). */
export async function loadPortalBusiness(profileId: string): Promise<PortalBusiness | null> {
  const { data, error } = await db()
    .from("business_profiles")
    // Only columns that still exist: the portal dropped abn, website and business_description, and
    // selecting a missing column fails the whole query (which silently skipped the profile autofill).
    .select("legal_entity_name, trading_name, review_status, contact_full_name, country_of_registration")
    .eq("profile_id", profileId)
    .maybeSingle();
  if (error) throw new PortalDbError(error.message);
  if (!data) return null;
  return {
    legalEntityName: (data.legal_entity_name as string | null) ?? null,
    tradingName: (data.trading_name as string | null) ?? null,
    abn: null,
    reviewStatus: (data.review_status as string | null) ?? null,
    contactFullName: (data.contact_full_name as string | null) ?? null,
    website: null,
    countryOfRegistration: (data.country_of_registration as string | null) ?? null,
    businessDescription: null,
  };
}

/** The author's portal-owned Stripe Connect account, read live. Null if none. */
export async function loadPortalStripeAccount(auth0UserId: string): Promise<PortalStripeAccount | null> {
  const profile = await loadPortalProfile(auth0UserId);
  if (!profile) return null;
  const { data, error } = await db()
    .from("stripe_accounts")
    // Only columns that exist: the portal keeps no payouts flag, and asking for a missing column fails the whole query.
    .select("stripe_account_id, charges_enabled, details_submitted")
    .eq("profile_id", profile.profileId)
    .maybeSingle();
  if (error) throw new PortalDbError(error.message);
  if (!data) return null;
  return {
    accountId: data.stripe_account_id as string,
    chargesEnabled: data.charges_enabled === true,
    // Stripe has everything it asked for and the account is open for business.
    payoutsEnabled: data.charges_enabled === true && data.details_submitted === true,
    detailsSubmitted: data.details_submitted === true,
  };
}

const VERIFIER_RE = /^[A-Za-z0-9_-]{43,128}$/;

/**
 * Atomically redeem an SSO ticket and return the Auth0 user id it was minted
 * for, or null if it is unknown, expired, already used, minted for another
 * site, or bound to a PKCE challenge that `verifier` does not match.
 *
 * ONE conditional UPDATE … RETURNING inside the database (consume_sso_ticket):
 * of N concurrent redemptions exactly one gets a row, and expiry is judged on
 * the DATABASE clock rather than this server's. Never SELECT-then-UPDATE (that
 * is a replay bug).
 */
export async function consumeTicket(ticket: string, verifier?: string): Promise<string | null> {
  const tokenHash = createHash("sha256").update(ticket).digest("hex");
  const challenge =
    typeof verifier === "string" && VERIFIER_RE.test(verifier)
      ? createHash("sha256").update(verifier).digest("base64url")
      : null;

  const { data, error } = await db().rpc("consume_sso_ticket", {
    p_token_hash: tokenHash,
    p_audience: TICKET_AUDIENCE, // a ticket minted for Pass can never match
    p_challenge: challenge,
  });
  if (!error) return ((data as { auth0_user_id: string }[] | null)?.[0]?.auth0_user_id as string | undefined) ?? null;

  // PGRST202 = function not found: the portal's sso_hardening migration is not applied yet. Fall back to
  // the original single conditional UPDATE so sign-in keeps working (no PKCE / DB-clock until it is applied).
  if (error.code !== "PGRST202") throw new PortalDbError(error.message);
  const now = new Date().toISOString();
  const legacy = await db()
    .from("sso_tickets")
    .update({ consumed_at: now })
    .eq("token_hash", tokenHash)
    .eq("audience", TICKET_AUDIENCE)
    .is("consumed_at", null)
    .gt("expires_at", now)
    .select("auth0_user_id")
    .maybeSingle();
  if (legacy.error) throw new PortalDbError(legacy.error.message);
  return (legacy.data?.auth0_user_id as string | undefined) ?? null;
}

/**
 * Epoch ms of the portal's "signed out everywhere" stamp for this Auth0 user (profiles.sessions_valid_after),
 * or 0 for none. Fails OPEN: any error (portal unreachable, migration not applied) returns 0 so a portal
 * outage can never lock everyone out of Lens.
 */
export async function portalSessionsValidAfter(auth0UserId: string): Promise<number> {
  try {
    const { data, error } = await db()
      .from("profiles")
      .select("sessions_valid_after")
      .eq("auth0_user_id", auth0UserId)
      .maybeSingle();
    if (error || !data?.sessions_valid_after) return 0;
    return Date.parse(data.sessions_valid_after as string) || 0;
  } catch {
    return 0;
  }
}
