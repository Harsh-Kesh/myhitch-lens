/**
 * When Lens tells its users about what NexBoard changes (NexBoard plan 13zz40; platform data standard): a new legal
 * document version sent with noticeDays, and a plan change sent with existingCustomers "move_at_renewal". Pure: the
 * tests run it directly. nexboardNotices.ts picks the people and queues the emails.
 */
import type { NoticeEmailInput } from "@/lib/email/templates";
import { pagePath, placeOf, shownHere } from "@/lib/legalDocRules";

const DAY = 86_400_000;
/** A customer moves at their first renewal at least this long after the notice. */
export const MOVE_NOTICE_DAYS = 30;
/** Plan changes applied longer ago than this are not looked at again: everyone affected was told long before. */
export const PLAN_NOTICE_WINDOW_DAYS = 60;

export type LegalVersion = { documentId: string; version: number; platform: string; type: string; title: string; country: string; language: string; effectiveFrom: Date; noticeDays: number; summaryOfChanges: string | null };

/**
 * A version is noticed from the moment Lens holds it until it takes effect: as early as possible, so the notice comes at
 * least noticeDays before effectiveFrom whenever NexBoard sent it in time. Only versions Lens shows, with noticeDays > 0.
 */
export function legalNoticeDue(v: LegalVersion, now: Date): boolean {
  return v.noticeDays > 0 && shownHere(v) && v.effectiveFrom.getTime() > now.getTime();
}

/** True when the notice goes out later than noticeDays before effectiveFrom (NexBoard sent it late): logged. */
export const legalNoticeLate = (v: LegalVersion, now: Date) => v.effectiveFrom.getTime() - now.getTime() < v.noticeDays * DAY;

/** Who is told: every account, or for a document accepted on submitting an article (the creator agreement), its authors. */
export const legalAudience = (type: string): "everyone" | "authors" => (placeOf(type) === "submission" ? "authors" : "everyone");

/** A date the given whole months after [d] (the day clamped to the month's end, as Stripe renews). */
export function addMonths(d: Date, months: number): Date {
  const out = new Date(d);
  const day = out.getUTCDate();
  out.setUTCDate(1);
  out.setUTCMonth(out.getUTCMonth() + months);
  const last = new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate();
  out.setUTCDate(Math.min(day, last));
  return out;
}

/**
 * When a customer told at [noticeAt] moves: their first renewal at least 30 days later. [renewsAt] is their next
 * renewal (period end) and [months] the length of one period. No renewal date (a plan that runs until changed): 30 days.
 */
export function firstRenewalAfter(renewsAt: Date | null, months: number, noticeAt: Date): Date {
  const earliest = noticeAt.getTime() + MOVE_NOTICE_DAYS * DAY;
  if (!renewsAt) return new Date(earliest);
  let at = renewsAt;
  for (let n = 1; at.getTime() < earliest; n++) at = addMonths(renewsAt, n * Math.max(1, months));
  return at;
}

// --- the emails -------------------------------------------------------------------------------------------------

const DATE = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Sydney" });
const aud = (c: number) => `A$${(c / 100).toFixed(2)}`;
const SERVICE = "It is about your account, so it is sent even if you turned off update emails.";
type Notice = Omit<NoticeEmailInput, "origin">;

/** The notice of a new legal document version, with a link to read it before it applies. */
export function legalNoticeEmail(v: LegalVersion): Notice {
  const when = DATE.format(v.effectiveFrom);
  return {
    subject: `We're updating our ${v.title}`,
    eyebrow: "Legal notice",
    headline: `Our ${v.title} changes on ${when}`,
    lines: [`We're updating the ${v.title} that applies to your MYHitch Lens account. The new version applies from ${when}.`, "Please read it before then. If you keep using MYHitch Lens from that date, the new version applies to you."],
    box: v.summaryOfChanges ? { label: "What changes", text: v.summaryOfChanges } : null,
    action: { label: `Read the new ${v.title}`, path: `${pagePath(v.type)}?version=${v.version}` },
    why: `You're getting this because you have a MYHitch Lens account. ${SERVICE}`,
  };
}

/** The notice of a new price for a Lens plan a customer pays for. */
export function lensPriceEmail(p: { planName: string; interval: "month" | "year"; fromCents: number; toCents: number; moveAt: Date }): Notice {
  const when = DATE.format(p.moveAt);
  return {
    subject: `The price of ${p.planName} is changing`,
    eyebrow: "Your plan",
    headline: "Your plan's price is changing",
    lines: [
      `The price of ${p.planName} (${p.interval === "year" ? "yearly" : "monthly"}) is changing from ${aud(p.fromCents)} to ${aud(p.toCents)} a ${p.interval}.`,
      `You keep your current price until your renewal on ${when}. From then, your plan renews at ${aud(p.toCents)} a ${p.interval}.`,
      "You don't need to do anything. To change or cancel your plan before then, open Plan & billing.",
    ],
    box: null,
    action: { label: "Open Plan & billing", path: "/billing" },
    why: `You're getting this because you pay for a MYHitch Lens plan. ${SERVICE}`,
  };
}

const FIELD_WORDS: Record<string, string> = { name: "its name", description: "its description", features: "what it includes", basis: "how it is charged", interval: "how often it is billed", status: "whether it is offered" };

/** The notice of a change to the Lens Academic plan an institution is on, to its owners and admins. */
export function academicChangeEmail(p: { institution: string; planLabel: string; changes: Record<string, unknown>; fromCents: number | null; toCents: number | null; perMonths: number; moveAt: Date }): Notice {
  const when = DATE.format(p.moveAt);
  const period = p.perMonths === 1 ? "month" : p.perMonths === 12 ? "year" : `${p.perMonths} months`;
  const price = "amountCents" in p.changes && p.fromCents !== null && p.toCents !== null && p.fromCents !== p.toCents;
  const other = [...new Set(Object.keys(p.changes).filter((f) => f !== "amountCents").map((f) => FIELD_WORDS[f] ?? "its limits"))];
  return {
    subject: `${p.institution}'s Lens Academic plan is changing`,
    eyebrow: "Lens Academic",
    headline: `The ${p.planLabel} plan is changing`,
    lines: [
      ...(price ? [`The price of the ${p.planLabel} plan on Lens Academic is changing from ${aud(p.fromCents!)} to ${aud(p.toCents!)} a ${period}.`] : []),
      ...(other.length ? [`The ${p.planLabel} plan is ${price ? "also " : ""}changing ${other.join(", ")}.`] : []),
      `${p.institution} moves to the new plan at its renewal on ${when}. Until then, nothing changes.`,
    ],
    box: null,
    action: { label: "Open the Institution Console", path: "/institution/plan" },
    why: `You're getting this because you're an owner or admin of ${p.institution} on Lens Academic. ${SERVICE}`,
  };
}
