"use server";

import { cookies } from "next/headers";
import { AuthError } from "next-auth";

import { signIn } from "@/auth";
import { safeNextPath } from "@/lib/portalLinks";
import { requestPasswordReset, signInPaused, applyPasswordLink } from "@/lib/teamLogin";
import { TEAM_COOKIE } from "@/lib/teamLoginCookie";
import { LOCK_MINUTES, normaliseEmail } from "@/lib/teamLoginRules";

export type FormState = { error?: string; sent?: boolean } | undefined;

async function rememberTeamLogin() {
  (await cookies()).set(TEAM_COOKIE, "1", { path: "/", maxAge: 365 * 24 * 60 * 60, sameSite: "lax", httpOnly: false });
}

async function startSession(email: string, password: string, next: string | undefined): Promise<FormState> {
  try {
    await rememberTeamLogin();
    await signIn("team-login", { email, password, redirectTo: next ?? "/company" });
  } catch (error) {
    if (error instanceof AuthError) {
      if (await signInPaused(email)) {
        return { error: `Too many wrong passwords. Try again in ${LOCK_MINUTES} minutes, or reset your password.` };
      }
      return { error: "That email and password don't match a team login." };
    }
    throw error; // NEXT_REDIRECT: signed in
  }
  return undefined;
}

/** /team-login: email and password. */
export async function teamSignIn(_prev: FormState, form: FormData): Promise<FormState> {
  const email = normaliseEmail(form.get("email"));
  const password = String(form.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email and password." };
  return startSession(email, password, safeNextPath(String(form.get("next") ?? "")));
}

/** /team-login/forgot: always the same answer, whether or not the email has a team login. */
export async function forgotPassword(_prev: FormState, form: FormData): Promise<FormState> {
  const email = normaliseEmail(form.get("email"));
  if (!email) return { error: "Enter your email." };
  try {
    await requestPasswordReset(email);
  } catch (e) {
    console.error("[team-login] reset request failed", { error: e instanceof Error ? e.name : "unknown" });
  }
  return { sent: true };
}

/** /team-login/set-password: the first password (from an invitation) or a new one (reset); then signs in. */
export async function setTeamPassword(_prev: FormState, form: FormData): Promise<FormState> {
  const password = String(form.get("password") ?? "");
  if (password !== String(form.get("confirm") ?? "")) return { error: "The two passwords don't match." };
  const result = await applyPasswordLink(form.get("token"), password);
  if ("error" in result) return { error: result.error };
  return startSession(result.email, password, "/company");
}
