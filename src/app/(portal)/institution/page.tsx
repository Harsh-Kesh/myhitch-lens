import Link from "next/link";

import { buttonClasses } from "@/components/ui/Button";
import { dashCard, dashHeading, StatChip } from "@/components/ui/DashboardKit";
import { BarChartIcon, BookIcon, CheckCircleIcon, GraduationCapIcon, UsersIcon } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { prisma } from "@/lib/prisma";
import { ROLE_LABELS, roleCan, type QuotaState } from "@/lib/institutionRules";
import { planLimits } from "@/lib/academicPlans";
import { institutionOverview, institutionUsage } from "@/lib/institutionStats";
import { runNotices } from "@/lib/institutionNotices";

import { InviteCards } from "./ConsoleClient";
import { consoleContext } from "./context";

function UsageBar({ label, q }: { label: string; q: QuotaState }) {
  const pct = q.percent === null ? 0 : Math.min(100, q.percent);
  return (
    <div>
      <div className="mb-1 flex justify-between text-[12.5px]">
        <span className="text-text-main">{label}</span>
        <span className={cn(q.full ? "text-danger" : q.near ? "text-warning" : "text-text-muted")}>
          {q.used}
          {q.limit !== null ? ` of ${q.limit}` : " (no limit)"}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-bg-tertiary" role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className={cn("h-full rounded-full", q.full ? "bg-danger" : q.near ? "bg-warning" : "bg-primary")} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default async function InstitutionOverviewPage() {
  const PLAN_LIMITS = await planLimits();
  const { membership, invites } = await consoleContext();

  if (!membership) {
    return (
      <>
        <InviteCards invites={invites} />
        {invites.length === 0 && (
          <div className={cn(dashCard, "mx-auto max-w-[560px] text-center")}>
            <span className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-primary-glow text-primary">
              <GraduationCapIcon className="size-6" />
            </span>
            <p className="font-heading text-[17px] font-bold text-text-main">You&apos;re not part of an institution yet</p>
            <p className="mt-2 text-[13.5px] text-text-muted">
              Universities join Lens Academic by request. Once MYHitch approves it, the contact is invited to set it up here,
              and students on the university&apos;s student email domain join by signing in. Staff join by invitation.
            </p>
            <div className="mt-4 flex justify-center gap-3">
              <Link href="/academic/request" className={buttonClasses("primary", "sm")}>
                Request Lens Academic
              </Link>
              <Link href="/academic" className={buttonClasses("secondary", "sm")}>
                About Lens Academic
              </Link>
            </div>
          </div>
        )}
      </>
    );
  }

  const inst = membership.institution;
  if (!roleCan(membership.role, "view_console")) {
    const dept = membership.departmentId
      ? (await prisma.department.findUnique({ where: { id: membership.departmentId }, select: { name: true } }))?.name
      : null;
    return (
      <>
        <InviteCards invites={invites} />
        <section className={cn(dashCard, "max-w-[640px]")}>
          <h3 className={dashHeading}>Your membership</h3>
          <p className="text-[13.5px] text-text-muted">
            You are <strong className="text-text-main">{ROLE_LABELS[membership.role]}</strong> at {inst.name}
            {dept ? `, ${dept}` : ""}. Your affiliation shows on your profile and articles. When you submit an article you can
            publish it through {inst.name}
            {membership.role === "student" && inst.studentsNeedApproval ? "; a department editor approves it first" : ""}.
          </p>
          <div className="mt-4 flex gap-3">
            <Link href="/lens-academic" className={buttonClasses("primary", "sm")}>
              Open Lens Academic
            </Link>
            <Link href={`/institutions/${inst.slug}`} className={buttonClasses("secondary", "sm")}>
              Institution page
            </Link>
          </div>
        </section>
      </>
    );
  }

  // routine renewal and re-check notices for this institution (each goes once per due date)
  await runNotices(inst.id).catch(() => undefined);
  const [overview, usage, domains, departments] = await Promise.all([
    institutionOverview(inst.id),
    institutionUsage(inst.id, inst.plan),
    prisma.institutionDomain.findMany({ where: { institutionId: inst.id }, select: { verifiedAt: true } }),
    prisma.department.count({ where: { institutionId: inst.id } }),
  ]);
  const members = Object.values(overview.membersByRole).reduce((a, b) => a + b, 0);
  const plan = PLAN_LIMITS[inst.plan];
  const steps = [
    { done: domains.some((d) => d.verifiedAt), label: "Verify an email domain", href: "/institution/domains", ability: "manage_domains" as const },
    { done: departments > 0, label: "Add your departments", href: "/institution/departments", ability: "manage_departments" as const },
    { done: (overview.membersByRole.editor ?? 0) + (overview.membersByRole.admin ?? 0) > 0, label: "Invite admins and editors", href: "/institution/members", ability: "manage_members" as const },
    { done: !!inst.about, label: "Write your profile page", href: "/institution/profile", ability: "manage_profile" as const },
  ].filter((s) => roleCan(membership.role, s.ability));

  return (
    <>
      <InviteCards invites={invites} />
      <div className="mb-6 grid grid-cols-4 gap-4 max-[1100px]:grid-cols-2 max-[520px]:grid-cols-1">
        <StatChip icon={<UsersIcon className="size-4" />} value={members} label="Members" />
        <StatChip icon={<BookIcon className="size-4" />} value={overview.articles.published} label="Published" accent />
        <StatChip icon={<CheckCircleIcon className="size-4" />} value={overview.articles.inInstitutionReview} label="Awaiting your review" />
        <StatChip icon={<BarChartIcon className="size-4" />} value={overview.reads} label="Reads" />
      </div>

      <div className="grid grid-cols-2 gap-6 max-[1000px]:grid-cols-1">
        {steps.some((s) => !s.done) && (
          <section className={dashCard}>
            <h3 className={dashHeading}>Set up {inst.name}</h3>
            <ol className="flex flex-col gap-2.5">
              {steps.map((s) => (
                <li key={s.href} className="flex items-center justify-between gap-3 text-[13.5px]">
                  <span className={cn(s.done ? "text-text-muted line-through" : "text-text-main")}>{s.label}</span>
                  {!s.done && (
                    <Link href={s.href} className={buttonClasses("secondary", "sm")}>
                      Open
                    </Link>
                  )}
                </li>
              ))}
            </ol>
          </section>
        )}

        <section className={dashCard}>
          <h3 className={dashHeading}>
            {plan.label} plan{inst.planEndsAt ? ` · until ${inst.planEndsAt.toLocaleDateString("en-AU", { timeZone: "Australia/Sydney" })}` : ""}
          </h3>
          <div className="flex flex-col gap-3">
            <UsageBar label="Members" q={usage.members} />
            <UsageBar label="Departments" q={usage.departments} />
            <UsageBar label="Submissions this month" q={usage.submissions} />
            <UsageBar label="Originality scans this month" q={usage.scans} />
          </div>
          {(usage.submissions.near || usage.scans.near || usage.members.near) && (
            <p className="mt-3 text-[12.5px] text-warning">You have used 80% or more of a monthly allowance. Contact MYHitch to change plan.</p>
          )}
        </section>

        <section className={dashCard}>
          <h3 className={dashHeading}>Articles</h3>
          <ul className="grid grid-cols-2 gap-2 text-[13px] text-text-muted">
            <li>Drafts: <strong className="text-text-main">{overview.articles.draft}</strong></li>
            <li>With your editors: <strong className="text-text-main">{overview.articles.inInstitutionReview}</strong></li>
            <li>In Lens checks and editorial: <strong className="text-text-main">{overview.articles.inReview}</strong></li>
            <li>Changes requested: <strong className="text-text-main">{overview.articles.changesRequested}</strong></li>
            <li>Published: <strong className="text-text-main">{overview.articles.published}</strong></li>
            <li>Industry contacts: <strong className="text-text-main">{overview.industryContacts}</strong></li>
          </ul>
          {roleCan(membership.role, "review") && overview.articles.inInstitutionReview > 0 && (
            <Link href="/institution/review" className={cn(buttonClasses("primary", "sm"), "mt-4")}>
              Review {overview.articles.inInstitutionReview} article{overview.articles.inInstitutionReview === 1 ? "" : "s"}
            </Link>
          )}
        </section>

        <section className={dashCard}>
          <h3 className={dashHeading}>Members by role</h3>
          <ul className="grid grid-cols-2 gap-2 text-[13px] text-text-muted">
            {(["owner", "admin", "editor", "lecturer", "staff", "student"] as const).map((r) => (
              <li key={r}>
                {ROLE_LABELS[r]}: <strong className="text-text-main">{overview.membersByRole[r] ?? 0}</strong>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
