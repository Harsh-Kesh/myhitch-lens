import type { Metadata } from "next";
import type { ReactNode } from "react";

// The page itself is a client component, so its title and description live here.
export const metadata: Metadata = {
  title: "Features | MYHitch Lens",
  description: "What MYHitch Lens offers writers, readers and companies: originality checks, editorial review, analytics, magazine publishing and more.",
  openGraph: { title: "Features | MYHitch Lens", description: "What MYHitch Lens offers writers, readers and companies: originality checks, editorial review, analytics, magazine publishing and more.", siteName: "MYHitch Lens", type: "website" },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}