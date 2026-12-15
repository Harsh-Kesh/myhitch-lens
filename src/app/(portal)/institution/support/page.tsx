import { dashCard, dashHeading } from "@/components/ui/DashboardKit";
import { cn } from "@/lib/cn";
import { planLimits } from "@/lib/academicPlans";
import { ticketsFor } from "@/lib/institutionSupport";

import { SupportPanel } from "../ConsoleClient";
import { requirePage } from "../context";

/** Plan rule 7: help centre first, then tickets (handled by MYHitch in NexBoard), then an account manager on bigger plans. */
const GUIDE = [
  ["Verify your domain", "Domains → add your email domain while signed in with an address on it, or add the DNS TXT record shown and check it. Everyone on a verified domain joins automatically."],
  ["Add departments and editors", "Departments → add each school or faculty. Members → give department editors the Editor role and their department; they approve articles before Lens's checks."],
  ["Choose your publishing rules", "Publishing rules → decide whether students (and staff) need an editor's approval, and whether articles also appear on public Lens."],
  ["Publish", "Members write in Lens and tick “Publish through your institution” when they submit. Articles then pass the AI writing review, originality scan, legal check and MYHitch editorial."],
  ["Watch your allowance", "Overview shows members, submissions and scans against your plan. Owners and admins are notified at 80%."],
];

export default async function InstitutionSupportPage({ searchParams }: { searchParams: Promise<{ subject?: string }> }) {
  const PLAN_LIMITS = await planLimits();
  const m = await requirePage("support");
  const [{ subject }, tickets] = await Promise.all([searchParams, ticketsFor(m.institution.id)]);
  const tier = PLAN_LIMITS[m.institution.plan].support;
  return (
    <>
      <section className={cn(dashCard, "mb-6")}>
        <h3 className={dashHeading}>Getting started</h3>
        <ol className="flex flex-col gap-3">
          {GUIDE.map(([title, text], i) => (
            <li key={title} className="text-[13.5px]">
              <span className="font-semibold text-text-main">
                {i + 1}. {title}
              </span>
              <span className="block text-text-muted">{text}</span>
            </li>
          ))}
        </ol>
        {tier === "account_manager" && (
          <p className="mt-4 text-[13px] text-text-muted">Your plan includes an account manager, an onboarding call and quarterly reviews: open a ticket to book one.</p>
        )}
      </section>
      <SupportPanel tickets={tickets} priority={tier === "account_manager"} initialSubject={(subject ?? "").slice(0, 160)} />
    </>
  );
}
