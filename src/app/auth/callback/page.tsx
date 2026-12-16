"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { completePortalSignIn } from "@/app/auth/actions";
import { restartOnce, takeDoor, takePortalState } from "@/lib/portalSsoState";
import { signInFlow } from "@/lib/signInFlow";

/**
 * SSO return leg. Order matters:
 *  1. run once;
 *  2. read ticket/state, and single-read (remove) the stored state + hints
 *     (kept per browser, not per tab - see lib/portalSsoState.ts);
 *  3. strip the ticket from the address bar and history immediately;
 *  4. refuse unless the returned state equals one THIS browser started (blocks
 *     login CSRF), and in that case never call the server. Rather than strand
 *     the person, restart the sign-in once - the portal session is normally
 *     still alive and returns a fresh ticket at once;
 *  5. only then redeem the ticket (a failure here also restarts once).
 */
export default function AuthCallbackPage() {
  const ran = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;

    const params = new URLSearchParams(window.location.search);
    const ticket = params.get("ticket");
    const state = params.get("state");

    const taken = takePortalState(state);
    const intent = taken.extras.intent ?? "";
    const next = taken.extras.next ?? "";
    // The door this attempt started from, else the one chosen before the email check's fresh sign-in (read once).
    const door = takeDoor();
    const flow = signInFlow(taken.extras.flow) ?? signInFlow(door) ?? "";
    // Carried into a restart so the person still lands where they were heading.
    const relaunch = { role: intent, next, flow };
    // No page to go back to: /auth/landing picks one, knowing which sign-in door was chosen.
    const destination = next || (flow ? `/auth/landing?flow=${flow}` : "");

    window.history.replaceState(null, "", "/auth/callback");

    if (!ticket || !state || !taken.ok) {
      if (restartOnce("/auth/login", relaunch)) return;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-off failure path (runs once per visit)
      setError("This sign-in didn't start here. Please start again from the sign-in button.");
      return;
    }

    // The PKCE verifier proves THIS browser started the sign-in (the portal bound the ticket to its hash).
    completePortalSignIn(ticket, intent, destination, taken.verifier).then((result) => {
      // Success redirects server-side; only failures come back. A spent/expired ticket (e.g. a slow
      // first compile in dev) is recoverable with one fresh round trip.
      if (result?.error) {
        if (restartOnce("/auth/login", relaunch)) return;
        setError(result.error);
      }
    });
  }, []);

  return (
    <div className="flex min-h-[100svh] items-center justify-center bg-bg-secondary p-6 max-[480px]:p-4">
      <div className="flex w-full max-w-[440px] flex-col items-center gap-4 rounded-2xl border border-line bg-bg-primary p-8 text-center shadow-card">
        <Link href="/">
          <Image src="/images/logo.png" alt="MYHitch Lens" width={260} height={147} priority className="h-14 w-auto object-contain" />
        </Link>
        {error ? (
          <>
            <p className="rounded-md border border-danger/40 bg-danger/8 px-3 py-2 text-xs font-medium text-danger">{error}</p>
            <Link href="/auth/login" className="text-[13px] font-semibold text-primary hover:underline">Try signing in again</Link>
          </>
        ) : (
          <p className="text-[13px] text-text-muted">Signing you in…</p>
        )}
      </div>
    </div>
  );
}
