/**
 * Lens's full Content Security Policy, with a fresh nonce per page request (node_modules/next/dist/docs/app/guides/
 * content-security-policy.md). src/proxy.ts puts it on the request, where Next.js reads the nonce and adds it to its own
 * scripts, and on the response.
 *
 * LENS_CSP chooses what the browser does with it:
 *  - "report" (the default): Content-Security-Policy-Report-Only. Nothing is blocked; the browser console lists what
 *    the policy would have blocked. Run the site like this first and check the console on the main pages.
 *  - "enforce": Content-Security-Policy. Scripts without the nonce don't run.
 *  - "off": no nonce and no policy here (the basic policy in next.config.ts still applies).
 *
 * Scripts are locked to the nonce ('strict-dynamic' lets those scripts load the app's own chunks). Styles keep
 * 'unsafe-inline' because React style attributes and the animation library set inline styles. Images, media, frames
 * and connections may come from any https address: article images and avatars are stored on Supabase, hero photos
 * come from images.unsplash.com, and articles embed YouTube and Vimeo players.
 */

export type CspMode = "enforce" | "report" | "off";

export function cspMode(): CspMode {
  const v = (process.env.LENS_CSP ?? "").trim().toLowerCase();
  return v === "enforce" || v === "off" ? v : "report";
}

export function cspHeaderName(mode: CspMode): string {
  return mode === "enforce" ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only";
}

/** A fresh nonce: 128 random bits, base64. */
export function makeNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

export function buildCsp(nonce: string, dev = process.env.NODE_ENV === "development"): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    "font-src 'self' data:",
    `connect-src 'self' https:${dev ? " ws: http://localhost:*" : " wss:"}`,
    "frame-src 'self' https:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https:",
    "frame-ancestors 'self'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}
