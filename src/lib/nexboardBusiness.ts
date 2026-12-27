import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import type { BusinessPageStatus } from "@/generated/prisma/client";

import { monthLabel, readPages, reviewPage } from "@/lib/businessMagazine";
import { BLOCK_LABELS, newBlock, TEMPLATES, DESIGN_VERSION, DEFAULT_THEME, type BlockType, type PageDesign } from "@/lib/businessPageDesign";
import { pagePlainText, pageTextFields } from "@/lib/businessPageText";
import { getOrgSeatCapacity } from "@/lib/entitlements";
import { prisma } from "@/lib/prisma";

/**
 * MYHitch NexBoard's approval of Lens Business magazine pages (NexBoard plan 13zz71). With NEXBOARD_BUSINESS_GATE on,
 * Lens's editors no longer approve the pages a company sends: each sent page waits ("submitted") until NexBoard's
 * decision reaches it through POST /api/nexboard/business-pages/{id}/review. Releasing the issue stays on Lens.
 */
export function businessGateOn(): boolean {
  return process.env.NEXBOARD_BUSINESS_GATE === "on";
}

export const BUSINESS_PAGE_STATUSES = ["submitted", "changes_requested", "approved"] as const;

/** A fingerprint of the stored design: NexBoard sends it back with its decision, so a decision on an older version is refused. */
export const designFingerprint = (design: unknown) => createHash("sha256").update(JSON.stringify(design ?? null)).digest("hex");

/** The words every template and every new block start with: a field still holding one was not filled in. */
function sampleTexts(orgName: string): Set<string> {
  const pages: PageDesign[] = [
    ...TEMPLATES.map((t) => t.build(orgName)),
    { version: DESIGN_VERSION, theme: { ...DEFAULT_THEME }, blocks: (Object.keys(BLOCK_LABELS) as BlockType[]).map((t) => newBlock(t)) } as PageDesign,
  ];
  return new Set(pages.flatMap((p) => pageTextFields(p).map((f) => f.text.trim())).filter((t) => t.length >= 12));
}

const LINK_RE = /https?:\/\/[^\s"'<>)\]]+/g;

/** What NexBoard reads for one company's pages in one issue (contract lens_business_pages_v1). */
export async function businessPagesForNexboard(status: BusinessPageStatus | null) {
  const rows = await prisma.businessMagazinePage.findMany({
    where: status ? { status } : { status: { not: "draft" } },
    orderBy: [{ submittedAt: "desc" }, { updatedAt: "desc" }],
    take: 500,
    select: {
      id: true,
      orgId: true,
      status: true,
      design: true,
      reviewNote: true,
      submittedAt: true,
      reviewedAt: true,
      updatedAt: true,
      org: { select: { name: true } },
      issue: { select: { month: true, releasedAt: true } },
    },
  });
  const plans = new Map<string, boolean>();
  for (const id of new Set(rows.map((r) => r.orgId))) plans.set(id, (await getOrgSeatCapacity(id)).onBusiness);

  return rows.map((r) => {
    const pages = readPages(r.design);
    const samples = sampleTexts(r.org.name);
    return {
      id: r.id,
      status: r.status,
      fingerprint: designFingerprint(r.design),
      submittedAt: r.submittedAt?.toISOString() ?? null,
      reviewedAt: r.reviewedAt?.toISOString() ?? null,
      updatedAt: r.updatedAt.toISOString(),
      reviewNote: r.reviewNote,
      company: { id: r.orgId, name: r.org.name, onBusiness: plans.get(r.orgId) ?? false },
      issue: { month: r.issue.month, label: monthLabel(r.issue.month), released: !!r.issue.releasedAt },
      pages: pages.map((p, i) => {
        const text = pagePlainText([p]);
        const json = JSON.stringify(p.blocks.filter((b) => !b.hidden));
        return {
          number: i + 1,
          blocks: p.blocks.filter((b) => !b.hidden).length,
          words: text.split(/\s+/).filter(Boolean).length,
          text: text.slice(0, 6000),
          images: p.blocks.filter((b) => !b.hidden && ["image", "logo", "hero", "imageText"].includes(b.type)).length,
          links: [...new Set(json.match(LINK_RE) ?? [])].slice(0, 40),
          sampleTextLeft: pageTextFields(p).filter((f) => samples.has(f.text.trim())).map((f) => f.label),
        };
      }),
    };
  });
}

export type BusinessDecision = { status: number; body: Record<string, unknown> };

/**
 * Applies NexBoard's decision on one company's pages. "rejected" sends them back to the company as changes requested,
 * with the reasons. Repeating the decision the pages already have answers 200 without notifying again. Refused (409)
 * when the issue is released, the company took the pages back to edit, or the design changed since NexBoard read it.
 */
export async function decideBusinessPageForNexboard(id: string, decision: "approved" | "rejected", reasons: string[], fingerprint: string | null): Promise<BusinessDecision> {
  const page = await prisma.businessMagazinePage.findUnique({ where: { id }, select: { status: true, design: true, reviewNote: true, issue: { select: { releasedAt: true } } } });
  if (!page) return { status: 404, body: { error: "Page not found." } };
  const note = reasons.join(" ").slice(0, 1000);
  const want: BusinessPageStatus = decision === "approved" ? "approved" : "changes_requested";
  if (page.status === want && (want === "approved" || page.reviewNote === note)) return { status: 200, body: { ok: true, id, status: want, notified: false } };
  if (page.issue.releasedAt) return { status: 409, body: { error: "The issue has been released; its pages can't change." } };
  if (page.status === "draft") return { status: 409, body: { error: "The company took the pages back to edit them." } };
  if (fingerprint && fingerprint !== designFingerprint(page.design)) return { status: 409, body: { error: "The pages changed after NexBoard checked them." } };

  const result = await reviewPage("nexboard", id, decision === "approved" ? "approve" : "changes", note);
  if ("error" in result) return { status: 409, body: { error: result.error } };
  return { status: 200, body: { ok: true, id, status: want, notified: true } };
}

// ---------------------------------------------------------------------------
// A read-only view of the pages for NexBoard's reviewers, through a link NexBoard signs with the shared key.
// ---------------------------------------------------------------------------

const sign = (what: string, id: string, exp: number, key: string) => createHmac("sha256", key).update(`${what}:${id}:${exp}`).digest("hex");

/** True when the link to this one [what] was signed with NEXBOARD_API_KEY and has not expired (links last at most a day). */
export function previewAllowed(id: string, exp: string | undefined, sig: string | undefined, now = Date.now(), what: "business-page" | "article" = "business-page"): boolean {
  const key = process.env.NEXBOARD_API_KEY;
  const at = Number(exp);
  if (!key || !sig || !Number.isFinite(at) || at * 1000 < now || at * 1000 > now + 86_400_000) return false;
  const want = Buffer.from(sign(what, id, at, key));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** The company's pages for the preview, or null. */
export async function previewPages(id: string): Promise<{ orgName: string; label: string; status: BusinessPageStatus; pages: PageDesign[] } | null> {
  const row = await prisma.businessMagazinePage.findUnique({ where: { id }, select: { status: true, design: true, org: { select: { name: true } }, issue: { select: { month: true } } } });
  if (!row) return null;
  return { orgName: row.org.name, label: monthLabel(row.issue.month), status: row.status, pages: readPages(row.design) };
}
