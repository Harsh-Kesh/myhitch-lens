// Browser-side state for the MYHitch portal SSO round trip (login launcher -> portal -> /auth/callback).
//
// WHY THIS EXISTS. The launcher used to keep the CSRF `state` in sessionStorage, which is PER TAB. Any
// round trip that ended in a different tab or window (an email-verification link, a second tab, a tab
// the browser restored, Safari dropping storage) failed with "This sign-in didn't start here" - even
// though the person was signed in at the portal and one more redirect would have fixed it.
//
// What the established OIDC clients (Auth0 SDKs, NextAuth) do, and what this does:
//  1. Keep `state` in a first-party COOKIE (per browser, not per tab), one per attempt, so several
//     logins can be in flight at once. sessionStorage is kept as a second copy; either one matches.
//  2. Single use: reading it deletes it. A ticket whose state we did not start is still never redeemed
//     (login-CSRF defence is unchanged).
//  3. When the callback cannot complete (no state, spent/expired ticket), restart the login ONCE
//     instead of dead-ending. The portal session is usually still alive, so it bounces straight back
//     with a fresh ticket. A guard cookie caps this at one automatic restart per 90 seconds, so it can
//     never loop.
//
// Client-only: uses document / sessionStorage. Do not import from server code.

export type SsoExtras = Record<string, string>;

const STATE_RE = /^[A-Za-z0-9_-]{16,128}$/;
const STATE_TTL_SECONDS = 600;
const COOKIE_PREFIX = "psso_";
const STORE_PREFIX = "psso:";
const RETRY_COOKIE = "psso_retry";
const RETRY_WINDOW_SECONDS = 90;

// First 12 chars of a 256-bit random state: enough to key the slot, harmless to put in a cookie name.
const slot = (state: string): string => state.slice(0, 12);

function writeCookie(name: string, value: string, maxAge: number): void {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${name}=${value}; Max-Age=${maxAge}; Path=/; SameSite=Lax${secure}`;
}

function readCookie(name: string): string | null {
  const prefix = `${name}=`;
  for (const part of document.cookie.split("; ")) {
    if (part.startsWith(prefix)) return part.slice(prefix.length);
  }
  return null;
}

function deleteCookie(name: string): void {
  document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax`;
}

/** 43-char base64url CSPRNG value; matches the portal's ^[A-Za-z0-9_-]{16,128}$ state check. */
export function newState(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * PKCE S256 challenge for a verifier: base64url(SHA-256(verifier)). Null when WebCrypto's `subtle`
 * is unavailable (a non-secure origin) - the attempt then simply goes unbound, as before.
 */
export async function challengeFor(verifier: string): Promise<string | null> {
  try {
    if (!globalThis.crypto?.subtle) return null;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    return btoa(String.fromCharCode(...new Uint8Array(digest)))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  } catch {
    return null;
  }
}

/**
 * Start an attempt: mint a state and a PKCE verifier, and remember both (plus any small `extras` to
 * carry across the trip). Only the verifier's SHA-256 `challenge` ever leaves this browser (it is sent
 * to the portal); the verifier itself is presented later, when the ticket is redeemed.
 * Returns null if the browser would not store it (the caller should say so).
 */
export async function beginPortalState(
  extras: SsoExtras = {},
): Promise<{ state: string; challenge: string | null } | null> {
  const state = newState();
  const verifier = newState(); // same shape: 43 chars of base64url from 256 random bits
  const challenge = await challengeFor(verifier);
  const value = encodeURIComponent(
    JSON.stringify({ s: state, x: extras, v: challenge ? verifier : null }),
  );
  let stored = false;
  try {
    writeCookie(COOKIE_PREFIX + slot(state), value, STATE_TTL_SECONDS);
    stored = readCookie(COOKIE_PREFIX + slot(state)) === value;
  } catch {
    /* cookie blocked: sessionStorage below may still work */
  }
  try {
    sessionStorage.setItem(STORE_PREFIX + slot(state), value);
    stored = true;
  } catch {
    /* storage blocked */
  }
  return stored ? { state, challenge } : null;
}

/**
 * Consume the stored attempt for the `state` the portal echoed back. Single use.
 * { ok: true, extras, verifier } only if THIS browser started that exact attempt.
 * `verifier` is "" when the attempt went unbound (no WebCrypto).
 */
export function takePortalState(state: string | null): {
  ok: boolean;
  extras: SsoExtras;
  verifier: string;
} {
  const none = { ok: false, extras: {} as SsoExtras, verifier: "" };
  if (typeof state !== "string" || !STATE_RE.test(state)) return none;

  const cookieName = COOKIE_PREFIX + slot(state);
  const storeName = STORE_PREFIX + slot(state);
  const candidates: string[] = [];
  try {
    const c = readCookie(cookieName);
    if (c) candidates.push(c);
  } catch {
    /* ignore */
  }
  try {
    const s = sessionStorage.getItem(storeName);
    if (s) candidates.push(s);
  } catch {
    /* ignore */
  }
  try {
    deleteCookie(cookieName);
  } catch {
    /* ignore */
  }
  try {
    sessionStorage.removeItem(storeName);
  } catch {
    /* ignore */
  }

  for (const raw of candidates) {
    try {
      const parsed = JSON.parse(decodeURIComponent(raw)) as { s?: unknown; x?: unknown; v?: unknown };
      if (parsed && parsed.s === state) {
        return {
          ok: true,
          extras: parsed.x && typeof parsed.x === "object" ? (parsed.x as SsoExtras) : {},
          verifier: typeof parsed.v === "string" ? parsed.v : "",
        };
      }
    } catch {
      /* malformed copy: try the next one */
    }
  }
  return none;
}

/**
 * Restart the login once. Returns true if it navigated (the caller should stop), false if a restart
 * already happened in the last 90s - then show the error instead of looping.
 * `query` is forwarded to the login launcher (it re-reads what it needs from there).
 */
export function restartOnce(loginPath: string, query: Record<string, string> = {}): boolean {
  try {
    if (readCookie(RETRY_COOKIE)) return false;
    writeCookie(RETRY_COOKIE, "1", RETRY_WINDOW_SECONDS);
  } catch {
    return false;
  }
  const url = new URL(loginPath, window.location.origin);
  for (const [key, value] of Object.entries(query)) {
    if (value) url.searchParams.set(key, value);
  }
  window.location.replace(url.toString());
  return true;
}

// The sign-in door the person chose (/auth/choose, /auth/student: student, author, ...). A new account's email check
// ends in a FRESH sign-in (often in another tab), whose state carries no door, so the door is also kept on its own for
// an hour and read once by the callback. It only picks the landing page; it grants nothing.
const DOOR_COOKIE = "psso_door";
const DOOR_TTL_SECONDS = 3600;
const DOOR_RE = /^[a-z]{1,16}$/;

/** Remember the door chosen for this sign-in (replaces any earlier one). */
export function rememberDoor(flow: string): void {
  if (!DOOR_RE.test(flow)) return;
  try {
    writeCookie(DOOR_COOKIE, flow, DOOR_TTL_SECONDS);
  } catch {
    /* cookie blocked: the state's own copy still works for a same-tab sign-in */
  }
}

/** The remembered door, read once (it is cleared). */
export function takeDoor(): string | null {
  try {
    const value = readCookie(DOOR_COOKIE);
    deleteCookie(DOOR_COOKIE);
    return value && DOOR_RE.test(value) ? value : null;
  } catch {
    return null;
  }
}

/** Call after a successful sign-in so a later failure may restart again. */
export function clearRestartGuard(): void {
  try {
    deleteCookie(RETRY_COOKIE);
  } catch {
    /* ignore */
  }
}
