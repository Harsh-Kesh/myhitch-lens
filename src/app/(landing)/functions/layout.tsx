import type { Metadata } from "next";
import type { ReactNode } from "react";

// The page itself is a client component, so its title and description live here.
export const metadata: Metadata = {
  title: "How it works | MYHitch Lens",
  description: "The parts of MYHitch Lens and how they fit together, from writing and review to publishing, analytics and earnings.",
  openGraph: { title: "How it works | MYHitch Lens", description: "The parts of MYHitch Lens and how they fit together, from writing and review to publishing, analytics and earnings.", siteName: "MYHitch Lens", type: "website" },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}