import "server-only";

import { redirect } from "next/navigation";
import { cache, type ReactNode } from "react";

import { auth } from "@/auth";
import { ViewHeader } from "@/components/ui/ViewHeader";
import { resolveMembership, type Membership } from "@/lib/institutions";
import { institutionOpen } from "@/lib/institutionRules";
import { prisma } from "@/lib/prisma";
import { unreadSupervisionCounts } from "@/lib/research/supervision";

import { StudioNav } from "./StudioNav";
import { StudentBadge } from "./StudentBadge";

export interface StudioUser {
  userId: string;
  role: string;
  membership: Membership | null;
  /** Staff of an open institution, or already supervising a paper. */
  supervises: boolean;
}

/** Who is using the Studio (joining their institution by email domain first). Once per request. */
export const studioUser = cache(async (): Promise<StudioUser> => {
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/login");
  const userId = session.user.id;
  const [user, membership, supervising] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { role: true } }),
    resolveMembership(userId),
    prisma.paperMember.count({ where: { userId, role: { in: ["supervisor", "co_supervisor"] } } }),
  ]);
  const open = membership && institutionOpen(membership.institution.status);
  return { userId, role: user?.role ?? "reader", membership: open ? membership : null, supervises: supervising > 0 || Boolean(open && membership.role !== "student") };
});

export async function StudioHeader({ title, subtitle, actions }: { title: string; subtitle: string; actions?: ReactNode }) {
  const u = await studioUser();
  const unread = await unreadSupervisionCounts(u.userId).catch(() => ({ asStudent: 0, asLecturer: 0 }));
  return (
    <>
      <ViewHeader
        title={title}
        subtitle={subtitle}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {u.membership?.role === "student" && <StudentBadge institution={u.membership.institution.name} />}
            {actions}
          </div>
        }
      />
      <StudioNav showSupervising={u.supervises} showSupervisors={u.membership?.role === "student"} unread={unread} />
    </>
  );
}
