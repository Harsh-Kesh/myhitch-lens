import type { ReactNode } from "react";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { academicAccessFor } from "@/lib/academic";
import { hasResearchPapers, studioOpenFor } from "@/lib/research/studioAccess";

/** The Research Studio is for Lens Academic (lib/research/studioAccess.ts); anyone else goes back to their dashboard. */
export default async function ResearchLayout({ children }: { children: ReactNode }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/login");
  const role = session.user.role as string;
  const [academic, hasPapers] = await Promise.all([
    academicAccessFor(session.user.id).catch(() => ({ enabled: false })),
    hasResearchPapers(session.user.id),
  ]);
  if (!studioOpenFor({ role, academicEnabled: academic.enabled, hasPapers })) {
    redirect(role === "reader" ? "/reader-dashboard" : role === "corporate" ? "/company" : "/author-dashboard");
  }
  return children;
}
