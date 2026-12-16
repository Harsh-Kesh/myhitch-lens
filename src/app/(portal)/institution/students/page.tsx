import Link from "next/link";

import { buttonClasses } from "@/components/ui/Button";
import { dashCard, dashHeading, StatChip } from "@/components/ui/DashboardKit";
import { CheckCircleIcon, FileTextIcon, GraduationCapIcon, SparklesIcon } from "@/components/ui/icons";
import { lensOrigin } from "@/lib/email/outbox";
import { emailConfigured } from "@/lib/email/resend";
import { listDomains, placesInUse } from "@/lib/institutions";
import { monthStart, roleCan } from "@/lib/institutionRules";
import { planLimits } from "@/lib/academicPlans";
import { portalAccountsConfigured } from "@/lib/portalAccounts";
import { prisma } from "@/lib/prisma";
import { cohortPapers } from "@/lib/research/papers";
import { listPendingStudents } from "@/lib/studentSignIn";

import { PaperList } from "../../research/PaperList";
import { requirePage } from "../context";
import { StudentSignInPanel } from "./StudentSignInPanel";
import { AllowanceForm, AwardButton } from "./StudentsClient";

export const dynamic = "force-dynamic";

/**
 * Students in the Research Studio: the cohort's papers (metadata; drafts stay private to students and supervisors),
 * the monthly AI allowance, awards, and events.
 */
export default async function InstitutionStudentsPage() {
  const PLAN_LIMITS = await planLimits();
  const m = await requirePage("view_analytics");
  const instId = m.institution.id;
  const since = monthStart(new Date());
  const [papers, inst, students, aiUses, domains, places, pendingStudents, departments] = await Promise.all([
    cohortPapers(instId),
    prisma.institution.findUnique({ where: { id: instId }, select: { studentAiAllowance: true, slug: true, studentsJoinNeedApproval: true } }),
    prisma.institutionMember.count({ where: { institutionId: instId, role: "student", removedAt: null, pendingApproval: false } }),
    prisma.aiUseLog.count({ where: { createdAt: { gte: since }, NOT: { feature: { startsWith: "author:" } }, user: { institutionMemberships: { some: { institutionId: instId, removedAt: null } } } } }),
    listDomains(instId),
    placesInUse(instId),
    listPendingStudents(instId),
    prisma.department.findMany({ where: { institutionId: instId }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 300 }),
  ]);
  const inReview = papers.filter((p) => p.status === "in_review").length;
  const scored = papers.filter((p) => p.score !== null);
  const avg = scored.length ? Math.round(scored.reduce((n, p) => n + (p.score ?? 0), 0) / scored.length) : null;
  const canRules = roleCan(m.role, "manage_rules");
  const canAward = m.role === "owner" || m.role === "admin";

  return (
    <>
      <StudentSignInPanel
        slug={inst?.slug ?? m.institution.slug}
        places={places}
        limit={PLAN_LIMITS[m.institution.plan].members}
        studentDomains={domains.filter((d) => d.studentDomain).map((d) => ({ domain: d.domain, verified: d.verified }))}
        approval={inst?.studentsJoinNeedApproval ?? false}
        pending={pendingStudents}
        departments={departments}
        canInvite={roleCan(m.role, "manage_members")}
        canRules={canRules}
        canDomains={roleCan(m.role, "manage_domains")}
        accountsOn={portalAccountsConfigured()}
        emailsOn={emailConfigured() && lensOrigin() !== null}
      />
      <div className="mb-6 grid grid-cols-4 gap-4 max-[1100px]:grid-cols-2 max-[520px]:grid-cols-1">
        <StatChip accent icon={<GraduationCapIcon className="size-4" />} value={students} label="Students" />
        <StatChip icon={<FileTextIcon className="size-4" />} value={papers.length} label="Papers in the Studio" />
        <StatChip icon={<CheckCircleIcon className="size-4" />} value={inReview} label="With supervisors" />
        <StatChip icon={<SparklesIcon className="size-4" />} value={avg ?? "–"} label="Avg readiness" />
      </div>
      <div className="grid grid-cols-[1fr_340px] gap-5 max-[1100px]:grid-cols-1">
        <section className={dashCard}>
          <h3 className={dashHeading}>Cohort papers</h3>
          <p className="mb-3 text-[12.5px] text-text-muted">Every paper your members started in the Research Studio. Drafts stay private to the student and their supervisors; you can open a paper once it has gone to a supervisor.</p>
          <PaperList papers={papers} showOwner empty="No papers yet. Students start them in the Research Studio." extra={canAward ? (p) => <AwardButton paperId={p.id} /> : undefined} />
        </section>
        <aside className="grid content-start gap-5">
          <section className={dashCard}>
            <h3 className={dashHeading}>AI allowance</h3>
            <p className="mb-3 text-[12.5px] text-text-muted">
              AI uses per student each month (staff get double). Your members used {aiUses} this month. Access to the Studio is free for your members.
            </p>
            <AllowanceForm value={inst?.studentAiAllowance ?? 40} canEdit={canRules} />
          </section>
          <section className={dashCard}>
            <h3 className={dashHeading}>Webinars and challenges</h3>
            <p className="mb-3 text-[12.5px] text-text-muted">Add webinars, workshops and research challenges for your members. Challenge entries are listed for your staff.</p>
            <Link href="/research/events" className={buttonClasses("secondary", "sm")}>
              Manage events
            </Link>
          </section>
          <section className={dashCard}>
            <h3 className={dashHeading}>Integrity</h3>
            <ul className="list-disc pl-5 text-[12.5px] leading-relaxed text-text-muted">
              <li>The AI coaches and never writes papers; every use is logged in the paper&apos;s AI use declaration.</li>
              <li>Students and supervisors see the same health report.</li>
              <li>AI-text detection is a signal for a conversation, never proof.</li>
            </ul>
          </section>
        </aside>
      </div>
    </>
  );
}
