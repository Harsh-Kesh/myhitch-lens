import "server-only";

import { Prisma } from "@/generated/prisma/client";

import { prisma } from "@/lib/prisma";
import { recordStaffAction, type StaffActor } from "@/lib/staffAudit";
import { articleIdFromSubject, decideTakedownAppeal, dismissCopyrightReport, takedownArticle } from "@/lib/takedowns";
import { matterItem, parseMatterId, type Decision, type MatterItem, type Source } from "@/lib/legalMatterRules";

/**
 * Lens's legal matters for MYHitch NexBoard (legal_matters_v1, legal_matter_v1, legal_decision_v1). The cases are read
 * from where Lens already keeps them (legalMatterRules.ts says which); NexBoard's decisions are kept in
 * LegalMatterDecision, carried out the way an editor's would be, and written to the staff audit log, so Lens's own
 * editors and admins see each one on Trust & Safety > Staff activity.
 */

export const LEGAL_ACTOR: StaffActor = { id: null, name: "MYHitch Legal (NexBoard)", role: "nexboard" };

const CLAIM_STEPS = ["report.takedown", "report.dismiss"];
const APPEAL_STEPS = ["appeal.reinstate", "appeal.deny"];
const COMMENT_STEPS = ["comment.remove", "comment_report.dismiss"];

type AuditRow = { targetType: string; targetId: string; action: string; createdAt: Date; summary: string | null };

/** Last decision per matter, and the staff audit rows for the tickets and comments. */
async function decisionsAndAudit(ticketIds: string[], commentIds: string[]) {
  const [decisions, audit] = await Promise.all([
    prisma.legalMatterDecision.findMany({ orderBy: { receivedAt: "asc" }, select: { matterId: true, decisionId: true, receivedAt: true } }),
    prisma.staffAuditLog.findMany({
      where: { OR: [{ targetType: "ticket", targetId: { in: ticketIds } }, { targetType: "comment", targetId: { in: commentIds } }] },
      select: { targetType: true, targetId: true, action: true, createdAt: true, summary: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const last = new Map(decisions.map((d) => [d.matterId, d]));
  const auditOf = (type: string, id: string, actions: string[]) => audit.filter((a) => a.targetType === type && a.targetId === id && (actions.includes(a.action) || a.action === "nexboard.legal_decision"));
  return { last, auditOf };
}

const maxAt = (rows: AuditRow[]) => rows.at(-1)?.createdAt ?? null;

// ponytail: every copyright ticket and comment report is read and filtered in memory; page in SQL if they grow past a few thousand.
export async function allMatters(): Promise<MatterItem[]> {
  const [tickets, flags] = await Promise.all([
    prisma.disputeTicket.findMany({ where: { reason: "copyright" }, select: { id: true, subject: true, status: true, createdAt: true, appealStatus: true, appealedAt: true } }),
    prisma.moderationFlag.findMany({ where: { targetType: "comment" }, select: { targetId: true, resolved: true, createdAt: true } }),
  ]);
  const byComment = new Map<string, { open: boolean; first: Date; lastAt: Date }>();
  for (const f of flags) {
    const g = byComment.get(f.targetId);
    if (!g) byComment.set(f.targetId, { open: !f.resolved, first: f.createdAt, lastAt: f.createdAt });
    else {
      g.open ||= !f.resolved;
      if (f.createdAt < g.first) g.first = f.createdAt;
      if (f.createdAt > g.lastAt) g.lastAt = f.createdAt;
    }
  }
  const { last, auditOf } = await decisionsAndAudit(tickets.map((t) => t.id), [...byComment.keys()]);
  const items: MatterItem[] = [];
  for (const t of tickets) {
    const subjectId = articleIdFromSubject(t.subject);
    const claim = last.get(`copyright:${t.id}`);
    items.push(matterItem({ source: "copyright", id: t.id, open: t.status === "open" || t.status === "under_review", openedAt: t.createdAt, changedAt: [maxAt(auditOf("ticket", t.id, CLAIM_STEPS)), claim?.receivedAt], subjectId, decisionId: claim?.decisionId ?? null }));
    if (t.appealStatus !== "none" && t.appealedAt) {
      const counter = last.get(`counter:${t.id}`);
      items.push(matterItem({ source: "counter", id: t.id, open: t.appealStatus === "pending", openedAt: t.appealedAt, changedAt: [maxAt(auditOf("ticket", t.id, APPEAL_STEPS)), counter?.receivedAt], subjectId, decisionId: counter?.decisionId ?? null }));
    }
  }
  for (const [id, g] of byComment) {
    const d = last.get(`comment:${id}`);
    items.push(matterItem({ source: "comment", id, open: g.open, openedAt: g.first, changedAt: [g.lastAt, maxAt(auditOf("comment", id, COMMENT_STEPS)), d?.receivedAt], subjectId: id, decisionId: d?.decisionId ?? null }));
  }
  return items;
}


/** One matter's list item, or null when Lens does not know it. */
export async function matterById(matterId: string): Promise<MatterItem | null> {
  const ref = parseMatterId(matterId);
  if (!ref) return null;
  return (await allMatters()).find((m) => m.matterId === matterId) ?? null;
}

const name = async (id: string | null | undefined) => (id ? ((await prisma.user.findUnique({ where: { id }, select: { displayName: true } }))?.displayName ?? "Lens member") : "Lens member");

/** GET legal/matters/{id} (legal_matter_v1): the whole case, with the people in it. Never stored by NexBoard. */
export async function matterDetail(m: MatterItem) {
  const ref = parseMatterId(m.matterId)!;
  const parties: { role: string; name: string; accountId: string }[] = [];
  const statements: { at: string; role: string; text: string }[] = [];
  let audit: AuditRow[] = [];
  if (ref.source === "comment") {
    const [comment, flags, rows] = await Promise.all([
      prisma.comment.findUnique({ where: { id: ref.id }, select: { userId: true, text: true, createdAt: true } }),
      prisma.moderationFlag.findMany({ where: { targetType: "comment", targetId: ref.id }, orderBy: { createdAt: "asc" }, select: { reason: true, createdAt: true } }),
      prisma.staffAuditLog.findMany({ where: { targetType: "comment", targetId: ref.id }, orderBy: { createdAt: "asc" } }),
    ]);
    if (comment) {
      parties.push({ role: "respondent", name: await name(comment.userId), accountId: comment.userId });
      statements.push({ at: comment.createdAt.toISOString(), role: "respondent", text: `The comment says: ${comment.text}` });
    }
    // who reported it is not passed on; what they wrote is
    for (const f of flags) statements.push({ at: f.createdAt.toISOString(), role: "other", text: `A report says: ${f.reason}` });
    audit = rows;
  } else {
    const t = await prisma.disputeTicket.findUnique({ where: { id: ref.id } });
    const article = t ? await prisma.article.findUnique({ where: { id: articleIdFromSubject(t.subject) }, select: { authorId: true } }) : null;
    if (t) {
      parties.push({ role: "claimant", name: await name(t.userId), accountId: t.userId });
      statements.push({ at: t.createdAt.toISOString(), role: "claimant", text: t.justify });
      if (ref.source === "counter" && t.appealText) statements.push({ at: (t.appealedAt ?? t.createdAt).toISOString(), role: "author", text: t.appealText });
    }
    if (article) parties.push({ role: "author", name: await name(article.authorId), accountId: article.authorId });
    audit = await prisma.staffAuditLog.findMany({ where: { targetType: "ticket", targetId: ref.id }, orderBy: { createdAt: "asc" } });
  }
  return {
    ...m,
    parties,
    statements,
    evidence: [],
    history: [{ at: m.openedAt, step: "Opened on Lens." }, ...audit.map((a) => ({ at: a.createdAt.toISOString(), step: [a.action, a.summary].filter(Boolean).join(": ") }))],
    amountCents: null,
    currency: null,
  };
}

type DecisionRow = Prisma.LegalMatterDecisionGetPayload<object>;

const decisionData = (d: DecisionRow) => ({
  decisionId: d.decisionId,
  matterId: d.matterId,
  action: d.action,
  status: d.status,
  carriedOutAt: d.carriedOutAt?.toISOString() ?? null,
  matterStatus: d.matterStatus,
  refusal: (d.refusal as { code: string; reason: string } | null) ?? null,
  manualSteps: (d.manualSteps as string[]) ?? [],
});

/** Does what the decision says. An error means the source moved on meanwhile (an editor decided it first). */
async function carryOut(source: Source, id: string, action: string): Promise<{ ok: true; step: string; tell: string[] } | { error: string }> {
  if (source === "copyright") {
    if (action === "remove_content") {
      const r = await takedownArticle(id);
      return "error" in r ? r : { ok: true, step: `Article ${r.articleId} taken down.`, tell: [] };
    }
    const r = await dismissCopyrightReport(id);
    return "error" in r ? r : { ok: true, step: "Copyright claim dismissed.", tell: [] };
  }
  if (source === "counter") {
    const r = await decideTakedownAppeal(id, action === "restore_content" ? "reinstate" : "uphold");
    return "error" in r ? r : { ok: true, step: action === "restore_content" ? `Article ${r.articleId} put back.` : "Takedown upheld.", tell: [] };
  }
  const comment = await prisma.comment.findUnique({ where: { id }, select: { userId: true } });
  const [, flags] = await prisma.$transaction([
    action === "remove_content" ? prisma.comment.deleteMany({ where: { id } }) : prisma.comment.count({ where: { id } }),
    prisma.moderationFlag.updateMany({ where: { targetType: "comment", targetId: id, resolved: false }, data: { resolved: true } }),
  ]);
  if (flags.count === 0) return { error: "The reports were already handled." };
  return { ok: true, step: action === "remove_content" ? "Comment deleted." : "Reports dismissed: the comment stays.", tell: comment ? [comment.userId] : [] };
}

/** The accounts a decision's message goes to: the claimant and the author of a ticket. */
async function ticketParties(id: string): Promise<string[]> {
  const t = await prisma.disputeTicket.findUnique({ where: { id }, select: { userId: true, subject: true } });
  if (!t) return [];
  const a = await prisma.article.findUnique({ where: { id: articleIdFromSubject(t.subject) }, select: { authorId: true } });
  return [t.userId, ...(a ? [a.authorId] : [])];
}

/**
 * POST legal/matters/{id}/decision: carries out one decision, once. Returns the contract's data, "conflict" when the
 * decisionId was sent before for something else (400), or null when Lens does not know the matter (404).
 */
export async function decide(matterId: string, d: Decision): Promise<ReturnType<typeof decisionData> | "conflict" | null> {
  const before = await prisma.legalMatterDecision.findUnique({ where: { decisionId: d.decisionId } });
  if (before) return before.matterId === matterId && before.action === d.action ? decisionData(before) : "conflict";
  const m = await matterById(matterId);
  if (!m) return null;
  const ref = parseMatterId(matterId)!;

  const base = { decisionId: d.decisionId, matterId, action: d.action, amountCents: d.amountCents, reasons: d.reasons, messageToParties: d.messageToParties, decidedAt: d.decidedAt ? new Date(d.decidedAt) : null };
  let fields: { status: string; carriedOutAt: Date | null; matterStatus: string; refusal: object | null };
  let step: string | null = null;
  if (m.status === "closed") fields = { status: "refused", carriedOutAt: null, matterStatus: m.status, refusal: { code: "matter_closed", reason: "This matter is closed." } };
  else if (!m.actions.includes(d.action)) fields = { status: "refused", carriedOutAt: null, matterStatus: m.status, refusal: { code: "action_not_allowed", reason: `For this matter Lens can carry out: ${m.actions.join(", ")}.` } };
  else {
    const r = await carryOut(ref.source, ref.id, d.action);
    if ("error" in r) fields = { status: "refused", carriedOutAt: null, matterStatus: "closed", refusal: { code: "matter_closed", reason: `${r.error} It was decided on Lens first.` } };
    else {
      step = r.step;
      fields = { status: "carried_out", carriedOutAt: new Date(), matterStatus: "closed", refusal: null };
      if (d.messageToParties) {
        const people = [...new Set([...(ref.source === "comment" ? r.tell : await ticketParties(ref.id))])];
        await prisma.notification.createMany({ data: people.map((userId) => ({ userId, type: "legal", text: `A message from MYHitch Legal: ${d.messageToParties}`.slice(0, 2000) })) });
      }
    }
  }

  let row: DecisionRow;
  try {
    row = await prisma.legalMatterDecision.create({ data: { ...base, ...fields, refusal: fields.refusal ?? Prisma.JsonNull, manualSteps: [] } });
  } catch (e) {
    // the same decision sent twice at once: the other call kept it
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
    row = (await prisma.legalMatterDecision.findUnique({ where: { decisionId: d.decisionId } }))!;
  }
  await recordStaffAction(LEGAL_ACTOR, "nexboard.legal_decision", { type: ref.source === "comment" ? "comment" : "ticket", id: ref.id }, [
    `${m.kind} ${d.action}`,
    row.status === "refused" ? `refused: ${(row.refusal as { reason?: string } | null)?.reason ?? ""}` : step,
    d.reasons,
  ].filter(Boolean).join(" · "));
  return decisionData(row);
}
