import "server-only";

import { AD_CATALOG, bookableIssues, isAdFormat, issueLabel, spaceLeft, type AdFormat } from "@/lib/adCatalog";
import { getPlanCode } from "@/lib/entitlements";
import { adItem } from "@/lib/lensPriceRules";
import { lensPrices } from "@/lib/lensPrices";
import { prisma } from "@/lib/prisma";

/**
 * Advertising bookings (developer specification v1.0, section 3): the advertiser submits a booking with its creative,
 * MYHitch reviews it, approval holds the space (lib/publicationOrders.ts approveAdBooking), and paying books it. The
 * price is taken from the catalogue on the server when the booking is made, never from the browser.
 */

export type AdResult = { ok: true } | { error: string };

export interface AdBookingInput {
  format: string;
  issueMonth: string;
  brand: string;
  destinationUrl: string;
  creativeUrl?: string | null;
  headline?: string | null;
  notes?: string | null;
}

export interface AdBookingView {
  id: string;
  format: AdFormat | string;
  formatLabel: string;
  issueMonth: string;
  issueLabel: string;
  brand: string;
  destinationUrl: string;
  creativeUrl: string | null;
  headline: string | null;
  notes: string | null;
  priceCents: number;
  status: string;
  holdUntil: string | null;
  reviewNote: string | null;
  submittedAt: string;
  paid: boolean;
}

const MAX_BRAND = 120;
const MAX_HEADLINE = 140;
const MAX_NOTES = 2000;

/** An https link (or an upload on this site, which starts with "/"). */
function cleanUrl(raw: string | null | undefined, { allowLocal }: { allowLocal: boolean }): string | null | false {
  const v = (raw ?? "").trim();
  if (!v) return null;
  if (allowLocal && v.startsWith("/") && !v.startsWith("//")) return v.slice(0, 1000);
  try {
    const u = new URL(v);
    return u.protocol === "https:" ? u.toString().slice(0, 1000) : false;
  } catch {
    return false;
  }
}

async function validate(userId: string, input: AdBookingInput): Promise<{ error: string } | { data: { format: AdFormat; issueMonth: string; brand: string; destinationUrl: string; creativeUrl: string | null; headline: string | null; notes: string | null } }> {
  if (!isAdFormat(input.format)) return { error: "Choose an advertising placement." };
  const product = AD_CATALOG[input.format];
  if (product.businessOnly && (await getPlanCode(userId)) !== "business") {
    return { error: `${product.label} is for Lens Business customers only.` };
  }
  if (!bookableIssues(new Date()).some((i) => i.id === input.issueMonth)) return { error: "Choose one of the issues open for booking." };
  const brand = input.brand.trim().slice(0, MAX_BRAND);
  if (!brand) return { error: "Add the brand or business name the ad is for." };
  const destinationUrl = cleanUrl(input.destinationUrl, { allowLocal: false });
  if (!destinationUrl) return { error: "Add the https:// link the ad should point to." };
  const creativeUrl = cleanUrl(input.creativeUrl, { allowLocal: true });
  if (creativeUrl === false) return { error: "The artwork link must be an https:// link or an uploaded file." };
  return {
    data: {
      format: input.format,
      issueMonth: input.issueMonth,
      brand,
      destinationUrl,
      creativeUrl,
      headline: input.headline?.trim().slice(0, MAX_HEADLINE) || null,
      notes: input.notes?.trim().slice(0, MAX_NOTES) || null,
    },
  };
}

/** Spaces left per placement in an issue, counting approved (held) and booked ads. */
export async function spaceByFormat(issueMonth: string): Promise<Record<AdFormat, number>> {
  const rows = await prisma.adBooking.findMany({ where: { issueMonth, status: { in: ["approved", "booked"] } }, select: { format: true, status: true, holdUntil: true } });
  const now = new Date();
  return Object.fromEntries(
    Object.values(AD_CATALOG).map((p) => [p.format, spaceLeft(p.format, rows.filter((r) => r.format === p.format), now)]),
  ) as Record<AdFormat, number>;
}

export async function createAdBooking(userId: string, input: AdBookingInput): Promise<AdResult> {
  const v = await validate(userId, input);
  if ("error" in v) return v;
  if ((await spaceByFormat(v.data.issueMonth))[v.data.format] < 1) {
    return { error: `${AD_CATALOG[v.data.format].label} is fully booked for ${issueLabel(v.data.issueMonth)}. Choose another issue.` };
  }
  await prisma.adBooking.create({ data: { ...v.data, userId, priceCents: (await lensPrices()).oneTime(adItem(v.data.format)), status: "submitted", submittedAt: new Date() } });
  return { ok: true };
}

/** The advertiser changes a booking MYHitch sent back, and sends it in again. Its price stays unless they pick another placement. */
export async function resubmitAdBooking(userId: string, bookingId: string, input: AdBookingInput): Promise<AdResult> {
  const v = await validate(userId, input);
  if ("error" in v) return v;
  const before = await prisma.adBooking.findUnique({ where: { id: bookingId }, select: { format: true, priceCents: true } });
  const priceCents = before?.format === v.data.format ? before.priceCents : (await lensPrices()).oneTime(adItem(v.data.format));
  const updated = await prisma.adBooking.updateMany({
    where: { id: bookingId, userId, status: { in: ["changes_requested", "submitted"] } },
    data: { ...v.data, priceCents, status: "submitted", submittedAt: new Date() },
  });
  return updated.count ? { ok: true } : { error: "This booking can't be changed now." };
}

/** The advertiser takes back a booking that isn't paid. A held space goes back on sale. */
export async function withdrawAdBooking(userId: string, bookingId: string): Promise<AdResult> {
  const updated = await prisma.adBooking.updateMany({
    where: { id: bookingId, userId, status: { in: ["submitted", "changes_requested", "approved"] }, orders: { none: { status: "paid" } } },
    data: { status: "withdrawn", holdUntil: null },
  });
  return updated.count ? { ok: true } : { error: "This booking can't be withdrawn now." };
}

function toView(b: {
  id: string; format: string; issueMonth: string; brand: string; destinationUrl: string; creativeUrl: string | null; headline: string | null; notes: string | null;
  priceCents: number; status: string; holdUntil: Date | null; reviewNote: string | null; submittedAt: Date; orders: { status: string }[];
}): AdBookingView {
  return {
    id: b.id,
    format: b.format,
    formatLabel: isAdFormat(b.format) ? AD_CATALOG[b.format].label : b.format,
    issueMonth: b.issueMonth,
    issueLabel: issueLabel(b.issueMonth),
    brand: b.brand,
    destinationUrl: b.destinationUrl,
    creativeUrl: b.creativeUrl,
    headline: b.headline,
    notes: b.notes,
    priceCents: b.priceCents,
    // a hold that ran out unpaid shows as such; the space is already back on sale (takesSpace ignores it)
    status: b.status === "approved" && b.holdUntil && b.holdUntil.getTime() <= Date.now() ? "hold_expired" : b.status,
    holdUntil: b.holdUntil?.toISOString() ?? null,
    reviewNote: b.reviewNote,
    submittedAt: b.submittedAt.toISOString(),
    paid: b.orders.some((o) => o.status === "paid"),
  };
}

const VIEW_SELECT = {
  id: true, format: true, issueMonth: true, brand: true, destinationUrl: true, creativeUrl: true, headline: true, notes: true,
  priceCents: true, status: true, holdUntil: true, reviewNote: true, submittedAt: true, orders: { select: { status: true } },
} as const;

export async function listMyAdBookings(userId: string): Promise<AdBookingView[]> {
  const rows = await prisma.adBooking.findMany({ where: { userId, status: { not: "withdrawn" } }, orderBy: { submittedAt: "desc" }, take: 50, select: VIEW_SELECT });
  return rows.map(toView);
}

export interface StaffAdBookingView extends AdBookingView {
  advertiser: string;
}

/** The review queue: bookings waiting for a decision first, then the rest of the last few months. */
export async function listAdBookingsForReview(): Promise<{ waiting: StaffAdBookingView[]; recent: StaffAdBookingView[] }> {
  const rows = await prisma.adBooking.findMany({
    where: { status: { not: "withdrawn" } },
    orderBy: { submittedAt: "asc" },
    take: 200,
    select: { ...VIEW_SELECT, userId: true },
  });
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.userId))] } }, select: { id: true, displayName: true, email: true } });
  const name = new Map(users.map((u) => [u.id, u.displayName || u.email]));
  const views = rows.map((r) => ({ ...toView(r), advertiser: name.get(r.userId) ?? "Unknown" }));
  return { waiting: views.filter((v) => v.status === "submitted"), recent: views.filter((v) => v.status !== "submitted").reverse() };
}

/** MYHitch sends a booking back for changes, or rejects it. */
export async function decideAdBooking(bookingId: string, staffId: string | null, decision: "changes_requested" | "rejected", note: string): Promise<AdResult & { userId?: string; brand?: string }> {
  const text = note.trim().slice(0, 4000);
  if (!text) return { error: "Tell the advertiser what to change, or why it was rejected." };
  const b = await prisma.adBooking.findUnique({ where: { id: bookingId }, select: { userId: true, brand: true } });
  if (!b) return { error: "Booking not found." };
  const updated = await prisma.adBooking.updateMany({
    where: { id: bookingId, status: "submitted" },
    data: { status: decision, reviewNote: text, reviewedById: staffId, reviewedAt: new Date(), holdUntil: null },
  });
  if (!updated.count) return { error: "This booking isn't waiting for review." };
  return { ok: true, userId: b.userId, brand: b.brand };
}
