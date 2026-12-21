"use server";

import { redirect } from "next/navigation";
import { AuthError } from "next-auth";

import { auth, signIn, signOut } from "@/auth";
import { safeNextPath } from "@/lib/portalLinks";
import { usesTeamLogin } from "@/lib/teamLogin";

export type AuthResult = { error: string } | undefined;

/**
 * Final leg of portal SSO: redeem the one-time ticket through the `portal-sso`
 * provider and start the normal Lens session. The ticket is the only credential;
 * `intent` is an unauthenticated UI hint re-validated server-side. Success
 * redirects (thrown by signIn); only failures return here.
 */
export async function completePortalSignIn(
  ticket: string,
  intent?: string,
  next?: string,
  verifier?: string,
): Promise<AuthResult> {
  try {
    await signIn("portal-sso", {
      ticket,
      intent: intent ?? "",
      // PKCE verifier: the portal bound the ticket to its hash; redeeming needs the original.
      verifier: verifier ?? "",
      // Land on the page the user was heading to when it is a safe same-site path.
      redirectTo: safeNextPath(next) ?? "/auth/landing",
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return { error: "This sign-in link has expired or was already used. Please try again." };
    }
    throw error; // NEXT_REDIRECT
  }
}

/**
 * Sign out of Lens AND of the MYHitch Business portal. Ending only the Lens
 * session would leave the portal logged in, so the next Login would bounce
 * straight back in (on a shared computer, as the previous person). After the
 * Lens session is cleared we send the browser through the portal's logout leg,
 * which returns to the Lens home page. Falls back to "/" if the portal URL isn't
 * configured.
 */
export async function logoutUser(): Promise<void> {
  // A company team login (lib/teamLogin.ts) has no MYHitch session to end: back to its own sign-in page.
  const session = await auth();
  const team = session?.user ? await usesTeamLogin(session.user.id).catch(() => false) : false;
  await signOut({ redirect: false });
  if (team) redirect("/team-login");
  const portal = process.env.NEXT_PUBLIC_PORTAL_URL;
  redirect(portal ? new URL("/api/sso/lens/logout", portal).toString() : "/");
}

/** Current authenticated user's role + display name, or null. */
export async function currentSession() {
  const session = await auth();
  if (!session?.user) return null;
  return {
    id: session.user.id,
    role: session.user.role,
    name: session.user.name ?? "",
  };
}
