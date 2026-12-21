import type { Metadata } from "next";
import type { ReactNode } from "react";

// The page itself is a client component, so its title and description live here.
export const metadata: Metadata = {
  title: "Contact MYHitch Lens – Support and Partnerships",
  description: "Get in touch with the MYHitch Lens team about publishing, partnerships, Lens Academic or support.",
  openGraph: { title: "Contact MYHitch Lens – Support and Partnerships", description: "Get in touch with the MYHitch Lens team about publishing, partnerships, Lens Academic or support.", siteName: "MYHitch Lens", type: "website" },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}