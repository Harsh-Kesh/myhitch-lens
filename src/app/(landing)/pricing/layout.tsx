import type { Metadata } from "next";
import type { ReactNode } from "react";

// The page (PricingView) is a client component, so its title and description live here.
export const metadata: Metadata = {
  title: "MYHitch Lens Pricing – Plans from Free to Business",
  description: "Start free, or choose Creator (AU$9.99 a month), Professional (AU$19.99) or Business (AU$49.99). Save 17% when you pay yearly.",
  openGraph: { title: "MYHitch Lens Pricing – Plans from Free to Business", description: "Start free, or choose Creator (AU$9.99 a month), Professional (AU$19.99) or Business (AU$49.99). Save 17% when you pay yearly.", siteName: "MYHitch Lens", type: "website" },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}