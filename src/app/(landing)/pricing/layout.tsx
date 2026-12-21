import type { Metadata } from "next";
import type { ReactNode } from "react";

// The page (PricingView) is a client component, so its title and description live here.
export const metadata: Metadata = {
  title: "MYHitch Lens Pricing – Free, Creator and Professional plans",
  description: "Start free, or choose Creator (AU$9.99 a month) or Professional (AU$19.99). Save 17% when you pay yearly. Teams and companies: see Lens Business.",
  openGraph: { title: "MYHitch Lens Pricing – Free, Creator and Professional plans", description: "Start free, or choose Creator (AU$9.99 a month) or Professional (AU$19.99). Save 17% when you pay yearly. Teams and companies: see Lens Business.", siteName: "MYHitch Lens", type: "website" },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}