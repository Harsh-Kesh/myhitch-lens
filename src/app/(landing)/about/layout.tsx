import type { Metadata } from "next";
import type { ReactNode } from "react";

// The page itself is a client component, so its title and description live here.
export const metadata: Metadata = {
  title: "About MYHitch Lens – Verified Authors, Human Editors",
  description: "Why MYHitch Lens exists: a publishing platform where every article is checked for originality and every author is verified.",
  openGraph: { title: "About MYHitch Lens – Verified Authors, Human Editors", description: "Why MYHitch Lens exists: a publishing platform where every article is checked for originality and every author is verified.", siteName: "MYHitch Lens", type: "website" },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}