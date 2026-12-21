/**
 * Remembered on a browser that signed in with a team login (lib/teamLogin.ts), so an expired session sends the person
 * back to /team-login instead of MYHitch sign-in (app/auth/login/page.tsx). Only a hint: it grants nothing.
 */
export const TEAM_COOKIE = "lens_team_login";
