import type { Metadata } from "next";
import type { ReactNode } from "react";

// The page itself is a client component, so its title and description live here.
export const metadata: Metadata = {
  title: "Publishing Platform Features · MYHitch Lens",
  description: "Verified author profiles, Word and PDF import, AI writing help, plagiarism and AI-text checks, editorial review, analytics and ways to earn.",
  openGraph: { title: "Publishing Platform Features · MYHitch Lens", description: "Verified author profiles, Word and PDF import, AI writing help, plagiarism and AI-text checks, editorial review, analytics and ways to earn.", siteName: "MYHitch Lens", type: "website" },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}