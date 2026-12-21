"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { isSsoConnection } from "@/lib/institutionRules";
import { beginPortalState, rememberDoor } from "@/lib/portalSsoState";
import { signInFlow } from "@/lib/signInFlow";
import { TEAM_COOKIE } from "@/lib/teamLoginCookie";

/** Roles the browser may hint at. A UI convenience only; the server re-validates on first sign-in. */
const HINTABLE_ROLES = new Set(["author", "corporate"]);

/**
 * SSO launcher. Replaces the old username/password form: generates a CSRF
 * `state`, remembers it for this browser (cookie, not per-tab - see
 * lib/portalSsoState.ts) together with the role/next hints, and sends the
 * browser to the MYHitch Business portal. Forwards no other query parameter to
 * the portal, except a well-formed `connection` (a university's single sign-on,
 * from /institutions/<slug>/sign-in): a hint the portal checks against the
 * connections it has enabled, and the `flow` of the sign-in door the person chose (/auth/choose, /auth/student).
 */
export default function AuthLoginPage() {
  const started = useRef(false); // React Strict Mode runs effects twice in dev
  const [storageError, setStorageError] = useState<string | null>(null);
  const portal = process.env.NEXT_PUBLIC_PORTAL_URL; // inlined at build time
  const error = !portal ? "Sign-in isn't configured yet. Please try again later." : storageError;

  useEffect(() => {
    if (started.current || !portal) return;
    started.current = true;

    const params = new URLSearchParams(window.location.search);
    try {
      const role = params.get("role") ?? "";

      // Remember the page the user was heading to (Auth.js passes it as callbackUrl,
      // an absolute URL on THIS site) so we can land there after sign-in. Only a
      // same-origin path is kept; the server validates it again.
      let next = params.get("next") ?? "";
      const callbackUrl = params.get("callbackUrl");
      if (!next && callbackUrl) {
        try {
          const parsed = new URL(callbackUrl, window.location.origin);
          if (parsed.origin === window.location.origin) next = parsed.pathname + parsed.search;
        } catch {
          /* ignore a malformed callbackUrl */
        }
      }

      // This browser signs in with a company team login (lib/teamLogin.ts): back to that page, not MYHitch. The
      // team login page links here with ?sso=1 for anyone who wants MYHitch instead.
      if (!params.has("sso") && document.cookie.split("; ").includes(`${TEAM_COOKIE}=1`)) {
        const safe = next.startsWith("/") && !next.startsWith("//") && next !== "/auth/login" ? next : "";
        window.location.replace(safe ? `/team-login?next=${encodeURIComponent(safe)}` : "/team-login");
        return;
      }

      const extras: Record<string, string> = {};
      if (HINTABLE_ROLES.has(role)) extras.intent = role;
      if (next.startsWith("/") && !next.startsWith("//") && next !== "/auth/login") extras.next = next;
      // The door they chose, kept for /auth/landing (see lib/signInFlow.ts landingPath).
      const flow = signInFlow(params.get("flow"));
      if (flow) {
        extras.flow = flow;
        // Also kept on its own: a new account's email check ends in a fresh sign-in that carries no door.
        rememberDoor(flow);
      }

      // Also mints the PKCE verifier (kept here) and its challenge (sent to the portal).
      void beginPortalState(extras)
        .then((begun) => {
          if (!begun) throw new Error("storage blocked");
          const target = new URL("/api/sso/lens", portal);
          target.searchParams.set("state", begun.state);
          if (begun.challenge) target.searchParams.set("code_challenge", begun.challenge);
          if (params.get("mode") === "signup") target.searchParams.set("mode", "signup");
          // Which sign-up the portal shows (see lib/signInFlow.ts): student, member and author get the light
          // sign-up, business the full one. None: the portal's default.
          if (flow) target.searchParams.set("flow", flow);
          const connection = params.get("connection");
          if (isSsoConnection(connection)) target.searchParams.set("connection", connection);
          window.location.replace(target.toString());
        })
        .catch(() => {
          // Only when the browser blocks cookies AND sessionStorage: nothing else can surface this.
          setStorageError("Your browser blocked secure sign-in storage. Enable site data and try again.");
        });
    } catch {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-off failure path (runs once per visit)
      setStorageError("Your browser blocked secure sign-in storage. Enable site data and try again.");
    }
  }, [portal]);

  return (
    <div className="flex min-h-[100svh] items-center justify-center bg-bg-secondary p-6 max-[480px]:p-4">
      <div className="flex w-full max-w-[440px] flex-col items-center gap-4 rounded-2xl border border-line bg-bg-primary p-8 text-center shadow-card">
        <Link href="/">
          <Image src="/images/logo.png" alt="MYHitch Lens" width={260} height={147} priority className="h-14 w-auto object-contain" />
        </Link>
        {error ? (
          <>
            <p className="rounded-md border border-danger/40 bg-danger/8 px-3 py-2 text-xs font-medium text-danger">{error}</p>
            <Link href="/" className="text-[13px] text-primary hover:underline">Back to home</Link>
          </>
        ) : (
          <p className="text-[13px] text-text-muted">Taking you to MYHitch sign-in…</p>
        )}
      </div>
    </div>
  );
}
