import "server-only";

import { getPlanCode } from "@/lib/entitlements";
import { findMembership } from "@/lib/institutions";
import { institutionOpen, monthStart } from "@/lib/institutionRules";
import { prisma } from "@/lib/prisma";
import { personalAllowance, type AiAllowance } from "@/lib/research/access";

/**
 * The Research Studio's monthly AI allowance, kept in the database (AiUseLog), so it holds across restarts and
 * server instances. Members of an active Lens Academic institution get what its console sets (students the set
 * number, staff double); everyone else gets their plan's personal allowance.
 */

/** Author AI tools log their uses in the same table (lib/aiClient.ts); they don't count against this allowance. */
export const RESEARCH_ONLY = { NOT: { feature: { startsWith: "author:" } } };

export async function aiAllowanceFor(userId: string, now = new Date()): Promise<AiAllowance> {
  const since = monthStart(now);
  const [used, membership] = await Promise.all([prisma.aiUseLog.count({ where: { userId, createdAt: { gte: since }, ...RESEARCH_ONLY } }), findMembership(userId)]);
  const resetsAt = new Date(Date.UTC(since.getUTCFullYear(), since.getUTCMonth() + 1, 1)).toISOString();
  if (membership && institutionOpen(membership.institution.status)) {
    const inst = await prisma.institution.findUnique({ where: { id: membership.institution.id }, select: { studentAiAllowance: true } });
    const base = inst?.studentAiAllowance ?? 40;
    const limit = membership.role === "student" ? base : base * 2;
    return { used, limit, source: "institution", label: `${membership.institution.name} (${membership.role === "student" ? "student" : "staff"} allowance)`, resetsAt };
  }
  const plan = await getPlanCode(userId);
  return { used, limit: personalAllowance(plan), source: "personal", label: `Personal ${plan} plan`, resetsAt };
}

const COOLDOWN_MS = 3_000;

/**
 * Count one AI use against the allowance, or refuse with a message the student can read. Logged uses also fill the
 * paper's AI use declaration.
 */
export async function takeAiUse(userId: string, feature: string, paperId: string | null): Promise<{ ok: true; remaining: number } | { ok: false; error: string }> {
  const last = await prisma.aiUseLog.findFirst({ where: { userId, ...RESEARCH_ONLY }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  if (last && Date.now() - last.createdAt.getTime() < COOLDOWN_MS) return { ok: false, error: "Please wait a few seconds before trying again." };
  const a = await aiAllowanceFor(userId);
  if (a.used >= a.limit) {
    return {
      ok: false,
      error:
        a.source === "institution"
          ? `You've used all ${a.limit} AI uses for this month. Your allowance resets on the 1st; your institution can raise it in the Institution Console.`
          : `You've used all ${a.limit} AI uses in your plan this month. They reset on the 1st, or upgrade your plan for more.`,
    };
  }
  await prisma.aiUseLog.create({ data: { userId, feature, paperId } });
  return { ok: true, remaining: a.limit - a.used - 1 };
}

/** Give a use back when the AI call failed before producing anything (so a network error doesn't cost the student). */
export async function refundAiUse(userId: string, feature: string): Promise<void> {
  const last = await prisma.aiUseLog.findFirst({ where: { userId, feature }, orderBy: { createdAt: "desc" }, select: { id: true } });
  if (last) await prisma.aiUseLog.delete({ where: { id: last.id } }).catch(() => undefined);
}
