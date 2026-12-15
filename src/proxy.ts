import { proxyAuth } from "@/auth";

// Next.js 16 "proxy" convention (formerly middleware). Proxy runs on the Node.js runtime, so it uses the full
// Auth.js instance: the `authorized` callback (auth.config.ts) gates portal routes by the account's CURRENT role
// (re-read from the database, cached briefly) and a suspended account is signed out.
export default proxyAuth;

export const config = {
  // Run on everything except Next internals and static assets.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|images|.*\\.png$).*)"],
};
