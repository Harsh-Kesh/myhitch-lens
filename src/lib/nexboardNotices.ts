import "server-only";

import { Prisma } from "@/generated/prisma/client";

import { academicPlanRows } from "@/lib/academicPlans";
import { renderNoticeEmail } from "@/lib/email/templates";
import { itemPlan } from "@/lib/lensPriceRules";
import { lensPrices } from "@/lib/lensPrices";
import {
  academicChangeEmail,
  firstRenewalAfter,
  legalAudience,
  legalNoticeDue,
  legalNoticeEmail,
  legalNoticeLate,
  lensPriceEmail,
  PLAN_NOTICE_WINDOW_DAYS,
} from "@/lib/nexboardNoticeRules";
import { PLANS } from "@/lib/plans";
import { prisma } from "@/lib/prisma";

/**
 * Lens's notices about what NexBoard changes (NexBoard plan 13zz40; the rules are in nexboardNoticeRules.ts):
 *
 * 1. A legal document version sent with noticeDays > 0: every account (for the creator agreement, every author) is
 *    emailed summaryOfChanges until it takes effect. LegalNotice records each account told, in the same transaction
 *    as its email, so a retry or a second server never emails anyone twice.
 * 2. A plan change sent with existingCustomers "move_at_renewal": each customer on the plan (a Lens subscription, or a
 *    Lens Academic institution's owners and admins) is emailed, and PlanChangeNotice records when they move: their
 *    first renewal at least 30 days later. Until then they keep their price (billing.ts moveAtRenewal moves a Lens
 *    subscription; an academic invoice raised before then is charged the old price).
 *
 * Queued into the email outbox by the email worker (outbox.ts emailTick), which sends them. Only while email is set up.
 */

const BATCH = 200;
const DAY = 86_400_000;
const VALID = /^[^\s@]+@[^\s@]+$/;

type Person = { id: string; email: string; displayName: string };

function outboxRows(origin: string, kind: string, people: Person[], notice: Omit<Parameters<typeof renderNoticeEmail>[0], "origin">) {
  const rendered = renderNoticeEmail({ origin, ...notice });
  return people.filter((p) => VALID.test(p.email)).map((p) => ({ to: p.email, kind, userId: p.id, subject: rendered.subject, html: rendered.html, text: rendered.text }));
}

// --- 1. legal documents -----------------------------------------------------------------------------------------

async function queueLegalNotices(origin: string, now: Date): Promise<number> {
  const versions = await prisma.legalDocumentVersion.findMany({ where: { noticeDays: { gt: 0 }, effectiveFrom: { gt: now } }, omit: { body: true } });
  let queued = 0;
  for (const v of versions.filter((x) => legalNoticeDue(x, now))) {
    const everyone = legalAudience(v.type) === "everyone";
    const n = await prisma.$transaction(async (tx) => {
      // Claims up to BATCH accounts not told yet; a row another server claimed first is skipped (ON CONFLICT).
      const told = await tx.$queryRaw<{ userId: string }[]>`
        INSERT INTO "LegalNotice" ("documentId", "version", "userId")
        SELECT ${v.documentId}, ${v.version}, u."id" FROM "User" u
        WHERE u."deletedAt" IS NULL
          AND (${everyone} OR EXISTS (SELECT 1 FROM "Article" a WHERE a."authorId" = u."id"))
          AND NOT EXISTS (SELECT 1 FROM "LegalNotice" n WHERE n."documentId" = ${v.documentId} AND n."version" = ${v.version} AND n."userId" = u."id")
        ORDER BY u."id"
        LIMIT ${BATCH}
        ON CONFLICT DO NOTHING
        RETURNING "userId"`;
      if (!told.length) return 0;
      const people = await tx.user.findMany({ where: { id: { in: told.map((t) => t.userId) } }, select: { id: true, email: true, displayName: true } });
      const rows = outboxRows(origin, "legal_notice", people, legalNoticeEmail(v));
      if (rows.length) await tx.emailOutbox.createMany({ data: rows });
      return rows.length;
    });
    if (n && legalNoticeLate(v, now)) console.warn("[notices] a legal notice went out later than noticeDays before it applies", { documentId: v.documentId, version: v.version });
    queued += n;
  }
  return queued;
}

// --- 2. plan changes ----------------------------------------------------------------------------------------------

/** Records that [customerId] was told about [changeId] and queues the emails, together; false when already told. */
async function claimPlanNotice(changeId: string, customerId: string, moveAt: Date, previousAmountCents: number | null, rows: ReturnType<typeof outboxRows>): Promise<boolean> {
  try {
    await prisma.$transaction(async (tx) => {
      await tx.planChangeNotice.create({ data: { changeId, customerId, moveAt, previousAmountCents } });
      if (rows.length) await tx.emailOutbox.createMany({ data: rows });
    });
    return true;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return false; // another server told them
    throw e;
  }
}

const toldAbout = async (changeId: string) => new Set((await prisma.planChangeNotice.findMany({ where: { changeId }, select: { customerId: true } })).map((n) => n.customerId));

async function queueAcademicNotices(origin: string, now: Date, since: Date): Promise<number> {
  const plans = await academicPlanRows(); // also applies scheduled academic changes that are due
  const changes = await prisma.academicPlanChange.findMany({ where: { appliedAt: { gte: since } }, orderBy: { appliedAt: "asc" } });
  let queued = 0;
  for (const c of changes) {
    const body = (c.body ?? {}) as { existingCustomers?: unknown; changes?: Record<string, unknown> };
    if (body.existingCustomers !== "move_at_renewal") continue;
    const plan = plans[c.plan];
    const previous = ((c.result ?? {}) as { previousAmountCents?: number | null }).previousAmountCents ?? null;
    const told = await toldAbout(c.changeId);
    const institutions = await prisma.institution.findMany({ where: { plan: c.plan, status: { not: "revoked" } }, select: { id: true, name: true, planEndsAt: true }, orderBy: { id: "asc" } });
    for (const inst of institutions.filter((i) => !told.has(`institution:${i.id}`)).slice(0, BATCH)) {
      const moveAt = firstRenewalAfter(inst.planEndsAt, plan.months, now);
      const managers = await prisma.institutionMember.findMany({ where: { institutionId: inst.id, removedAt: null, role: { in: ["owner", "admin"] } }, select: { user: { select: { id: true, email: true, displayName: true } } } });
      const notice = academicChangeEmail({ institution: inst.name, planLabel: plan.label, changes: body.changes ?? {}, fromCents: previous, toCents: plan.amountCents, perMonths: plan.months, moveAt });
      if (await claimPlanNotice(c.changeId, `institution:${inst.id}`, moveAt, previous, outboxRows(origin, "plan_change_notice", managers.map((m) => m.user), notice))) queued++;
    }
  }
  return queued;
}

async function queueLensPriceNotices(origin: string, now: Date, since: Date): Promise<number> {
  const rows = await prisma.lensPlanPrice.findMany({ where: { appliedAt: { not: null } }, orderBy: { appliedAt: "asc" } });
  // Only the newest price of each item: a customer told about an older one is told again about the newer one.
  const newest = [...new Map(rows.map((r) => [r.itemId, r])).values()].filter((r) => r.existingCustomers === "move_at_renewal" && r.appliedAt! >= since);
  const prices = await lensPrices();
  let queued = 0;
  for (const p of newest) {
    const target = itemPlan(p.itemId);
    if (!target) continue;
    const told = await toldAbout(p.changeId);
    const subs = await prisma.subscription.findMany({
      where: { plan: target.plan, interval: target.interval, status: { in: ["active", "past_due"] }, stripeSubscriptionId: { not: null } },
      select: { id: true, currentPeriodEnd: true, portalPlanKey: true, stripePriceId: true, user: { select: { id: true, email: true, displayName: true } } },
      orderBy: { id: "asc" },
    });
    const onIt = (s: (typeof subs)[number]) => (p.portalPlanKey ? s.portalPlanKey === p.portalPlanKey : s.stripePriceId === p.stripePriceId);
    for (const s of subs.filter((x) => !onIt(x) && !told.has(`subscription:${x.id}`)).slice(0, BATCH)) {
      const moveAt = firstRenewalAfter(s.currentPeriodEnd, target.interval === "year" ? 12 : 1, now);
      const from = prices.amountFor(target.plan, target.interval, { portalPlanKey: s.portalPlanKey, stripePriceId: s.stripePriceId });
      const notice = lensPriceEmail({ planName: PLANS[target.plan].name, interval: target.interval, fromCents: from, toCents: p.amountCents, moveAt });
      if (await claimPlanNotice(p.changeId, `subscription:${s.id}`, moveAt, from, outboxRows(origin, "plan_change_notice", [s.user], notice))) queued++;
    }
  }
  return queued;
}

/** Queues every notice that is due. Run by the email worker; does nothing without an origin for the links. */
export async function queueNexboardNotices(origin: string, now = new Date()): Promise<number> {
  const since = new Date(now.getTime() - PLAN_NOTICE_WINDOW_DAYS * DAY);
  return (await queueLegalNotices(origin, now)) + (await queueAcademicNotices(origin, now, since)) + (await queueLensPriceNotices(origin, now, since));
}

/**
 * The price an institution still pays for its academic plan: the price before a "move_at_renewal" change while it has
 * not reached the renewal it moves at; null when it pays the plan's price now.
 */
export async function keptAcademicPrice(institutionId: string, now = new Date()): Promise<number | null> {
  const n = await prisma.planChangeNotice.findFirst({ where: { customerId: `institution:${institutionId}`, moveAt: { gt: now } }, orderBy: { noticeAt: "asc" } });
  return n?.previousAmountCents ?? null;
}
