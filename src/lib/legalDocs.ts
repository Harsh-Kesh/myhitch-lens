import "server-only";

import { Prisma } from "@/generated/prisma/client";

import { prisma } from "@/lib/prisma";
import { appBaseUrl } from "@/lib/stripe";
import { AUTHOR_TERMS_SECTIONS, AUTHOR_TERMS_VERSION } from "@/lib/authorTerms";
import { documentsOf, handTyped, liveByType, liveFor, pagePath, placeOf, renderMarkdown, sha256, shownHere, statusOf, type DocRefusal, type DocRow, type Place } from "@/lib/legalDocRules";

/**
 * The legal documents NexBoard sends (LegalDocumentVersion) and who accepted them (LegalAcceptance). The rules are in
 * legalDocRules.ts; this file reads and writes the rows.
 */

const HARD_CAP = 500;
const pageUrl = (type: string) => appBaseUrl().replace(/\/$/, "") + pagePath(type);
const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** Every version without its text. */
const allVersions = () => prisma.legalDocumentVersion.findMany({ omit: { body: true }, orderBy: [{ documentId: "asc" }, { version: "asc" }] });

/** POST legal/documents: stores one version (once; a version never changes) and says what Lens does with it. */
export async function storeDocument(row: DocRow): Promise<{ data: Record<string, unknown> } | { sendIdTaken: true }> {
  const head = { sendId: row.sendId, documentId: row.documentId, version: row.version };
  const refused = (refusal: DocRefusal) => ({ data: { ...head, status: "refused", pageUrl: null, refusal } });
  const bySend = await prisma.legalDocumentVersion.findUnique({ where: { sendId: row.sendId }, omit: { body: true } });
  if (bySend && (bySend.documentId !== row.documentId || bySend.version !== row.version)) return { sendIdTaken: true };
  const kept = await prisma.legalDocumentVersion.findUnique({ where: { documentId_version: { documentId: row.documentId, version: row.version } }, omit: { body: true } });
  if (kept && kept.sha256 !== row.sha256) return refused({ code: "version_exists", reason: `Version ${row.version} of this document is already here with different text. Send it as a new version.` });
  if (!kept) {
    try {
      await prisma.legalDocumentVersion.create({ data: row });
    } catch (e) {
      // sent twice at once: the other call stored it
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
    }
  }
  const rows = await prisma.legalDocumentVersion.findMany({ where: { documentId: row.documentId }, omit: { body: true } });
  const status = statusOf(row, rows);
  return { data: { ...head, status, pageUrl: shownHere(row) ? pageUrl(row.type) : null, refusal: null } };
}

/** GET legal/documents (legal_documents_v1). */
export async function listDocuments() {
  const docs = documentsOf(await allVersions()).slice(0, HARD_CAP);
  const liveTypes = new Set(docs.flatMap((d) => (d.live ? [d.live.type] : [])));
  return {
    documents: docs.map((d) => {
      const shown = d.live ?? d.latest;
      return {
        documentId: shown.documentId,
        platform: shown.platform,
        type: shown.type,
        title: shown.title,
        country: shown.country,
        language: shown.language,
        versions: d.versions.map((v) => ({ version: v.version, sha256: v.sha256, effectiveFrom: v.effectiveFrom.toISOString(), receivedAt: v.receivedAt.toISOString() })),
        liveVersion: d.live?.version ?? null,
        liveSha256: d.live?.sha256 ?? null,
        scheduledVersion: d.next?.version ?? null,
        pageUrl: shownHere(shown) ? pageUrl(shown.type) : null,
      };
    }),
    handTyped: handTyped(liveTypes),
  };
}

/** For the public /legal page: each live document without its text, and the pages still showing typed legal text. */
export async function legalIndex() {
  const live = liveByType(await allVersions()).sort((a, b) => a.title.localeCompare(b.title));
  return { live, handTyped: handTyped(new Set(live.map((v) => v.type))) };
}

/** The live document of a type, with its text, for Lens's legal pages and the submit screen; null when none is live. */
export async function liveDocument(type: string) {
  const v = liveFor(await prisma.legalDocumentVersion.findMany({ where: { type }, omit: { body: true } }), type);
  return v ? prisma.legalDocumentVersion.findUnique({ where: { documentId_version: { documentId: v.documentId, version: v.version } } }) : null;
}

/** True for a version that takes effect later (shown from the link in the notice users are emailed). */
export const appliesLater = (v: { effectiveFrom: Date }) => v.effectiveFrom.getTime() > Date.now();

/** One version of a type's document shown here (Lens's own before the group's), with its text; null when there is none. */
export async function documentVersion(type: string, version: number) {
  const rows = (await prisma.legalDocumentVersion.findMany({ where: { type, version } })).filter(shownHere);
  return rows.find((r) => r.platform === "lens") ?? rows[0] ?? null;
}

/**
 * The terms an author accepts on submitting: NexBoard's live creator_agreement for Lens when there is one, else the
 * draft typed into authorTerms.ts. `token` is what the submit screen sends back, so an author can only accept the text
 * they were shown. `accept` is what is recorded in LegalAcceptance ("typed:..." for the typed text, not sent to NexBoard).
 */
export async function authorTermsNow() {
  const doc = await liveDocument("creator_agreement").catch(() => null);
  if (doc) return { token: `nexboard:${doc.documentId}:${doc.version}`, title: doc.title, html: renderMarkdown(doc.body), accept: { documentId: doc.documentId, version: doc.version, sha256: doc.sha256 } };
  return { token: AUTHOR_TERMS_VERSION, title: null, html: null, accept: { documentId: `typed:author_terms:${AUTHOR_TERMS_VERSION}`, version: 0, sha256: sha256(JSON.stringify(AUTHOR_TERMS_SECTIONS)) } };
}

/** The live documents accepted at [place] that need accepting, without their text. */
export async function liveToAccept(place: Place) {
  return documentsOf(await allVersions()).flatMap((d) => (d.live && d.live.acceptance !== "none" && placeOf(d.live.type) === place ? [d.live] : []));
}

/** Records that [userId] accepted each of [docs] at [place]. Twice is once. Never fails the step it is part of. */
export async function recordAcceptances(userId: string, docs: { documentId: string; version: number; sha256: string }[], place: Place) {
  if (!docs.length) return;
  try {
    await prisma.legalAcceptance.createMany({ data: docs.map((d) => ({ userId, documentId: d.documentId, version: d.version, sha256: d.sha256, place })), skipDuplicates: true });
  } catch (e) {
    console.error("[legal] acceptance could not be recorded", place, e instanceof Error ? e.message : e);
  }
}

/**
 * GET legal/acceptances (legal_acceptances_v1): per version that has started and needs accepting, how many accounts
 * accepted it and, for the live one, how many still have to. In scope: every account ("everyone_at_next_sign_in") or
 * those created since it started ("new_users"); for a document accepted on submission, only accounts with an article.
 */
export async function acceptanceCounts() {
  const now = Date.now();
  const docs = documentsOf(await allVersions(), now);
  const items = [];
  for (const d of docs) {
    for (const v of d.versions) {
      if (v.acceptance === "none" || !shownHere(v) || v.effectiveFrom.getTime() > now) continue;
      const [agg] = await prisma.$queryRaw<{ accepted: bigint; last: Date | null }[]>`
        select count(*) as accepted, max("acceptedAt") as last from "LegalAcceptance" where "documentId" = ${v.documentId} and "version" = ${v.version}`;
      let pending = BigInt(0);
      if (d.live?.version === v.version) {
        const since = v.acceptance === "everyone_at_next_sign_in" ? new Date(0) : v.effectiveFrom;
        const authorsOnly = placeOf(v.type) === "submission";
        const [p] = await prisma.$queryRaw<{ n: bigint }[]>`
          select count(*) as n from "User" u
          where u."createdAt" >= ${since}
            and (${!authorsOnly} or exists (select 1 from "Article" a where a."authorId" = u.id))
            and not exists (select 1 from "LegalAcceptance" l where l."userId" = u.id and l."documentId" = ${v.documentId} and l."version" = ${v.version})`;
        pending = p.n;
      }
      const accepted = Number(agg.accepted);
      items.push({ documentId: v.documentId, version: v.version, accountsInScope: accepted + Number(pending), accepted, pending: Number(pending), lastAcceptedAt: iso(agg.last) });
    }
  }
  return { items };
}
