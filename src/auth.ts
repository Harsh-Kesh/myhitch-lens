import { cache } from "react";
import NextAuth from "next-auth";
import type { JWT } from "next-auth/jwt";
import Credentials from "next-auth/providers/credentials";

import { authConfig } from "@/auth.config";
import { prisma } from "@/lib/prisma";
import { consumeTicket, portalSessionsValidAfter } from "@/lib/portalDb";
import { signInPortalUser } from "@/lib/portalSignIn";

/**
 * Global sign-out: signing out of ANY MYHitch site stamps profiles.sessions_valid_after on the portal; a
 * Lens session that was signed in before that stamp counts as ended. Cached briefly so it is not a query
 * per request. Fails OPEN (see portalSessionsValidAfter) - a portal outage must not lock everyone out.
 */
const VALID_AFTER_TTL_MS = 20_000;
const validAfterCache = new Map<string, { at: number; value: number }>();

async function signedOutEverywhereAt(userId: string): Promise<number> {
  const hit = validAfterCache.get(userId);
  if (hit && Date.now() - hit.at < VALID_AFTER_TTL_MS) return hit.value;
  let value = 0;
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { platformIdentity: { select: { myhitchId: true } } },
    });
    // The session's user no longer exists (deleted, or the session was issued against another database):
    // end it, so the visitor signs in again instead of every save failing on a missing user.
    if (!user) value = Number.MAX_SAFE_INTEGER;
    else if (user.platformIdentity) value = await portalSessionsValidAfter(user.platformIdentity.myhitchId);
  } catch {
    value = 0;
  }
  validAfterCache.set(userId, { at: Date.now(), value });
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

      // A session UPDATE can be triggered with arbitrary data by any signed-in
      // browser (POST /api/auth/session), so the payload is never trusted: the
      // role is always re-read from the database.
      if (params.trigger === "update" && token.uid) {
        const row = await prisma.user.findUnique({ where: { id: token.uid }, select: { role: true } });
        if (row) token.role = row.role;
      }

      if (params.user) {
        token.signedInAt = Date.now(); // a fresh sign-in
      } else if (token.uid) {
        // Sessions that predate this claim fall back to their cookie's issue time, once, then it is stable.
        if (typeof token.signedInAt !== "number") {
          token.signedInAt = (typeof token.iat === "number" ? token.iat : Math.floor(Date.now() / 1000)) * 1000;
        }
        const validAfter = await signedOutEverywhereAt(token.uid);
        // null ends the session: Auth.js clears the cookie and treats the visitor as signed out.
        if (validAfter && token.signedInAt < validAfter) return null;
      }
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
        return user ? { id: user.id, name: user.name, email: user.email, role: user.role } : null;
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
 * The signed-in session. Cached per request: the dashboard layout and the page both ask for it, and each ask would
 * otherwise decode the cookie and run the sign-out check again.
 */
export const auth = cache(nextAuth.auth);
