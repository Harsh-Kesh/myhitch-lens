import type { Metadata } from "next";
import type { ReactNode } from "react";

import { offeredPrices } from "@/lib/lensPrices";
import { formatAud, yearlySaving } from "@/lib/plans";

const title = "MYHitch Lens Pricing – Free, Creator and Professional plans";

// The page (PricingView) is a client component, so its title and description live here. The prices come from Lens's
// database on each visit (NexBoard can change them), as on the page itself.
export async function generateMetadata(): Promise<Metadata> {
  const { creator, professional } = await offeredPrices();
  const price = (cents: number | null) => (cents ? formatAud(cents) : "");
  const save = Math.max(yearlySaving(creator.month, creator.year), yearlySaving(professional.month, professional.year));
  const description = `Start free, or choose Creator (${price(creator.month)} a month) or Professional (${price(professional.month)}).${save ? ` Save ${save}% when you pay yearly.` : ""} Teams and companies: see Lens Business.`;
  return { title, description, openGraph: { title, description, siteName: "MYHitch Lens", type: "website" } };
}

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
