import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { Inter, Montserrat, Outfit, Playfair_Display } from "next/font/google";

import { StoreProvider } from "@/components/providers/StoreProvider";
import { cspMode } from "@/lib/csp";
import { noIndex, siteUrl } from "@/lib/siteUrl";
import { templateFontVariables } from "@/lib/templateFonts";

import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700", "800"],
  variable: "--font-inter",
  display: "swap",
  // only article templates use Inter: fetch it there, not on every page
  preload: false,
});

const outfit = Outfit({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-outfit",
  display: "swap",
  // only article templates use Outfit: fetch it there, not on every page
  preload: false,
});

/** The site's own faces (the brand portal design): Montserrat for interface and body, Playfair Display for headlines. */
const siteSans = Montserrat({
  subsets: ["latin"],
  variable: "--font-site-sans",
  display: "swap",
});

const siteDisplay = Playfair_Display({
  subsets: ["latin"],
  variable: "--font-site-display",
  display: "swap",
});

export const metadata: Metadata = {
  // Resolves relative Open Graph and canonical URLs against this deployment's address.
  metadataBase: new URL(siteUrl()),
  title: "MYHitch Lens - Trusted Knowledge. Verified Voices.",
  ...(noIndex() ? { robots: { index: false, follow: false } } : {}),
  description:
    "Trusted Knowledge. Verified Voices. Publishing, editorial review and analytics for verified authors – with AI that assists and editors who approve.",
};

/**
 * `maximumScale` and `userScalable` are deliberately left at their defaults so
 * pinch-to-zoom keeps working; only the initial scale is pinned.
 */
export const viewport: Viewport = {
  themeColor: "#020c3f",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // The Content Security Policy's nonce is new on every request (src/proxy.ts, lib/csp.ts), so pages are rendered per
  // request while it is on: a page built ahead of time would carry no nonce and its scripts would be blocked.
  if (cspMode() !== "off") await connection();
  return (
    // suppressHydrationWarning: some browser extensions (e.g. Bitdefender)
    // inject attributes onto <html>/<body> before React hydrates. This keeps
    // those extension-only diffs from surfacing as dev warnings.
    <html
      lang="en"
      className={`${siteSans.variable} ${siteDisplay.variable} ${inter.variable} ${outfit.variable} ${templateFontVariables}`}
      suppressHydrationWarning
    >
      <body suppressHydrationWarning>
        <StoreProvider>{children}</StoreProvider>
      </body>
    </html>
  );
}
