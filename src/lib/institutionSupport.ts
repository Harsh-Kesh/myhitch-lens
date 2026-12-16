import "server-only";

import type { SupportTicketStatus } from "@/generated/prisma/client";

import { prisma } from "@/lib/prisma";
import { planLimits } from "@/lib/academicPlans";
import { institutionManagers, type Membership } from "@/lib/institutions";

/**
 * Plan rule 7, tier 1: in-app support tickets. Owners and admins open them in the Institution Console; MYHitch staff
 * answer and close them in NexBoard. Institution and Consortium plans get priority.
 */

export const TICKET_SUBJECT_MAX = 160;
export const TICKET_BODY_MAX = 5000;
/** Open tickets one institution may have at once: stops a flood. */
const MAX_OPEN = 20;

export interface TicketMessageView {
  id: string;
  fromMyhitch: boolean;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface TicketView {
  id: string;
  institutionId: string;
  institutionName: string;
  subject: string;
  priority: string;
  status: SupportTicketStatus;
  createdAt: string;
  updatedAt: string;
  messages: TicketMessageView[];
}

const TICKET_SELECT = {
  id: true,
  institutionId: true,
  subject: true,
  priority: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  institution: { select: { name: true } },
  messages: { orderBy: { createdAt: "asc" as const }, select: { id: true, fromMyhitch: true, authorName: true, body: true, createdAt: true } },
};

type TicketRow = {
  id: string;
  institutionId: string;
  subject: string;
  priority: string;
  status: SupportTicketStatus;
  createdAt: Date;
  updatedAt: Date;
  institution: { name: string };
  messages: { id: string; fromMyhitch: boolean; authorName: string; body: string; createdAt: Date }[];
};

function view(t: TicketRow): TicketView {
  return {
    id: t.id,
    institutionId: t.institutionId,
    institutionName: t.institution.name,
    subject: t.subject,
    priority: t.priority,
    status: t.status,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    messages: t.messages.map((m) => ({ ...m, createdAt: m.createdAt.toISOString() })),
  };
}

export async function ticketsFor(institutionId: string): Promise<TicketView[]> {
  const rows = await prisma.supportTicket.findMany({ where: { institutionId }, orderBy: { updatedAt: "desc" }, take: 100, select: TICKET_SELECT });
  return rows.map(view);
}

type Outcome<T = object> = ({ ok: true } & T) | { ok: false; error: string; status: number };

export async function openTicket(m: Membership, rawSubject: string, rawBody: string): Promise<Outcome<{ id: string }>> {
  const PLAN_LIMITS = await planLimits();
  const subject = rawSubject.replace(/\s+/g, " ").trim().slice(0, TICKET_SUBJECT_MAX);
  const body = rawBody.trim().slice(0, TICKET_BODY_MAX);
  if (subject.length < 4) return { ok: false, error: "Give the ticket a short subject.", status: 400 };
  if (body.length < 10) return { ok: false, error: "Describe what you need help with.", status: 400 };
  if ((await prisma.supportTicket.count({ where: { institutionId: m.institution.id, status: { not: "closed" } } })) >= MAX_OPEN) {
    return { ok: false, error: "You have many open tickets. Please add to an existing one.", status: 409 };
  }
  const user = await prisma.user.findUnique({ where: { id: m.userId }, select: { displayName: true } });
  const priority = PLAN_LIMITS[m.institution.plan].support === "account_manager" ? "priority" : "normal";
  const t = await prisma.supportTicket.create({
    data: {
      institutionId: m.institution.id,
      openedById: m.userId,
      subject,
      priority,
      messages: { create: { fromMyhitch: false, authorId: m.userId, authorName: user?.displayName ?? "Member", body } },
    },
    select: { id: true },
  });
  return { ok: true, id: t.id };
}

/** A member's reply. Reopens an answered or closed ticket. */
export async function replyAsMember(m: Membership, ticketId: string, rawBody: string): Promise<Outcome> {
  const body = rawBody.trim().slice(0, TICKET_BODY_MAX);
  if (body.length < 2) return { ok: false, error: "Write a reply.", status: 400 };
  const t = await prisma.supportTicket.findFirst({ where: { id: ticketId, institutionId: m.institution.id }, select: { id: true } });
  if (!t) return { ok: false, error: "Ticket not found.", status: 404 };
  const user = await prisma.user.findUnique({ where: { id: m.userId }, select: { displayName: true } });
  await prisma.$transaction([
    prisma.supportMessage.create({ data: { ticketId: t.id, fromMyhitch: false, authorId: m.userId, authorName: user?.displayName ?? "Member", body } }),
    prisma.supportTicket.update({ where: { id: t.id }, data: { status: "open" } }),
  ]);
  return { ok: true };
}

export async function closeAsMember(m: Membership, ticketId: string): Promise<Outcome> {
  const res = await prisma.supportTicket.updateMany({ where: { id: ticketId, institutionId: m.institution.id }, data: { status: "closed" } });
  return res.count ? { ok: true } : { ok: false, error: "Ticket not found.", status: 404 };
}

// ── NexBoard ───────────────────────────────────────────────────────────────────────────────────────────────────────

export async function ticketsForNexboard(status: SupportTicketStatus | null, institutionId: string | null): Promise<TicketView[]> {
  const rows = await prisma.supportTicket.findMany({
    where: { ...(status ? { status } : {}), ...(institutionId ? { institutionId } : {}) },
    orderBy: [{ priority: "desc" }, { updatedAt: "asc" }],
    take: 500,
    select: TICKET_SELECT,
  });
  return rows.map(view);
}

export async function ticketForNexboard(id: string): Promise<TicketView | null> {
  const t = await prisma.supportTicket.findUnique({ where: { id }, select: TICKET_SELECT });
  return t ? view(t) : null;
}

/** MYHitch staff answer (status "answered"), or close it (with an optional last message). The owners and admins are told. */
export async function answerFromNexboard(
  id: string,
  input: { message: string | null; staffName: string; close: boolean },
): Promise<Outcome<{ ticket: TicketView }>> {
  const t = await prisma.supportTicket.findUnique({ where: { id }, select: { id: true, subject: true, institutionId: true } });
  if (!t) return { ok: false, error: "Ticket not found.", status: 404 };
  await prisma.$transaction([
    ...(input.message ? [prisma.supportMessage.create({ data: { ticketId: id, fromMyhitch: true, authorName: input.staffName, body: input.message } })] : []),
    prisma.supportTicket.update({ where: { id }, data: { status: input.close ? "closed" : "answered" } }),
  ]);
  const managers = await institutionManagers(t.institutionId);
  if (managers.length) {
    await prisma.notification.createMany({
      data: managers.map((userId) => ({
        userId,
        type: "system",
        text: input.close ? `MYHitch closed your support ticket “${t.subject}”.` : `MYHitch replied to your support ticket “${t.subject}”.`,
      })),
    });
  }
  return { ok: true, ticket: (await ticketForNexboard(id))! };
}
