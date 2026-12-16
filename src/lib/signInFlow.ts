/**
 * Which sign-up the MYHitch portal shows. Lens's sign-in doors (/auth/choose) each send one, and /auth/login passes
 * it to the portal as `flow`. Authors sign up with `business`: business details and a package. Students and
 * university staff get the portal's light sign-up (no business questions). A sign-in with no flow (automatic
 * redirects, expired sessions) is left to the portal's default.
 */
export const SIGN_IN_FLOWS = ["student", "member", "business"] as const;
export type SignInFlow = (typeof SIGN_IN_FLOWS)[number];

/**
 * The flow to send the portal, or null for anything that isn't one of ours. The old quick author sign-up
 * (`author`, still in older links and emails) becomes `business`: authors always give their business details.
 */
export function signInFlow(value: string | null | undefined): SignInFlow | null {
  if (value === "author") return "business";
  return typeof value === "string" && (SIGN_IN_FLOWS as readonly string[]).includes(value) ? (value as SignInFlow) : null;
}

/**
 * Where /auth/landing sends a person who has just signed in. A door they chose wins: student goes to the student pages,
 * and the other doors keep their role's usual home. With no door (for example, coming back from the email-verification
 * link, which starts a fresh sign-in), a student still goes to the student pages.
 */
export function landingPath(flow: SignInFlow | null, isStudent: boolean, roleHome: string): string {
  if (flow === "student") return "/student";
  if (flow) return roleHome;
  return isStudent ? "/student" : roleHome;
}
