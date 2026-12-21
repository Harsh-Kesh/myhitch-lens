import type { Metadata } from "next";
import type { ReactNode } from "react";

// The page itself is a client component, so its title and description live here.
export const metadata: Metadata = {
  title: "How MYHitch Lens Works – Review, Publishing and Earnings",
  description: "How MYHitch Lens works: profiles and plans, writing tools, originality checks, editorial review, analytics and earnings for verified authors.",
  openGraph: { title: "How MYHitch Lens Works – Review, Publishing and Earnings", description: "How MYHitch Lens works: profiles and plans, writing tools, originality checks, editorial review, analytics and earnings for verified authors.", siteName: "MYHitch Lens", type: "website" },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}