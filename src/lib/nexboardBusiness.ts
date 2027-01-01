import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import type { BusinessPageStatus } from "@/generated/prisma/client";

import { monthLabel } from "@/lib/businessMagazine";
import { BLOCK_LABELS, COVER_TEMPLATES, newBlock, TEMPLATES, DESIGN_VERSION, DEFAULT_THEME, type BlockType, type PageDesign } from "@/lib/businessPageDesign";
import { pageTextFields } from "@/lib/businessPageText";
import { findIssue, listSentIssues, readIssue, reviewIssue, reviewUnits } from "@/lib/companyMagazine";
import { starterIssue } from "@/lib/companyMagazineRules";
import { getOrgSeatCapacity } from "@/lib/entitlements";

/**
 * MYHitch NexBoard's approval of Lens Business companies' magazines (NexBoard plan 13zz71). With NEXBOARD_BUSINESS_GATE
 * on, Lens's editors no longer approve the issues a company sends: each one waits ("submitted") until NexBoard's
 * decision reaches it through POST /api/nexboard/business-pages/{id}/review. The company then publishes it itself.
 *
 * Every entry is marked `kind: "own_magazine"`. The magazine all companies shared ("shared_magazine") is gone.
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
    ...COVER_TEMPLATES.map((t) => t.build(orgName)),
    ...starterIssue(orgName),
    { version: DESIGN_VERSION, theme: { ...DEFAULT_THEME }, blocks: (Object.keys(BLOCK_LABELS) as BlockType[]).map((t) => newBlock(t)) } as PageDesign,
  ];
  const samples = new Set(pages.flatMap((p) => pageTextFields(p).map((f) => f.text.trim())).filter((t) => t.length >= 12));
  samples.delete(orgName.trim()); // the name on its own is a real headline, not sample text
  return samples;
}

const LINK_RE = /https?:\/\/[^\s"'<>)\]]+/g;

/** What NexBoard reads for each issue a company sent (contract lens_business_pages_v1). */
export async function businessPagesForNexboard(status: BusinessPageStatus | null) {
  const issues = await listSentIssues(status);
  const plans = new Map<string, boolean>();
  for (const id of new Set(issues.map((i) => i.magazine.orgId))) plans.set(id, (await getOrgSeatCapacity(id)).onBusiness);
  const own = await Promise.all(
    issues.map(async (r) => {
      const d = readIssue(r.design);
      const name = d.name ?? r.magazine.name;
      const samples = sampleTexts(name);
      return {
        id: r.id,
        kind: "own_magazine" as const,
        status: r.status,
        fingerprint: designFingerprint(r.design),
        submittedAt: r.submittedAt?.toISOString() ?? null,
        reviewedAt: r.reviewedAt?.toISOString() ?? null,
        updatedAt: r.updatedAt.toISOString(),
        reviewNote: r.reviewNote,
        company: { id: r.magazine.orgId, name: r.magazine.org.name, onBusiness: plans.get(r.magazine.orgId) ?? false },
        // An issue can change after it is out (readers keep the approved version), so it stays open.
        issue: { month: r.month, label: `own magazine “${name}”, ${monthLabel(r.month)}`, released: false },
        pages: (await reviewUnits(d)).map((u) => pageForNexboard(u.number, u.pages, u.text, samples)),
      };
    }),
  );
  return own.sort((a, b) => (b.submittedAt ?? "").localeCompare(a.submittedAt ?? ""));
}

/** One page as NexBoard reads it (the cover is read with the page after it). */
function pageForNexboard(number: number, pages: PageDesign[], text: string, samples: Set<string>) {
  const blocks = pages.flatMap((p) => p.blocks.filter((b) => !b.hidden));
  return {
    number,
    blocks: blocks.length,
    words: text.split(/\s+/).filter(Boolean).length,
    text: text.slice(0, 6000),
    images: blocks.filter((b) => ["image", "logo", "hero", "imageText"].includes(b.type)).length,
    links: [...new Set(JSON.stringify(blocks).match(LINK_RE) ?? [])].slice(0, 40),
    sampleTextLeft: pages.flatMap(pageTextFields).filter((f) => samples.has(f.text.trim())).map((f) => f.label),
  };
}

export type BusinessDecision = { status: number; body: Record<string, unknown> };

/**
 * Applies NexBoard's decision on one issue, published or not: readers only ever see an approved version. "rejected"
 * sends it back to the company as changes requested, with the reasons. Repeating the decision the issue already has
 * answers 200 without notifying again. Refused (409) when the company took the issue back to edit, or it changed since
 * NexBoard read it.
 */
export async function decideBusinessPageForNexboard(id: string, decision: "approved" | "rejected", reasons: string[], fingerprint: string | null): Promise<BusinessDecision> {
  const note = reasons.join(" ").slice(0, 1000);
  const issue = await findIssue(id);
  if (!issue) return { status: 404, body: { error: "Page not found." } };
  const want: BusinessPageStatus = decision === "approved" ? "approved" : "changes_requested";
  if (issue.status === want && (want === "approved" || issue.reviewNote === note)) return { status: 200, body: { ok: true, id, status: want, notified: false } };
  if (issue.status === "draft") return { status: 409, body: { error: "The company took the issue back to edit it." } };
  if (fingerprint && fingerprint !== designFingerprint(issue.design)) return { status: 409, body: { error: "The issue changed after NexBoard checked it." } };
  const result = await reviewIssue("nexboard", id, decision === "approved" ? "approve" : "changes", note, issue.updatedAt);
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

/** The issue for the preview, or null. */
export async function previewPages(id: string): Promise<{ orgName: string; label: string; pages: PageDesign[]; magazine: { name: string; title: string } } | null> {
  const issue = await findIssue(id);
  if (!issue) return null;
  const d = readIssue(issue.design);
  return { orgName: issue.magazine.org.name, label: monthLabel(issue.month), pages: d.pages, magazine: { name: d.name ?? issue.magazine.name, title: d.title } };
}
