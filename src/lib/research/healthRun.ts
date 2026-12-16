import "server-only";

import { randomBytes } from "node:crypto";

import type { Prisma } from "@/generated/prisma/client";

import { AI_DETECTOR_MIN_CHARS, copyleaksConfigured, detectAi, submitScan } from "@/lib/copyleaks";
import { prisma } from "@/lib/prisma";
import { refundAiUse, takeAiUse } from "@/lib/research/allowance";
import { AssistantError, RUBRIC, reviewPaper, type PaperReview } from "@/lib/research/assistant";
import { isCitationStyle, sanitizeRef, type StoredReference } from "@/lib/research/citations";
import {
  aiTextCheck,
  localChecks,
  orderChecks,
  originalityCheck,
  readinessCheck,
  readinessScore,
  titleOf,
  type HealthCheck,
  type ReferenceStatus,
} from "@/lib/research/health";
import { lookupDoi, mapLimit } from "@/lib/research/literature";
import { paperFor, parseFigures, parseSections, reportViewOf, type R, type ReportView } from "@/lib/research/papers";
import { htmlToText, type PaperDoc } from "@/lib/research/render";
import { templateById } from "@/lib/research/templates";

/**
 * Running a paper health report: Crossref checks of each DOI (and retractions), the local checks, the AI review
 * (claims, methods and statistics, mock peer review, rubric), and Copyleaks originality plus its AI-text signal.
 * Originality arrives later through the Copyleaks webhook (finishPaperOriginality). The student and their supervisors
 * see the same report.
 */

const DOI_RECHECK_MS = 7 * 24 * 3600_000;

function webhookBaseUrl(): string | null {
  const base = process.env.COPYLEAKS_WEBHOOK_BASE_URL || process.env.AUTH_URL;
  return base ? base.trim().replace(/\/api\/copyleaks.*$/i, "").replace(/\/+$/, "") : null;
}

/** The paper as plain text for the AI review and the scans: title, abstract, then each section. */
export function paperPlainText(doc: { title: string; abstract: string; sections: { heading: string; html: string }[] }): string {
  return [doc.title, doc.abstract ? `Abstract\n${doc.abstract}` : "", ...doc.sections.map((s) => `${s.heading}\n${htmlToText(s.html)}`)].filter((x) => x.trim()).join("\n\n");
}

async function loadDoc(paperId: string) {
  const p = await prisma.researchPaper.findUnique({
    where: { id: paperId },
    select: { title: true, abstract: true, keywords: true, sections: true, figures: true, citationStyle: true, paperType: true, references: { orderBy: { createdAt: "asc" } } },
  });
  if (!p) return null;
  const references: StoredReference[] = p.references.map((r) => ({ key: r.key, data: sanitizeRef(r.data) ?? { type: "article" as const, authors: [], title: r.key } }));
  const doc: PaperDoc = {
    title: p.title,
    abstract: p.abstract,
    keywords: p.keywords,
    sections: parseSections(p.sections),
    figures: parseFigures(p.figures),
    references,
    citationStyle: isCitationStyle(p.citationStyle) ? p.citationStyle : "apa",
  };
  return { doc, rows: p.references, template: templateById(p.paperType) };
}

/** Check each DOI with Crossref (results are kept for a week) and return every reference's status. */
async function checkReferences(rows: { id: string; key: string; data: Prisma.JsonValue; doiStatus: string | null; retracted: boolean; checkedAt: Date | null }[]): Promise<Map<string, ReferenceStatus>> {
  const status = new Map<string, ReferenceStatus>(rows.map((r) => [r.key, { doiStatus: r.doiStatus, retracted: r.retracted }]));
  const due = rows.filter((r) => {
    const doi = (r.data as { doi?: string } | null)?.doi;
    return doi && (!r.checkedAt || Date.now() - r.checkedAt.getTime() > DOI_RECHECK_MS || r.doiStatus === "error");
  });
  await mapLimit(due.slice(0, 150), 4, async (r) => {
    const found = await lookupDoi((r.data as { doi: string }).doi);
    status.set(r.key, { doiStatus: found.status, retracted: found.retracted });
    await prisma.paperReference.update({ where: { id: r.id }, data: { doiStatus: found.status, retracted: found.retracted, checkedAt: new Date() } });
  });
  return status;
}

const REC_NAMES: Record<string, string> = { accept: "Accept", minor_revisions: "Minor revisions", major_revisions: "Major revisions", reject: "Reject" };

/** The four AI checks from one review. */
export function aiReviewChecks(review: PaperReview): HealthCheck[] {
  const claims: HealthCheck = review.claims.length
    ? { id: "claims", title: titleOf("claims"), status: "warn", summary: `${review.claims.length} claim${review.claims.length === 1 ? " goes" : "s go"} further than the evidence shown.`, items: review.claims.map((c) => `"${c.claim}": ${c.issue}`) }
    : { id: "claims", title: titleOf("claims"), status: "pass", summary: "Claims are supported by citations or the paper's own data.", items: [] };
  const methods: HealthCheck = review.methods.length
    ? { id: "methods", title: titleOf("methods"), status: "warn", summary: `${review.methods.length} possible inconsistenc${review.methods.length === 1 ? "y" : "ies"} in the methods or statistics.`, items: review.methods.map((m) => `${m.where ? `${m.where}: ` : ""}${m.issue}`) }
    : { id: "methods", title: titleOf("methods"), status: "pass", summary: "No inconsistencies found in the methods or statistics.", items: [] };
  const s = review.peer.scores;
  const avg = (s.originality + s.method + s.evidence + s.clarity + s.contribution) / 5;
  const peer: HealthCheck = {
    id: "peer_review",
    title: titleOf("peer_review"),
    status: avg >= 3.6 ? "pass" : avg >= 2.6 ? "warn" : "fail",
    summary: `${REC_NAMES[review.peer.recommendation] ?? "Review"} · originality ${s.originality}/5, method ${s.method}/5, evidence ${s.evidence}/5, clarity ${s.clarity}/5, contribution ${s.contribution}/5. ${review.peer.summary}`,
    items: [...review.peer.strengths.map((x) => `Strength: ${x}`), ...review.peer.weaknesses.map((x) => `To improve: ${x}`)],
  };
  const poor = review.rubric.filter((c) => c.level === "poor").length;
  const fair = review.rubric.filter((c) => c.level === "fair").length;
  const rubric: HealthCheck = {
    id: "rubric",
    title: titleOf("rubric"),
    status: poor ? "fail" : fair ? "warn" : "pass",
    summary: poor ? `${poor} criterion${poor === 1 ? "" : "s"} rated poor.` : fair ? `${fair} criterion${fair === 1 ? "" : "s"} rated fair.` : "Good or excellent on every criterion.",
    items: review.rubric.map((c, i) => `${c.criterion || RUBRIC[i]}: ${c.level}. ${c.comment}`),
  };
  return [claims, methods, peer, rubric];
}

const unavailable = (id: "claims" | "methods" | "peer_review" | "rubric", why: string): HealthCheck => ({ id, title: titleOf(id), status: "info", summary: why, items: [] });

function finalise(checks: HealthCheck[]): { checks: HealthCheck[]; score: number } {
  const others = checks.filter((c) => c.id !== "readiness");
  const score = readinessScore(others);
  return { checks: orderChecks([...others, readinessCheck(score)]), score };
}

export async function runHealthReport(userId: string, paperId: string): Promise<R<{ report: ReportView }>> {
  const access = await paperFor(userId, paperId, "run_report");
  if (!access.ok) return access;
  const loaded = await loadDoc(paperId);
  if (!loaded) return { ok: false, error: "Paper not found." };
  const { doc, rows, template } = loaded;
  const text = paperPlainText(doc);
  if (text.split(/\s+/).length < 50) return { ok: false, error: "Write a little more first: the report needs at least 50 words." };

  const aiOn = Boolean(process.env.ANTHROPIC_API_KEY);
  const scanOn = copyleaksConfigured() && Boolean(webhookBaseUrl());
  if (aiOn || scanOn) {
    const take = await takeAiUse(userId, "health_report", paperId);
    if (!take.ok) return take;
  }

  const refStatus = await checkReferences(rows);
  const checks: HealthCheck[] = localChecks(doc, template, refStatus);

  let aiFailed = false;
  if (aiOn) {
    try {
      checks.push(...aiReviewChecks(await reviewPaper({ paperText: text, templateName: template.name })));
    } catch (err) {
      aiFailed = true;
      const why = err instanceof AssistantError ? err.message : "The AI review couldn't run right now.";
      checks.push(unavailable("claims", why), unavailable("methods", why), unavailable("peer_review", why), unavailable("rubric", why));
    }
  } else {
    const why = "The AI review isn't set up on this server.";
    checks.push(unavailable("claims", why), unavailable("methods", why), unavailable("peer_review", why), unavailable("rubric", why));
  }

  const secret = randomBytes(24).toString("hex");
  const scanText = text.slice(0, 200_000);
  const willScan = scanOn && scanText.length >= AI_DETECTOR_MIN_CHARS;
  checks.push(originalityCheck(willScan ? "pending" : "unavailable", null));

  let aiTextPercent: number | null = null;
  const report = await prisma.paperHealthReport.create({
    data: { paperId, runById: userId, score: 0, checks: [], originalityStatus: willScan ? "pending" : "unavailable", secret },
    select: { id: true },
  });
  if (willScan) {
    try {
      aiTextPercent = await detectAi({ scanId: `ai-${report.id}`, text: scanText.slice(0, 25_000) });
    } catch (err) {
      console.error("[health report] AI-text check failed", err);
    }
    try {
      await submitScan({ scanId: report.id, filename: "paper.txt", text: scanText, secret, webhookBaseUrl: webhookBaseUrl()! });
    } catch (err) {
      console.error("[health report] originality scan failed", err);
      const i = checks.findIndex((c) => c.id === "originality");
      checks[i] = originalityCheck("failed", null);
    }
  }
  checks.push(aiTextCheck(aiTextPercent));

  const { checks: ordered, score } = finalise(checks);
  const originalityStatus = ordered.find((c) => c.id === "originality")?.status === "pending" ? "pending" : willScan ? "failed" : "unavailable";
  const saved = await prisma.paperHealthReport.update({
    where: { id: report.id },
    data: { score, checks: ordered as unknown as Prisma.InputJsonValue, aiTextPercent, originalityStatus },
  });
  // Nothing the student pays for ran when the AI failed and no scan went out.
  if (aiFailed && !willScan) await refundAiUse(userId, "health_report");
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } });
  return { ok: true, report: reportViewOf(saved, me?.displayName ?? "") };
}

/** The Copyleaks webhook's result for a health report (null score with an error when the scan failed). */
export async function finishPaperOriginality(reportId: string, score: number | null): Promise<void> {
  const r = await prisma.paperHealthReport.findUnique({ where: { id: reportId }, select: { checks: true, originalityStatus: true } });
  if (!r || r.originalityStatus !== "pending") return;
  const checks = (Array.isArray(r.checks) ? (r.checks as unknown as HealthCheck[]) : []).filter((c) => c.id !== "originality");
  checks.push(originalityCheck(score === null ? "failed" : "done", score));
  const { checks: ordered, score: readiness } = finalise(checks);
  await prisma.paperHealthReport.update({
    where: { id: reportId },
    data: { checks: ordered as unknown as Prisma.InputJsonValue, score: readiness, originalityStatus: score === null ? "failed" : "done", originalityScore: score },
  });
}

/** For the webhook: the report's secret, or null when the id isn't a health report. */
export async function healthReportSecret(reportId: string): Promise<string | null> {
  const r = await prisma.paperHealthReport.findUnique({ where: { id: reportId }, select: { secret: true } });
  return r?.secret ?? null;
}

/** Past reports, newest first, for the report history. */
export async function reportHistory(userId: string, paperId: string): Promise<{ id: string; score: number; createdAt: string }[]> {
  const access = await paperFor(userId, paperId, "view");
  if (!access.ok || access.role === "peer") return [];
  const rows = await prisma.paperHealthReport.findMany({ where: { paperId }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, score: true, createdAt: true } });
  return rows.map((r) => ({ id: r.id, score: r.score, createdAt: r.createdAt.toISOString() }));
}
