import type { NextConfig } from "next";

/**
 * Security headers on every response. Lens pages are never shown inside another site's frame (Lens itself embeds
 * videos, which is unaffected), so framing is limited to Lens. The CSP here is the part that can't break the app and
 * covers every response; pages also get the full policy with a per-request nonce from src/proxy.ts (lib/csp.ts, LENS_CSP).
 */
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), browsing-topics=()" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self' https:" },
  // Set LENS_NOINDEX=true on dev and pre-production so search engines don't index them.
  ...(process.env.LENS_NOINDEX === "true" ? [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] : []),
];

const nextConfig: NextConfig = {
  // Hide the floating dev overlay badge that overlaps the sidebar footer.
  devIndicators: false,
  // Don't advertise the framework.
  poweredByHeader: false,
  // Reads Word files with Node APIs; keep it out of the bundle.
  serverExternalPackages: ["mammoth"],
  // The Business magazine all companies shared is gone; its old addresses lead to companies' own magazines.
  async redirects() {
    return [
      { source: "/company/magazine-page", destination: "/company/magazine", permanent: false },
      { source: "/magazine/business", destination: "/magazine/business/companies", permanent: false },
      { source: "/issues/business/:path*", destination: "/issues/companies", permanent: false },
    ];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
