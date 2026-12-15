import "server-only";

import { prisma } from "@/lib/prisma";
import { planLimits } from "@/lib/academicPlans";
import { institutionManagers } from "@/lib/institutions";

/**
 * Plan rule 4, "automate the routine": renewal notices before a plan (or the free pilot) ends, and notice of the yearly
 * re-check of the domain and owner. Each goes once per due date, to the owners and admins. Runs for one institution
 * when its console opens, and for all of them when NexBoard calls POST /api/nexboard/academic/notices (daily).
 */

const DAY = 86_400_000;
const RENEWAL_DAYS = 30;
const RECHECK_DAYS = 30;

type Sent = Record<string, string>;

export async function runNotices(institutionId: string | null, now = new Date()): Promise<{ institutions: number; sent: number }> {
  const PLAN_LIMITS = await planLimits();
  const rows = await prisma.institution.findMany({
    where: { status: "active", ...(institutionId ? { id: institutionId } : {}) },
    select: { id: true, name: true, plan: true, planEndsAt: true, recheckDueAt: true, alertsSent: true },
    take: 2000,
  });
  let sent = 0;
  for (const r of rows) {
    const marks = (r.alertsSent && typeof r.alertsSent === "object" && !Array.isArray(r.alertsSent) ? { ...(r.alertsSent as Sent) } : {}) as Sent;
    const texts: string[] = [];
    if (r.planEndsAt && r.planEndsAt.getTime() - now.getTime() <= RENEWAL_DAYS * DAY) {
      const key = `renewal:${r.planEndsAt.toISOString().slice(0, 10)}`;
      if (!marks[key]) {
        marks[key] = now.toISOString();
        const when = r.planEndsAt.toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" });
        texts.push(
          r.planEndsAt <= now
            ? `${r.name}'s ${PLAN_LIMITS[r.plan].label} plan on Lens Academic ended on ${when}. Contact MYHitch to renew.`
            : `${r.name}'s ${PLAN_LIMITS[r.plan].label} plan on Lens Academic ends on ${when}. Contact MYHitch to renew${r.plan === "pilot" ? " or choose a plan" : ""}.`,
        );
      }
    }
    if (r.recheckDueAt && r.recheckDueAt.getTime() - now.getTime() <= RECHECK_DAYS * DAY) {
      const key = `recheck:${r.recheckDueAt.toISOString().slice(0, 10)}`;
      if (!marks[key]) {
        marks[key] = now.toISOString();
        texts.push(`MYHitch will re-check ${r.name}'s email domains and owner for the yearly review. Make sure your domains and owners are up to date.`);
      }
    }
    if (!texts.length) continue;
    await prisma.institution.update({ where: { id: r.id }, data: { alertsSent: marks } });
    const managers = await institutionManagers(r.id);
    if (managers.length) {
      await prisma.notification.createMany({ data: managers.flatMap((userId) => texts.map((text) => ({ userId, type: "system", text }))) });
      sent += managers.length * texts.length;
    }
  }
  return { institutions: rows.length, sent };
}
