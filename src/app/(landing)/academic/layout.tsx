import type { Metadata } from "next";
import type { ReactNode } from "react";

// The page itself is a client component, so its title and description live here.
export const metadata: Metadata = {
  title: "Lens Academic – Research Publishing for Universities",
  description: "Lens Academic gives universities a home for student and staff research: supervised publishing, a private academic feed and a public profile.",
  openGraph: { title: "Lens Academic – Research Publishing for Universities", description: "Lens Academic gives universities a home for student and staff research: supervised publishing, a private academic feed and a public profile.", siteName: "MYHitch Lens", type: "website" },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}