import type { NextAuthConfig } from "next-auth";
import type { UserRole } from "@/generated/prisma/client";

/**
 * Edge-safe base config shared by the middleware and the full Node config.
 * It must NOT import Prisma/bcrypt — the Credentials provider (which does) is
 * added only in `auth.ts`, which runs in the Node runtime.
 */

/** Portal areas that require a logged-in session. */
const PORTAL_PREFIXES = [
  "/explore",
  "/categories",
  "/submit",
  "/submit-article",
  "/analytics",
  "/governance",
  "/integrations",
  "/author-dashboard",
  "/reader-dashboard",
  "/editorial",
  "/trust-safety",
  "/magazine",
  "/issues",
  "/panel",
  "/exchange",
  "/article",
  "/profile",
  "/company",
  "/billing",
  "/lens-academic",
  "/institution",
  "/research",
  "/student",
  "/research-print",
  "/advertise",
  "/pay",
];

/**
 * Role-gated areas. A logged-in user whose role is not listed is redirected
 * away (to /explore) rather than shown a page they shouldn't act on. Anything
 * not listed here is open to every signed-in user (reading, marketplace,
 * governance appeals, personal dashboard). Enforced centrally in the edge
 * middleware; server actions re-check as defense-in-depth.
 */
const ROLE_RULES: { prefix: string; roles: UserRole[] }[] = [
  { prefix: "/editorial", roles: ["editor", "admin"] },
  { prefix: "/trust-safety", roles: ["editor", "admin"] },
  { prefix: "/magazine", roles: ["editor", "admin"] },
  // Editor/admin accounts are MYHitch staff — moderation and platform
  // operation, not authorship. They don't write from these accounts, so
  // there's no reason for them to reach the authoring workspace itself.
  { prefix: "/submit", roles: ["author"] },
  { prefix: "/author-dashboard", roles: ["author"] },
  { prefix: "/analytics", roles: ["author", "editor", "admin", "corporate"] },
  // Not author-facing: these toggles are a single, platform-wide switch (no
  // per-author or per-article scoping behind them yet), so exposing them to
  // authors implies personal control that doesn't actually exist.
  { prefix: "/integrations", roles: ["editor", "admin"] },
  // The ownership/sponsorship marketplace and the policy/appeals page are
  // reader- and author-facing self-service surfaces — staff have no task to
  // perform there today (an editor isn't a buyer, seller, or appellant).
  { prefix: "/panel", roles: ["reader", "author", "corporate"] },
  { prefix: "/governance", roles: ["reader", "author", "corporate"] },
  // Pre-publication Exchange Hub submissions — an authoring action, same
  // reasoning as /submit. Editors handle the resulting queue from /editorial,
  // where they already work, rather than getting a second route. Admin is
  // additionally allowed here to manage MYHitch Mart / partner opportunity
  // listings (see ExternalOpportunitiesAdmin) — a platform-operations task,
  // not something company editors touch.
  { prefix: "/exchange", roles: ["author", "admin"] },
  // Company accounts: the company dashboard (team, seats, review) and the Lens
  // Business magazine page studio. Sub-accounts are "corporate", but an author
  // or reader can own a company too, set up from their own Lens Business plan
  // or through the MYHitch hub. The pages and their actions check membership
  // (company/actions.ts, lib/businessMagazine.ts); staff have no company.
  { prefix: "/company", roles: ["corporate", "author", "reader"] },
  // One-time advertising bookings (pay per publication): anyone with a Lens account, not staff (they review them at
  // /editorial/ads).
  { prefix: "/advertise", roles: ["reader", "author", "corporate"] },
  // Paying for an approved article or ad through the Portal (the page checks the order is the user's own).
  { prefix: "/pay", roles: ["reader", "author", "corporate"] },
];

export const authConfig = {
  session: { strategy: "jwt" },
  pages: { signIn: "/auth/login" },
  trustHost: true,
  providers: [], // real provider added in auth.ts
  callbacks: {
    authorized({ auth, request }) {
      const isLoggedIn = Boolean(auth?.user);
      const { pathname } = request.nextUrl;
      const isPortal = PORTAL_PREFIXES.some(
        (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
      );
      if (isPortal && !isLoggedIn) return false; // → redirect to signIn page

      if (isLoggedIn) {
        const role = (auth!.user as { role?: UserRole }).role;
        const rule = ROLE_RULES.find(
          (r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`),
        );
        if (rule && (!role || !rule.roles.includes(role))) {
          // Logged in but wrong role → send to the universal feed.
          return Response.redirect(new URL("/explore", request.nextUrl));
        }
      }
      return true;
    },
    jwt({ token, user }) {
      if (user) {
        token.uid = user.id as string;
        token.role = (user as { role: UserRole }).role;
      }
      // Session UPDATES are deliberately not handled here: the update payload
      // can be sent by any signed-in browser, so it must never be trusted. The
      // Node-runtime config in auth.ts re-derives the role from the database.
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = token.uid as string;
        session.user.role = token.role as UserRole;
      }
      return session;
    },
  },
} satisfies NextAuthConfig;
