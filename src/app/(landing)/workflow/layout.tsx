import type { Metadata } from "next";
import type { ReactNode } from "react";

// The page itself is a client component, so its title and description live here.
export const metadata: Metadata = {
  title: "Editorial Workflow: From Draft to Published · MYHitch Lens",
  description: "See how an article moves through MYHitch Lens: author verification, writing, originality checks, editorial review, publishing and earnings.",
  openGraph: { title: "Editorial Workflow: From Draft to Published · MYHitch Lens", description: "See how an article moves through MYHitch Lens: author verification, writing, originality checks, editorial review, publishing and earnings.", siteName: "MYHitch Lens", type: "website" },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}