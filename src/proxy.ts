import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";

import { proxyAuth } from "@/auth";
import { buildCsp, cspHeaderName, cspMode, makeNonce } from "@/lib/csp";

// Next.js 16 "proxy" convention (formerly middleware). Proxy runs on the Node.js runtime, so it uses the full
// Auth.js instance: the `authorized` callback (auth.config.ts) gates portal routes by the account's CURRENT role
// (re-read from the database, cached briefly) and a suspended account is signed out.
//
// It also sets the page's Content Security Policy with a fresh nonce (lib/csp.ts). Auth.js runs first, unchanged (its
// wrapper form would skip the sign-in redirect); when it lets the request through, the request continues with the
// policy on its headers, which is where Next.js reads the nonce for its own scripts.
// Auth.js runs as middleware when called with (request, event) (next-auth lib/index.js, the "middleware.ts inline"
// branch, the same call `export default proxyAuth` made); its types only declare the other forms.
const runAuth = proxyAuth as unknown as (request: NextRequest, event: NextFetchEvent) => Promise<Response>;

export default async function proxy(request: NextRequest, event: NextFetchEvent): Promise<Response> {
  const authed = await runAuth(request, event);
  const mode = cspMode();
  if (mode === "off") return authed;

  const nonce = makeNonce();
  const policy = buildCsp(nonce);
  const header = cspHeaderName(mode);

  // A redirect (sign-in, wrong role, suspended) or another answer of Auth.js's own goes back as it is, with the policy.
  if (authed.headers.get("x-middleware-next") !== "1") {
    const res = new Response(authed.body, authed);
    res.headers.set(header, policy);
    return res;
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(header, policy);
  requestHeaders.set("x-nonce", nonce);
  const next = NextResponse.next({ request: { headers: requestHeaders } });
  // Keep what Auth.js added (a refreshed session cookie).
  for (const cookie of authed.headers.getSetCookie()) next.headers.append("set-cookie", cookie);
  next.headers.set(header, policy);
  return next;
}

export const config = {
  // Run on everything except Next internals and static assets.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|images|.*\\.png$).*)"],
};
