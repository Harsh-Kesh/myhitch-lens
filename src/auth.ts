import { cache } from "react";
import NextAuth from "next-auth";
import type { JWT } from "next-auth/jwt";
import type { UserRole } from "@/generated/prisma/client";
import Credentials from "next-auth/providers/credentials";

import { authConfig } from "@/auth.config";
import { prisma } from "@/lib/prisma";
import { consumeTicket, portalSessionsValidAfter } from "@/lib/portalDb";
import { signInPortalUser } from "@/lib/portalSignIn";
import { verifyTeamLogin } from "@/lib/teamLogin";

/**
 * What the session needs to know about its account on every request, read from the database (cached for a
 * few seconds so it is not a query per request):
 * - `role`: the CURRENT role. The role in the cookie is only what it was at sign-in; demoting an editor must
 *   take effect now, not at their next sign-in, so the session always carries this one.
 * - `suspended`: a suspended account's session ends.
 * - `validAfter`: global sign-out. Signing out of ANY MYHitch site stamps profiles.sessions_valid_after on the
 *   portal; a Lens session signed in before that stamp counts as ended. That part fails OPEN (see
 *   portalSessionsValidAfter): a portal outage must not lock everyone out.
 * `null` means the user no longer exists (deleted, or the session was issued against another database): the
 * session ends, so the visitor signs in again instead of every save failing on a missing user.
 * If the Lens database itself can't be read, the session keeps its cookie role for this request (fail open,
 * like the rest of the site: nothing else would work either).
 */
const ACCOUNT_STATE_TTL_MS = 20_000;
type AccountState = { role: UserRole; suspended: boolean; validAfter: number };
const accountStateCache = new Map<string, { at: number; value: AccountState | null }>();

async function accountState(userId: string, fresh = false): Promise<AccountState | null | undefined> {
  const hit = accountStateCache.get(userId);
  if (!fresh && hit && Date.now() - hit.at < ACCOUNT_STATE_TTL_MS) return hit.value;
  let value: AccountState | null;
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, suspended: true, deletedAt: true, platformIdentity: { select: { myhitchId: true } } },
    });
    // A deleted account (lib/accountData.ts) is treated as gone: its sessions end.
    if (!user || user.deletedAt) value = null;
    else {
      let validAfter = 0;
      try {
        if (user.platformIdentity) validAfter = await portalSessionsValidAfter(user.platformIdentity.myhitchId);
      } catch {
        validAfter = 0;
      }
      value = { role: user.role, suspended: user.suspended, validAfter };
    }
  } catch {
    return undefined; // the Lens database is unreachable: don't cache, don't decide
  }
  accountStateCache.set(userId, { at: Date.now(), value });
  return value;
}

/**
 * Full Auth.js (NextAuth v5) instance (Node runtime). Extends the edge-safe
 * base config with the portal SSO provider (the only way to sign in).
 *
 * NOTE: the role in the session is the source of truth for authorization —
 * never the client-side localStorage role (now only a UI convenience).
 */
/**
 * Local-testing shortcut: signs in as DEV_LOGIN_EMAIL without the portal. It is
 * registered ONLY under `next dev` (NODE_ENV === "development") AND when
 * DEV_LOGIN_EMAIL is set, so a production build can never expose it.
 */
const devLoginEmail =
  process.env.NODE_ENV === "development" ? process.env.DEV_LOGIN_EMAIL?.trim().toLowerCase() : undefined;

async function devLoginUser(email: string) {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return existing;
  // No account yet: create a plain author. A later real portal sign-in with this
  // verified email links to this row (see portalSignIn step 3).
  const base = email.split("@")[0].toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 24) || "dev";
  return prisma.user.create({
    data: {
      username: `${base}_${Math.floor(1000 + Math.random() * 9000)}`,
      email,
      emailVerified: new Date(),
      passwordHash: null,
      role: "author",
      displayName: base,
      profile: { create: {} },
      wallet: { create: {} },
      rank: { create: {} },
    },
  });
}

const nextAuth = NextAuth({
  ...authConfig,
  callbacks: {
    ...authConfig.callbacks,
    async jwt(params) {
      const token = ((await authConfig.callbacks.jwt(params)) ?? params.token) as JWT;

      if (params.user) {
        token.signedInAt = Date.now(); // a fresh sign-in (authorize already refused suspended accounts)
        return token;
      }
      if (!token.uid) return token;

      // Sessions that predate this claim fall back to their cookie's issue time, once, then it is stable.
      if (typeof token.signedInAt !== "number") {
        token.signedInAt = (typeof token.iat === "number" ? token.iat : Math.floor(Date.now() / 1000)) * 1000;
      }
      // A session UPDATE can be triggered with arbitrary data by any signed-in browser (POST /api/auth/session),
      // so its payload is never trusted; it only skips the cache. Every other request uses the cached state.
      const state = await accountState(token.uid, params.trigger === "update");
      if (state === undefined) return token; // database unreachable: keep what the cookie says
      // null ends the session: Auth.js clears the cookie and treats the visitor as signed out.
      if (state === null) return null;
      if (state.validAfter && token.signedInAt < state.validAfter) return null;
      // A suspended member keeps a read-only session (they see why, and can appeal); every write checks
      // isSuspended(). A suspended staff account has nothing read-only to do, so its session ends.
      if (state.suspended && (state.role === "editor" || state.role === "admin")) return null;
      token.role = state.role;
      return token;
    },
  },
  providers: [
    // MYHitch Business portal SSO. The ONLY credential is a one-time ticket the
    // portal minted for "lens"; it is redeemed atomically against the portal DB
    // and then the Lens user is found, linked or created. `intent` is an
    // unauthenticated UI hint, validated again inside signInPortalUser.
    Credentials({
      id: "portal-sso",
      name: "MYHitch",
      credentials: { ticket: {}, intent: {}, verifier: {} },
      authorize: async (credentials) => {
        const ticket = String(credentials?.ticket ?? "");
        if (!ticket) return null;

        let auth0UserId: string | null;
        try {
          auth0UserId = await consumeTicket(ticket, String(credentials?.verifier ?? ""));
        } catch (error) {
          console.error("[sso] ticket redemption failed", {
            error: error instanceof Error ? error.message : String(error),
          });
          return null; // portal unavailable → fail closed
        }
        if (!auth0UserId) return null; // unknown, expired, used, or wrong audience

        const user = await signInPortalUser(auth0UserId);
        if (!user) return null;
        // A suspended staff account can't sign in; a suspended member signs in read-only (see the jwt callback).
        const state = await accountState(user.id, true);
        if (!state || (state.suspended && (state.role === "editor" || state.role === "admin"))) return null;
        return { id: user.id, name: user.name, email: user.email, role: state.role };
      },
    }),
    // A company team member's own Lens login (lib/teamLogin.ts): the email and password they chose from the owner's
    // invitation. Owners and everyone else sign in through MYHitch. Wrong passwords pause the email for a while.
    Credentials({
      id: "team-login",
      name: "Team login",
      credentials: { email: {}, password: {} },
      authorize: async (credentials) => {
        const user = await verifyTeamLogin(credentials?.email, credentials?.password);
        if (!user) return null;
        const state = await accountState(user.id, true);
        if (!state || state.suspended) return null;
        return { id: user.id, name: user.name, email: user.email, role: state.role };
      },
    }),
    ...(devLoginEmail
      ? [
          Credentials({
            id: "dev-login",
            name: "Dev login",
            credentials: {},
            authorize: async () => {
              const user = await devLoginUser(devLoginEmail);
              if (user.suspended) return null;
              return { id: user.id, name: user.displayName, email: user.email, role: user.role };
            },
          }),
        ]
      : []),
  ],
});

export const { handlers, signIn, signOut, unstable_update: updateSession } = nextAuth;

/**
 * The proxy's gate (src/proxy.ts). The proxy runs on the Node.js runtime in Next 16, so it uses this full
 * instance: its role rules see the account's CURRENT role and a suspended account is signed out, instead of
 * trusting the role written into the cookie at sign-in.
 */
export const proxyAuth = nextAuth.auth;

/**
 * The signed-in session. Cached per request: the dashboard layout and the page both ask for it, and each ask would
 * otherwise decode the cookie and run the sign-out check again.
 */
export const auth = cache(nextAuth.auth);
