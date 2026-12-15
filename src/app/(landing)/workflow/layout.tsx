import type { Metadata } from "next";
import type { ReactNode } from "react";

// The page itself is a client component, so its title and description live here.
export const metadata: Metadata = {
  title: "Publishing workflow | MYHitch Lens",
  description: "How an article moves through MYHitch Lens: draft, originality and legal checks, editorial review, publication and promotion.",
  openGraph: { title: "Publishing workflow | MYHitch Lens", description: "How an article moves through MYHitch Lens: draft, originality and legal checks, editorial review, publication and promotion.", siteName: "MYHitch Lens", type: "website" },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}