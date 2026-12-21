/**
 * The pure rules of a company team member's own Lens login (lib/teamLogin.ts): passwords, one-time links and how
 * often someone may try. Kept apart so they can be tested without a database.
 */

import { createHash, randomBytes } from "node:crypto";

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200;
/** How long the link in a company invitation lets the person set their first password. */
export const SETUP_LINK_DAYS = 7;
/** How long a "forgot password" link works. */
export const RESET_LINK_MINUTES = 60;
/** Wrong passwords for one email within LOCK_MINUTES before sign-in is paused for it. */
export const MAX_FAILED_SIGNINS = 5;
export const LOCK_MINUTES = 15;
/** Reset links one account may be sent in an hour (so the form can't be used to flood someone's inbox). */
export const MAX_RESETS_PER_HOUR = 3;

/** Why this password can't be used, or null when it's fine. */
export function passwordProblem(password: string, email: string): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (password.length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  if (!/\S/.test(password)) return "The password can't be only spaces.";
  const plain = password.trim().toLowerCase();
  const mail = email.trim().toLowerCase();
  if (plain === mail || plain === mail.split("@")[0]) return "Don't use your email address as your password.";
  if (/^(.)\1+$/.test(password)) return "Choose a password that isn't one repeated character.";
  return null;
}

/** A new one-time token for a link: 256 random bits, URL-safe. */
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

/** What is stored for a token: never the token itself, so a copy of the database can't be used to sign in. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** A token as it arrives in a link, or null when it can't be one of ours (so the database isn't asked). */
export function cleanToken(raw: unknown): string | null {
  return typeof raw === "string" && /^[A-Za-z0-9_-]{43}$/.test(raw) ? raw : null;
}

export function normaliseEmail(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().toLowerCase().slice(0, 320) : "";
}

export const setPasswordPath = (token: string) => `/team-login/set-password?token=${encodeURIComponent(token)}`;
