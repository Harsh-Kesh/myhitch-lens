import "server-only";

/**
 * ORCID sign-in ("Confirm with ORCID"): proves the author owns the iD they show. Off until MYHitch registers Lens with
 * ORCID and sets ORCID_CLIENT_ID and ORCID_CLIENT_SECRET (ORCID_BASE_URL=https://sandbox.orcid.org for testing).
 * Without them, authors can still type their iD (checked by its checksum), shown without the confirmed mark.
 */

export function orcidConfigured(): boolean {
  return !!(process.env.ORCID_CLIENT_ID && process.env.ORCID_CLIENT_SECRET && process.env.AUTH_URL);
}

const base = () => (process.env.ORCID_BASE_URL || "https://orcid.org").replace(/\/+$/, "");
export const orcidRedirectUri = () => `${(process.env.AUTH_URL ?? "").replace(/\/+$/, "")}/api/orcid/callback`;

export function orcidAuthorizeUrl(state: string): string {
  const u = new URL(`${base()}/oauth/authorize`);
  u.searchParams.set("client_id", process.env.ORCID_CLIENT_ID ?? "");
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", "/authenticate");
  u.searchParams.set("redirect_uri", orcidRedirectUri());
  u.searchParams.set("state", state);
  return u.toString();
}

/** Trades the code for the signed-in ORCID iD. Null when ORCID refuses. */
export async function orcidIdFromCode(code: string): Promise<string | null> {
  const res = await fetch(`${base()}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      client_id: process.env.ORCID_CLIENT_ID ?? "",
      client_secret: process.env.ORCID_CLIENT_SECRET ?? "",
      grant_type: "authorization_code",
      code,
      redirect_uri: orcidRedirectUri(),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return null;
  const body = (await res.json().catch(() => null)) as { orcid?: unknown } | null;
  return typeof body?.orcid === "string" ? body.orcid : null;
}
