import "server-only";

import { getOrgSeatCapacity, getPlanCode } from "@/lib/entitlements";
import { issueOf } from "@/lib/magazine";
import { prisma } from "@/lib/prisma";
import { ownStoragePublicPrefix } from "@/lib/storage";

/**
 * Lens Business companies and who looks after their magazine: the company an account belongs to, what it may do in the
 * Magazine Studio, and setting a company up. The magazine itself is in lib/companyMagazine.ts.
 *
 * The magazine all companies shared (up to 4 pages each) was taken out in January 2027. Its tables, BusinessIssue and
 * BusinessMagazinePage, are kept with what companies had made, but nothing reads or writes them any more.
 */

export type Result<T = object> = { error: string } | ({ ok: true } & T);

// ---------------------------------------------------------------------------
// Months
// ---------------------------------------------------------------------------

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const isMonth = (v: unknown): v is string => typeof v === "string" && MONTH_RE.test(v);

/** "January 2027" for "2027-01". */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return issueOf(new Date(Date.UTC(y, m - 1, 1))).label;
}

// ---------------------------------------------------------------------------
// Who may do what
// ---------------------------------------------------------------------------

/** An uploaded image Lens itself stored (Supabase Storage, or public/uploads in local development). */
export function isOwnImage(url: string): boolean {
  const prefix = ownStoragePublicPrefix();
  if (prefix && url.startsWith(prefix)) return true;
  return /^\/uploads\/[\w.-]+$/.test(url);
}

export interface StudioAccess {
  orgId: string;
  orgName: string;
  /** The company's owner holds an active Lens Business plan. */
  onBusiness: boolean;
  /** The owner, or a team member the owner gave the magazine: may open the studio. */
  allowed: boolean;
  /** Allowed and the company is on Lens Business: may change, send and publish the magazine. */
  canEdit: boolean;
  role: "owner" | "editor" | "author";
}

/** The company [userId] belongs to and what they may do with its magazine; null when they are in none. */
export async function studioAccess(userId: string): Promise<StudioAccess | null> {
  const m = await prisma.orgMembership.findFirst({
    where: { userId },
    select: { orgId: true, isAdmin: true, orgRole: true, canMagazine: true, org: { select: { name: true } } },
  });
  if (!m) return null;
  const { onBusiness } = await getOrgSeatCapacity(m.orgId);
  const role = m.isAdmin || m.orgRole === "owner" ? "owner" : m.orgRole === "editor" ? "editor" : "author";
  const allowed = role === "owner" || m.canMagazine;
  return { orgId: m.orgId, orgName: m.org.name, onBusiness, allowed, canEdit: onBusiness && allowed, role };
}

// ---------------------------------------------------------------------------
// Setting a company up
// ---------------------------------------------------------------------------

/**
 * An author (or reader) who bought Lens Business themselves, from their own dashboard, has the plan but no company
 * yet: companies are otherwise made when a business comes in through the MYHitch hub (lib/hubCompany.ts). Their
 * magazine belongs to a company, so they set one up first. Returns the name to suggest, or null when this
 * doesn't apply (already in a company, not on Business, Lens staff, suspended).
 */
export async function businessSetupFor(userId: string): Promise<{ suggestedName: string } | null> {
  const [user, membership, plan] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { role: true, suspended: true, displayName: true } }),
    prisma.orgMembership.findFirst({ where: { userId }, select: { id: true } }),
    getPlanCode(userId),
  ]);
  if (!user || user.suspended || membership || plan !== "business") return null;
  if (user.role === "editor" || user.role === "admin") return null;
  return { suggestedName: user.displayName ?? "" };
}

/**
 * Sets up the company of a Lens Business subscriber who has none, with them as its owner. As with the MYHitch hub,
 * an author keeps their author account exactly as it is (role, articles, payouts): they also own the company, and
 * only the company's pages and team use it.
 */
export async function setUpBusiness(userId: string, rawName: string): Promise<Result> {
  const name = rawName.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  if (name.length < 2) return { error: "Enter your business's name." };
  if (name.length > 120) return { error: "Keep the name under 120 characters." };
  if (!(await businessSetupFor(userId))) return { error: "Your business is already set up, or your account isn't on Lens Business." };
  await prisma.organization.create({ data: { name, members: { create: { userId, orgRole: "owner", isAdmin: true } } } });
  return { ok: true };
}

/**
 * The Business links in the sidebar: the Company Dashboard for anyone in a company; the Magazine Studio for the
 * owner and team members given it (or anyone on Lens Business with no company yet, to set one up); team analytics for
 * the owner and team members given it.
 */
export async function businessNavFor(userId: string): Promise<{ studio: boolean; company: boolean; analytics: boolean }> {
  const [membership, plan] = await Promise.all([
    prisma.orgMembership.findFirst({ where: { userId }, select: { isAdmin: true, canMagazine: true, canAnalytics: true } }),
    getPlanCode(userId),
  ]);
  if (!membership) return { studio: plan === "business", company: false, analytics: false };
  return { studio: membership.isAdmin || membership.canMagazine, company: true, analytics: membership.isAdmin || membership.canAnalytics };
}

/** The company's owner and editors, who hear about MYHitch's decisions. */
export async function pageManagers(orgId: string): Promise<string[]> {
  const rows = await prisma.orgMembership.findMany({ where: { orgId, OR: [{ isAdmin: true }, { orgRole: { in: ["owner", "editor"] } }] }, select: { userId: true } });
  return [...new Set(rows.map((r) => r.userId))];
}
