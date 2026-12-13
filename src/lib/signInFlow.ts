/**
 * Which sign-up the MYHitch portal shows. Lens's sign-in doors (/auth/choose) each send one, and /auth/login passes
 * it to the portal as `flow`. Only `business` asks for business details and a package; the others are the portal's
 * light sign-up (no business questions). A sign-in with no flow (automatic redirects, expired sessions) is left to
 * the portal's default.
 */
export const SIGN_IN_FLOWS = ["student", "member", "author", "business"] as const;
export type SignInFlow = (typeof SIGN_IN_FLOWS)[number];

/** The flow to send the portal, or null for anything that isn't one of ours. */
export function signInFlow(value: string | null | undefined): SignInFlow | null {
  return typeof value === "string" && (SIGN_IN_FLOWS as readonly string[]).includes(value) ? (value as SignInFlow) : null;
}
