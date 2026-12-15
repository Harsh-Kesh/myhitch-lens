import type { Metadata, Viewport } from "next";
import { Inter, Montserrat, Outfit, Playfair_Display } from "next/font/google";

import { StoreProvider } from "@/components/providers/StoreProvider";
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
    "MYHitch Lens Platform - Trusted Knowledge, Verified Voices. An advanced article sharing, editorial review, and analytics platform powered by AI.",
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

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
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
