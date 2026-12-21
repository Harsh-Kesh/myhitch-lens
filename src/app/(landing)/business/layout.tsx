import type { Metadata } from "next";
import type { ReactNode } from "react";

// The page (BusinessView) is a client component, so its title and description live here.
const description =
  "Lens Business gives companies and organisations their own publishing dashboard on MYHitch Lens: team accounts and roles, a review queue, team analytics and a branded company profile.";

export const metadata: Metadata = {
  title: "Lens Business | MYHitch Lens",
  description,
  openGraph: { title: "Lens Business | MYHitch Lens", description, siteName: "MYHitch Lens", type: "website" },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
