import type { ReactNode } from "react";
import { redirect } from "next/navigation";

import { AppSidebar } from "@/components/layout/AppSidebar";
import { SessionSync } from "@/components/providers/SessionSync";
import { auth } from "@/auth";
import { notCompanyArticle } from "@/lib/companyArticles";
import { prisma } from "@/lib/prisma";
import { getEntitlements } from "@/lib/entitlements";
import { academicAccessFor } from "@/lib/academic";
import { getMyNotifications } from "@/lib/notifications";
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
  const showExchange = isStaff || role === "corporate" || (await getEntitlements(session.user.id)).sponsoredArticles;
  const [pendingReviewCount, { items: notifications, unreadCount }, profile, academic] = await Promise.all([
    ["editor", "admin"].includes(role)
      ? prisma.article.count({ where: { status: "in_review", ...notCompanyArticle } })
      : Promise.resolve(0),
    getMyNotifications(session.user.id),
    prisma.profile.findUnique({ where: { userId: session.user.id }, select: { avatarUrl: true } }),
    // a failed check only hides the link; it never takes the portal down
    academicAccessFor(session.user.id).catch(() => ({ enabled: false, institution: null, role: null, console: false, pendingInvites: 0 })),
  ]);

  return (
    <div className="fixed inset-0 z-1000 flex h-screen overflow-hidden bg-bg-primary max-[768px]:relative max-[768px]:h-auto max-[768px]:flex-col max-[768px]:overflow-visible">
      <SessionSync role={role} name={name} />
      <AppSidebar
        role={role}
        showExchange={showExchange}
        showAcademic={academic.enabled}
        showInstitution={academic.console || academic.pendingInvites > 0}
        institution={academic.institution ? { name: academic.institution.name, role: academic.role } : null}
        name={name}
        avatarUrl={profile?.avatarUrl ?? null}
        pendingReviewCount={pendingReviewCount}
        notifications={notifications}
        unreadCount={unreadCount}
      />
      <main className="min-w-0 flex-1 overflow-y-auto bg-bg-primary px-10 py-8 max-[1200px]:px-6 max-[768px]:h-auto max-[768px]:overflow-y-visible max-[768px]:p-5 max-[480px]:px-4 max-[480px]:py-5">
        {children}
      </main>
    </div>
  );
}
