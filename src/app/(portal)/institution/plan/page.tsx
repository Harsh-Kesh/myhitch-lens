import Link from "next/link";

import { buttonClasses } from "@/components/ui/Button";
import { dashCard, dashHeading, EmptyState } from "@/components/ui/DashboardKit";
import { cn } from "@/lib/cn";
import { INSTITUTION_PLANS, roleCan } from "@/lib/institutionRules";
import { academicPlanRows, planLimits } from "@/lib/academicPlans";
import { chargeText } from "@/lib/academicPlanRules";
import { invoicesFor } from "@/lib/institutionBilling";
import { institutionUsage } from "@/lib/institutionStats";

import { Pill } from "../ConsoleClient";
import { requirePage } from "../context";

const limit = (n: number | null) => (n === null ? "No limit" : n.toLocaleString("en-AU"));

export default async function InstitutionPlanPage() {
  const [PLAN_LIMITS, rows] = await Promise.all([planLimits(), academicPlanRows()]);
  const m = await requirePage("view_analytics");
  const inst = m.institution;
  const owner = roleCan(m.role, "manage_plan");
  const [usage, invoices] = await Promise.all([institutionUsage(inst.id, inst.plan), owner ? invoicesFor(inst.id) : Promise.resolve([])]);
  const plan = PLAN_LIMITS[inst.plan];
  return (
    <>
      <section className={cn(dashCard, "mb-6")}>
        <h3 className={dashHeading}>
          {plan.label} plan <Pill tone="primary">current</Pill>
        </h3>
        <p className="mb-3 text-[13.5px] text-text-muted">{plan.summary}</p>
        <p className="mb-3 text-[13.5px] text-text-main">{chargeText(rows[inst.plan])}</p>
        <p className="text-[13px] text-text-muted">
          {inst.planStartedAt ? `Started ${inst.planStartedAt.toLocaleDateString("en-AU", { timeZone: "Australia/Sydney" })}` : ""}
          {inst.planEndsAt ? ` · ${inst.planEndsAt < new Date() ? "ended" : "renews or ends"} ${inst.planEndsAt.toLocaleDateString("en-AU", { timeZone: "Australia/Sydney" })}` : ""}
        </p>
        <ul className="mt-4 grid grid-cols-2 gap-2 text-[13px] text-text-muted max-[640px]:grid-cols-1">
          <li>Members: <strong className="text-text-main">{usage.members.used}</strong> of {limit(plan.members)}</li>
          <li>Departments: <strong className="text-text-main">{usage.departments.used}</strong> of {limit(plan.departments)}</li>
          <li>Submissions this month: <strong className="text-text-main">{usage.submissions.used}</strong> of {limit(plan.submissionsPerMonth)}</li>
          <li>Originality scans this month: <strong className="text-text-main">{usage.scans.used}</strong> of {limit(plan.scansPerMonth)}</li>
        </ul>
      </section>

      <section className={cn(dashCard, "mb-6")}>
        <h3 className={dashHeading}>Plans</h3>
        <p className="mb-4 text-[13px] text-text-muted">MYHitch sets up plan changes and invoices. Ask through a support ticket.</p>
        <div className="grid grid-cols-2 gap-4 max-[900px]:grid-cols-1">
          {INSTITUTION_PLANS.filter((p) => p === inst.plan || !rows[p].retired).map((p) => (
            <div key={p} className={cn("rounded-lg border p-4", p === inst.plan ? "border-primary bg-primary-glow" : "border-line bg-bg-primary")}>
              <p className="font-semibold text-text-main">{PLAN_LIMITS[p].label}</p>
              <p className="mt-1 text-[12.5px] text-text-muted">{PLAN_LIMITS[p].summary}</p>
              <p className="mt-1 text-[12.5px] text-text-main">{chargeText(rows[p])}</p>
              <p className="mt-2 text-[12px] text-text-muted">
                {limit(PLAN_LIMITS[p].members)} members · {limit(PLAN_LIMITS[p].departments)} departments · {limit(PLAN_LIMITS[p].submissionsPerMonth)} submissions a month
              </p>
              {owner && p !== inst.plan && (
                <Link href={`/institution/support?subject=${encodeURIComponent(`Change our plan to ${PLAN_LIMITS[p].label}`)}`} className={cn(buttonClasses("secondary", "sm"), "mt-3")}>
                  Ask to change
                </Link>
              )}
            </div>
          ))}
        </div>
      </section>

      {owner && (
        <section className={dashCard}>
          <h3 className={dashHeading}>Invoices</h3>
          {invoices.length === 0 ? (
            <EmptyState text="No invoices yet." />
          ) : (
            <table className="w-full text-left text-[13px]">
              <thead className="text-[11px] text-text-muted uppercase">
                <tr>
                  <th className="py-2 pr-3">Invoice</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {invoices.map((i) => (
                  <tr key={i.id} className="border-t border-line">
                    <td className="py-2 pr-3">
                      <span className="text-text-main">{i.description}</span>
                      <span className="block text-[12px] text-text-muted">
                        {i.number ?? "Draft"} · {new Date(i.createdAt).toLocaleDateString("en-AU", { timeZone: "Australia/Sydney" })}
                        {i.dueAt && i.status !== "paid" ? ` · due ${new Date(i.dueAt).toLocaleDateString("en-AU", { timeZone: "Australia/Sydney" })}` : ""}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-text-main">{i.amount}</td>
                    <td className="py-2 pr-3">
                      <Pill tone={i.status === "paid" ? "good" : i.status === "open" ? "warn" : "muted"}>{i.status}</Pill>
                    </td>
                    <td className="py-2 text-right">
                      {i.hostedUrl && i.status === "open" && (
                        <a href={i.hostedUrl} target="_blank" rel="noopener noreferrer" className={buttonClasses("primary", "sm")}>
                          Pay
                        </a>
                      )}
                      {i.hostedUrl && i.status === "paid" && (
                        <a href={i.hostedUrl} target="_blank" rel="noopener noreferrer" className="text-[12.5px] text-primary hover:underline">
                          Receipt
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </>
  );
}
