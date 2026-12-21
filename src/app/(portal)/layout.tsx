import type { ReactNode } from "react";
import { redirect } from "next/navigation";

import { PortalShell } from "@/components/layout/AppSidebar";
import { SessionSync } from "@/components/providers/SessionSync";
import { auth } from "@/auth";
import { notCompanyArticle } from "@/lib/companyArticles";
import { prisma } from "@/lib/prisma";
import { businessNavFor } from "@/lib/businessMagazine";
import { getEntitlements } from "@/lib/entitlements";
import { academicAccessFor } from "@/lib/academic";
import { getMyNotifications } from "@/lib/notifications";
import { hasResearchPapers, studioOpenFor } from "@/lib/research/studioAccess";
import type { UserRole } from "@/lib/types";

/**
 * `.app-portal` - the fixed, full-viewport dashboard shell. Every signed-in
 * view renders inside this sidebar + workspace split. Access requires a real
 * session (middleware enforces it too; this is defense-in-depth).
 */
export default async function PortalLayout({ children }: { children: ReactNode }) {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");

  const role = session.user.role as UserRole;
  const name = session.user.name ?? "";
  const isStaff = role === "editor" || role === "admin";
  // everything the shell needs goes out at once: one database round-trip of waiting, not several in a row
  const [entitlements, pendingReviewCount, { items: notifications, unreadCount }, profile, academic, hasPapers, businessNav] = await Promise.all([
    isStaff || role === "corporate" ? Promise.resolve(null) : getEntitlements(session.user.id),
    ["editor", "admin"].includes(role)
      ? prisma.article.count({ where: { status: "in_review", ...notCompanyArticle } })
      : Promise.resolve(0),
    getMyNotifications(session.user.id),
    prisma.profile.findUnique({ where: { userId: session.user.id }, select: { avatarUrl: true } }),
    // a failed check only hides the link; it never takes the portal down
    academicAccessFor(session.user.id).catch(() => ({ enabled: false, institution: null, role: null, console: false, pendingInvites: 0 })),
    hasResearchPapers(session.user.id).catch(() => false),
    // Lens Business: the magazine page studio (company members and anyone on the Business plan) and the company
    // dashboard (company members: an author or reader can own a company too)
    isStaff
      ? Promise.resolve({ studio: false, company: false })
      : role === "corporate"
        ? Promise.resolve({ studio: true, company: true })
        : businessNavFor(session.user.id).catch(() => ({ studio: false, company: false })),
  ]);
  const showExchange = isStaff || role === "corporate" || !!entitlements?.sponsoredArticles;

  return (
    <>
      <SessionSync role={role} name={name} />
      <PortalShell
        role={role}
        showExchange={showExchange}
        showMagazineStudio={businessNav.studio}
        showCompany={businessNav.company}
        showAcademic={academic.enabled}
        showStudio={studioOpenFor({ role, academicEnabled: academic.enabled, hasPapers })}
        showInstitution={academic.console || academic.pendingInvites > 0}
        institution={academic.institution ? { name: academic.institution.name, role: academic.role } : null}
        name={name}
        avatarUrl={profile?.avatarUrl ?? null}
        pendingReviewCount={pendingReviewCount}
        notifications={notifications}
        unreadCount={unreadCount}
      >
        {children}
      </PortalShell>
    </>
  );
}
