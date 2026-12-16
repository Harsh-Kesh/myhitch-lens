import type { Metadata } from "next";
import type { ReactNode } from "react";

// The page (PricingView) is a client component, so its title and description live here.
export const metadata: Metadata = {
  title: "Pricing | MYHitch Lens",
  description: "MYHitch Lens plans for writers, professionals and companies, with what each plan includes.",
  openGraph: { title: "Pricing | MYHitch Lens", description: "MYHitch Lens plans for writers, professionals and companies, with what each plan includes.", siteName: "MYHitch Lens", type: "website" },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}