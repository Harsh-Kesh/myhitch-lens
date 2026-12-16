import "server-only";

import { Prisma } from "@/generated/prisma/client";

import { prisma } from "@/lib/prisma";
import { slugify } from "@/lib/institutionRules";

/**
 * Lens Academic phase 5: consortiums. A group of universities that buy Lens Academic together. MYHitch sets them up
 * from NexBoard and attaches institutions; each member institution's owners and admins see the shared report in
 * their console. The report holds only counts per institution, never people.
 */

export type ConsortiumInput = { name: string; slug: string | null };

export function parseConsortiumInput(raw: unknown): { ok: true; value: ConsortiumInput } | { ok: false; problems: string[] } {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const problems: string[] = [];
  const name = typeof b.name === "string" ? b.name.trim() : "";
  if (name.length < 2 || name.length > 120) problems.push("name must be 2 to 120 characters.");
  let slug: string | null = null;
  if (b.slug !== undefined && b.slug !== null) {
    if (typeof b.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(b.slug) || b.slug.length > 60) problems.push("slug must be lowercase letters, numbers and dashes.");
    else slug = b.slug;
  }
  return problems.length ? { ok: false, problems } : { ok: true, value: { name, slug } };
}

async function freeSlug(base: string): Promise<string> {
  const root = base || "consortium";
  for (let i = 0; i < 50; i++) {
    const s = i === 0 ? root : `${root}-${i + 1}`;
    if (!(await prisma.consortium.findUnique({ where: { slug: s }, select: { id: true } }))) return s;
  }
  return `${root}-${Date.now().toString(36)}`;
}

export type ConsortiumOutcome = { ok: true; id: string } | { ok: false; status: number; error: string };

export async function createConsortium(input: ConsortiumInput): Promise<ConsortiumOutcome> {
  if (input.slug && (await prisma.consortium.findUnique({ where: { slug: input.slug }, select: { id: true } })))
    return { ok: false, status: 409, error: "That slug is taken." };
  const slug = input.slug ?? (await freeSlug(slugify(input.name)));
  try {
    const c = await prisma.consortium.create({ data: { name: input.name, slug }, select: { id: true } });
    return { ok: true, id: c.id };
  } catch (e) {
    // Two creates with the same slug at once: the unique index lets one through, the other gets a clear 409.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: false, status: 409, error: "That slug is taken." };
    throw e;
  }
}

export async function renameConsortium(id: string, name: string): Promise<ConsortiumOutcome> {
  const n = name.trim();
  if (n.length < 2 || n.length > 120) return { ok: false, status: 400, error: "name must be 2 to 120 characters." };
  const r = await prisma.consortium.updateMany({ where: { id }, data: { name: n } });
  return r.count ? { ok: true, id } : { ok: false, status: 404, error: "No such consortium." };
}

/** Deletes the consortium; its institutions stay, just no longer grouped. */
export async function deleteConsortium(id: string): Promise<ConsortiumOutcome> {
  const r = await prisma.consortium.deleteMany({ where: { id } });
  return r.count ? { ok: true, id } : { ok: false, status: 404, error: "No such consortium." };
}

export async function attachInstitution(consortiumId: string, institutionId: string): Promise<ConsortiumOutcome> {
  const [c, inst] = await Promise.all([
    prisma.consortium.findUnique({ where: { id: consortiumId }, select: { id: true } }),
    prisma.institution.findUnique({ where: { id: institutionId }, select: { id: true, consortiumId: true } }),
  ]);
  if (!c) return { ok: false, status: 404, error: "No such consortium." };
  if (!inst) return { ok: false, status: 404, error: "No such institution." };
  if (inst.consortiumId && inst.consortiumId !== consortiumId) return { ok: false, status: 409, error: "That institution belongs to another consortium. Detach it first." };
  await prisma.institution.update({ where: { id: institutionId }, data: { consortiumId } });
  return { ok: true, id: consortiumId };
}

export async function detachInstitution(consortiumId: string, institutionId: string): Promise<ConsortiumOutcome> {
  const r = await prisma.institution.updateMany({ where: { id: institutionId, consortiumId }, data: { consortiumId: null } });
  return r.count ? { ok: true, id: consortiumId } : { ok: false, status: 404, error: "That institution isn't in this consortium." };
}

export async function listConsortiums() {
  const rows = await prisma.consortium.findMany({
    orderBy: { name: "asc" },
    select: { id: true, slug: true, name: true, createdAt: true, _count: { select: { institutions: true } } },
  });
  return rows.map((r) => ({ id: r.id, slug: r.slug, name: r.name, createdAt: r.createdAt.toISOString(), institutions: r._count.institutions }));
}

export interface ConsortiumReportRow {
  id: string;
  name: string;
  slug: string;
  status: string;
  plan: string;
  members: number;
  published: number;
  inReview: number;
  reads: number;
  likes: number;
  industryContacts: number;
}

export interface ConsortiumReport {
  id: string;
  slug: string;
  name: string;
  institutions: ConsortiumReportRow[];
  totals: Omit<ConsortiumReportRow, "id" | "name" | "slug" | "status" | "plan"> & { institutions: number };
}

/** Counts per member institution, plus totals. Null when there is no such consortium. */
export async function consortiumReport(consortiumId: string): Promise<ConsortiumReport | null> {
  const c = await prisma.consortium.findUnique({
    where: { id: consortiumId },
    select: { id: true, slug: true, name: true, institutions: { orderBy: { name: "asc" }, select: { id: true, name: true, slug: true, status: true, plan: true } } },
  });
  if (!c) return null;
  const ids = c.institutions.map((i) => i.id);
  const [members, published, inReview, contacts] = ids.length
    ? await Promise.all([
        prisma.institutionMember.groupBy({ by: ["institutionId"], where: { institutionId: { in: ids }, removedAt: null }, _count: { _all: true } }),
        prisma.article.groupBy({
          by: ["institutionId"],
          where: { institutionId: { in: ids }, status: "published" },
          _count: { _all: true },
          _sum: { viewsCount: true, likesCount: true },
        }),
        prisma.article.groupBy({ by: ["institutionId"], where: { institutionId: { in: ids }, status: { in: ["institution_review", "in_review"] } }, _count: { _all: true } }),
        prisma.researchContact.groupBy({ by: ["institutionId"], where: { institutionId: { in: ids } }, _count: { _all: true } }),
      ])
    : [[], [], [], []];
  const m = new Map(members.map((r) => [r.institutionId, r._count._all]));
  const p = new Map(published.map((r) => [r.institutionId, r]));
  const q = new Map(inReview.map((r) => [r.institutionId, r._count._all]));
  const k = new Map(contacts.map((r) => [r.institutionId, r._count._all]));
  const rows: ConsortiumReportRow[] = c.institutions.map((i) => ({
    id: i.id,
    name: i.name,
    slug: i.slug,
    status: i.status,
    plan: i.plan,
    members: m.get(i.id) ?? 0,
    published: p.get(i.id)?._count._all ?? 0,
    inReview: q.get(i.id) ?? 0,
    reads: p.get(i.id)?._sum.viewsCount ?? 0,
    likes: p.get(i.id)?._sum.likesCount ?? 0,
    industryContacts: k.get(i.id) ?? 0,
  }));
  const sum = (key: "members" | "published" | "inReview" | "reads" | "likes" | "industryContacts") => rows.reduce((a, r) => a + r[key], 0);
  return {
    id: c.id,
    slug: c.slug,
    name: c.name,
    institutions: rows,
    totals: {
      institutions: rows.length,
      members: sum("members"),
      published: sum("published"),
      inReview: sum("inReview"),
      reads: sum("reads"),
      likes: sum("likes"),
      industryContacts: sum("industryContacts"),
    },
  };
}
