import "server-only";

import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { NOT_REJECTED } from "@/lib/nexboardFilter";
import { crossrefDepositXml, doiFor, isDoiPrefix, type ScholarlyArticle } from "@/lib/scholarly";

/**
 * Lens Academic phase 5 on the server: the article records repositories harvest (OAI-PMH, repository export) and DOI
 * registration with Crossref. DOIs need MYHitch's Crossref membership: CROSSREF_DOI_PREFIX, CROSSREF_LOGIN,
 * CROSSREF_PASSWORD and CROSSREF_DEPOSITOR_EMAIL (CROSSREF_API_URL=https://test.crossref.org for testing).
 */

const siteUrl = () => (process.env.AUTH_URL ?? "https://lens.myhitch.com.au").replace(/\/+$/, "");
export const articleUrl = (slug: string) => `${siteUrl()}/article?id=${encodeURIComponent(slug)}`;

const SELECT = {
  id: true,
  slug: true,
  title: true,
  summary: true,
  contentType: true,
  language: true,
  license: true,
  publishedAt: true,
  updatedAt: true,
  doi: true,
  author: { select: { displayName: true, profile: { select: { orcidId: true } } } },
  institution: { select: { name: true, slug: true } },
  department: { select: { name: true } },
  tags: { select: { tag: { select: { name: true } } } },
} satisfies Prisma.ArticleSelect;

type Row = Prisma.ArticleGetPayload<{ select: typeof SELECT }>;

function toScholarly(r: Row): ScholarlyArticle {
  return {
    id: r.id,
    slug: r.slug,
    title: r.title,
    summary: r.summary,
    author: { name: r.author.displayName, orcid: r.author.profile?.orcidId ?? null },
    institution: r.institution,
    department: r.department?.name ?? null,
    contentType: r.contentType,
    language: r.language,
    license: r.license,
    publishedAt: r.publishedAt ?? r.updatedAt,
    updatedAt: r.updatedAt,
    url: articleUrl(r.slug),
    doi: r.doi,
    tags: r.tags.map((t) => t.tag.name),
  };
}

/** Published academic articles. `publicOnly` leaves out the ones their university keeps to the Lens Academic feed. */
export async function scholarlyArticles(opts: {
  institutionSlug?: string | null;
  institutionId?: string | null;
  publicOnly: boolean;
  from?: Date | null;
  until?: Date | null;
  skip?: number;
  take: number;
  ids?: string[];
}): Promise<{ items: ScholarlyArticle[]; total: number }> {
  const where: Prisma.ArticleWhereInput = {
    status: "published",
    institutionId: opts.institutionId ?? { not: null },
    ...NOT_REJECTED,
    ...(opts.publicOnly ? { academicOnly: false } : {}),
    ...(opts.institutionSlug ? { institution: { slug: opts.institutionSlug } } : {}),
    ...(opts.from || opts.until ? { updatedAt: { ...(opts.from ? { gte: opts.from } : {}), ...(opts.until ? { lte: opts.until } : {}) } } : {}),
    ...(opts.ids ? { id: { in: opts.ids } } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.article.findMany({ where, orderBy: [{ updatedAt: "asc" }, { id: "asc" }], skip: opts.skip ?? 0, take: opts.take, select: SELECT }),
    prisma.article.count({ where }),
  ]);
  return { items: rows.map(toScholarly), total };
}

// ── DOIs ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export function crossrefConfigured(): boolean {
  const e = process.env;
  return !!(e.CROSSREF_DOI_PREFIX && isDoiPrefix(e.CROSSREF_DOI_PREFIX) && e.CROSSREF_LOGIN && e.CROSSREF_PASSWORD && e.CROSSREF_DEPOSITOR_EMAIL);
}

export type DoiOutcome =
  | { ok: true; doi: string; deposited: boolean; xml: string }
  | { ok: false; status: number; error: string; xml?: string };

/**
 * Builds the Crossref deposit for a published academic article and, with `deposit` and Crossref set up, sends it.
 * The DOI is saved on the article once Crossref accepts the upload (registration itself completes at Crossref
 * shortly after). Without Crossref set up, answers 501 with the XML it would send, so it can be checked.
 */
export async function registerDoi(articleId: string, deposit: boolean): Promise<DoiOutcome> {
  const row = await prisma.article.findFirst({ where: { id: articleId, status: "published", institutionId: { not: null } }, select: SELECT });
  if (!row) return { ok: false, status: 404, error: "No published Lens Academic article with that id." };
  const prefix = process.env.CROSSREF_DOI_PREFIX && isDoiPrefix(process.env.CROSSREF_DOI_PREFIX) ? process.env.CROSSREF_DOI_PREFIX : "10.5555";
  const doi = row.doi ?? doiFor(prefix, row.id);
  const xml = crossrefDepositXml(toScholarly(row), {
    doi,
    batchId: `lens-${row.id}-${Date.now()}`,
    depositor: { name: "MYHitch Lens", email: process.env.CROSSREF_DEPOSITOR_EMAIL ?? "doi@myhitch.com.au" },
    registrant: "MYHitch",
    now: new Date(),
  });
  if (!deposit) return { ok: true, doi, deposited: false, xml };
  if (!crossrefConfigured()) return { ok: false, status: 501, error: "Crossref isn't set up on Lens yet (CROSSREF_* settings).", xml };

  const form = new FormData();
  form.set("operation", "doMDUpload");
  form.set("login_id", process.env.CROSSREF_LOGIN!);
  form.set("login_passwd", process.env.CROSSREF_PASSWORD!);
  form.set("fname", new Blob([xml], { type: "application/xml" }), `lens-${row.id}.xml`);
  const base = (process.env.CROSSREF_API_URL || "https://doi.crossref.org").replace(/\/+$/, "");
  const res = await fetch(`${base}/servlet/deposit`, { method: "POST", body: form, signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!res || !res.ok) return { ok: false, status: 502, error: `Crossref did not accept the deposit${res ? ` (HTTP ${res.status})` : ""}.`, xml };
  await prisma.article.update({ where: { id: row.id }, data: { doi, doiDepositedAt: new Date() } });
  return { ok: true, doi, deposited: true, xml };
}
