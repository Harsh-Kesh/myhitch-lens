import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { BUILTIN_TEMPLATES, isTemplateId } from "@/lib/articleTemplates";
import {
  canonicalJson,
  parseTemplateDocument,
  pickerTemplateOf,
  templateViewOf,
  type PickerTemplate,
  type TemplateDocument,
  type TemplateView,
} from "@/lib/templateDocument";

/**
 * Article templates (contract 13zz11, Part 1). MYHitch NexBoard designs and signs templates off and sends them to
 * POST /api/nexboard/templates; Lens keeps every version it receives and never deletes one.
 *
 * TEMPLATES_FROM_NEXBOARD switches the picker: while it is not "on", writers pick from the built-in version 1
 * documents in articleTemplates.ts and what NexBoard sends is only stored; when it is "on", writers pick only from
 * NexBoard's live templates, each at its newest version, with no fallback.
 *
 * An article keeps the template version it started with for good. An empty Article.templateVersion with a template
 * set means version 1.
 */

export function templatesFromNexboard(): boolean {
  return process.env.TEMPLATES_FROM_NEXBOARD === "on";
}

/** The document stored for one version, or null when it is missing or no longer passes the rules. */
function docOf(raw: Prisma.JsonValue): TemplateDocument | null {
  const parsed = parseTemplateDocument(raw);
  return parsed.ok ? parsed.value : null;
}

/** NexBoard's live templates, each at its newest version. */
async function liveNexboardTemplates(): Promise<TemplateDocument[]> {
  const rows = await prisma.articleTemplate.findMany({
    where: { status: "live" },
    orderBy: { createdAt: "asc" },
    select: { versions: { orderBy: { version: "desc" }, take: 1, select: { document: true } } },
  });
  return rows.map((r) => (r.versions[0] ? docOf(r.versions[0].document) : null)).filter((d): d is TemplateDocument => d !== null);
}

/** The templates the picker offers right now, each at the version a new article would get. */
export async function pickerTemplates(): Promise<TemplateDocument[]> {
  if (!templatesFromNexboard()) return Object.values(BUILTIN_TEMPLATES);
  return liveNexboardTemplates();
}

export async function pickerList(): Promise<PickerTemplate[]> {
  return (await pickerTemplates()).map(pickerTemplateOf);
}

/** A template a new article may start from (live, at its newest version), or null. */
export async function pickableTemplate(id: string): Promise<TemplateDocument | null> {
  return (await pickerTemplates()).find((t) => t.id === id) ?? null;
}

/** One version of a template: what NexBoard sent, else the built-in version 1. Null when Lens holds neither. */
export async function templateDocument(id: string, version: number | null | undefined): Promise<TemplateDocument | null> {
  const v = version ?? 1;
  const row = await prisma.articleTemplateVersion.findUnique({
    where: { templateId_version: { templateId: id, version: v } },
    select: { document: true },
  });
  const stored = row ? docOf(row.document) : null;
  if (stored) return stored;
  return v === 1 && isTemplateId(id) ? BUILTIN_TEMPLATES[id] : null;
}

/** What the reading page needs to show an article in its own template version's look; null for a magazine article. */
export async function templateViewFor(template: string | null | undefined, version: number | null | undefined): Promise<TemplateView | null> {
  if (!template) return null;
  const doc = await templateDocument(template, version);
  return doc ? templateViewOf(doc) : null;
}

/** The same for many articles at once, read once per distinct template version. Keyed "id@version". */
export async function templateViewsFor(articles: { template: string | null; templateVersion: number | null }[]): Promise<Map<string, TemplateView>> {
  const keys = new Map<string, { id: string; version: number }>();
  for (const a of articles) if (a.template) keys.set(viewKey(a.template, a.templateVersion), { id: a.template, version: a.templateVersion ?? 1 });
  const out = new Map<string, TemplateView>();
  await Promise.all(
    [...keys].map(async ([key, { id, version }]) => {
      const doc = await templateDocument(id, version);
      if (doc) out.set(key, templateViewOf(doc));
    }),
  );
  return out;
}

export const viewKey = (template: string, version: number | null | undefined) => `${template}@${version ?? 1}`;

// ---------------------------------------------------------------------------------------------------------------
// What NexBoard sends and reads
// ---------------------------------------------------------------------------------------------------------------

export type ReceiveResult =
  | { status: 201; body: { ok: true; id: string; version: number } }
  | { status: 200; body: { ok: true; id: string; version: number; already: true } }
  | { status: 409; body: { error: string } };

const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

/**
 * Stores one checked template document. A new id, or a version above every one held, is stored (201): a new template
 * starts live, and a new version of a held one keeps its status, so a template NexBoard retired stays off the picker until
 * it is put back on purpose (setTemplateStatus), and a live one moves to the new version. The same id and version with the same JSON is a repeat (200). The same
 * version with different JSON, or a version below the newest held, is refused (409).
 */
export async function receiveTemplate(doc: TemplateDocument): Promise<ReceiveResult> {
  const json = canonicalJson(doc);
  const compare = async (): Promise<ReceiveResult | null> => {
    const held = await prisma.articleTemplateVersion.findUnique({
      where: { templateId_version: { templateId: doc.id, version: doc.version } },
      select: { document: true },
    });
    if (!held) return null;
    if (canonicalJson(held.document) === json) return { status: 200, body: { ok: true, id: doc.id, version: doc.version, already: true } };
    return { status: 409, body: { error: `Version ${doc.version} of ${doc.id} is already held with different content.` } };
  };

  const repeat = await compare();
  if (repeat) return repeat;

  const newest = await prisma.articleTemplateVersion.findFirst({
    where: { templateId: doc.id },
    orderBy: { version: "desc" },
    select: { version: true },
  });
  if (newest && newest.version > doc.version)
    return { status: 409, body: { error: `Version ${doc.version} of ${doc.id} is below the newest version held (${newest.version}).` } };

  try {
    await prisma.$transaction([
      prisma.articleTemplate.upsert({ where: { id: doc.id }, create: { id: doc.id, status: "live" }, update: {} }),
      prisma.articleTemplateVersion.create({ data: { templateId: doc.id, version: doc.version, document: JSON.parse(json) } }),
    ]);
  } catch (e) {
    // the same version arriving twice at once (a retry after a timeout): answer as for a repeat
    if (isUniqueViolation(e)) {
      const after = await compare();
      if (after) return after;
    }
    throw e;
  }
  return { status: 201, body: { ok: true, id: doc.id, version: doc.version } };
}

/** Takes a template off the picker or puts it back. Null for an unknown id. */
export async function setTemplateStatus(id: string, status: "live" | "retired"): Promise<{ ok: true; id: string; status: "live" | "retired" } | null> {
  const found = await prisma.articleTemplate.findUnique({ where: { id }, select: { status: true } });
  if (!found) return null;
  if (found.status !== status) await prisma.articleTemplate.update({ where: { id }, data: { status } });
  return { ok: true, id, status };
}

export interface NexboardTemplateRow {
  id: string;
  status: "live" | "retired";
  versions: number[];
  newest: number;
  /** Articles of any status using each version, keyed by version number. */
  articles: Record<string, number>;
}

/** Every template Lens holds from NexBoard, with the versions held and how many articles use each. */
export async function templatesForNexboard(): Promise<NexboardTemplateRow[]> {
  const [templates, counts] = await Promise.all([
    prisma.articleTemplate.findMany({
      orderBy: { createdAt: "asc" },
      select: { id: true, status: true, versions: { orderBy: { version: "asc" }, select: { version: true } } },
    }),
    prisma.article.groupBy({ by: ["template", "templateVersion"], where: { template: { not: null } }, _count: { _all: true } }),
  ]);
  return templates.map((t) => {
    const versions = t.versions.map((v) => v.version);
    const articles: Record<string, number> = {};
    for (const v of versions) articles[String(v)] = 0;
    for (const c of counts) {
      if (c.template !== t.id) continue;
      const v = String(c.templateVersion ?? 1); // an empty version means 1
      articles[v] = (articles[v] ?? 0) + c._count._all;
    }
    return { id: t.id, status: t.status, versions, newest: versions[versions.length - 1] ?? 0, articles };
  });
}
