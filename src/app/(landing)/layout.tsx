import type { ReactNode } from "react";

import { LandingFooter } from "@/components/layout/LandingFooter";
import { LandingHeader } from "@/components/layout/LandingHeader";
import { ScrollFx } from "@/components/layout/ScrollFx";

/** Shared chrome for every public marketing page: header, footer and the scroll effects. */
export default function LandingLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* Without JavaScript, nothing waits for a scroll reveal. */}
      <LandingHeader />
      {children}
      <LandingFooter />
      <ScrollFx />
    </>
  );
}
