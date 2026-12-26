/**
 * One-time magazine and homepage advertising (developer specification v1.0, section 3). Each rate is per issue (or
 * per 7 days on the homepage), not a subscription. Every booking is reviewed by MYHitch before it is reserved and paid.
 * Plain data (no server imports): the advertise page, the review queue and the server read the same catalogue.
 */

export const AD_FORMATS = [
  "quarter_page",
  "half_page",
  "full_page",
  "double_page",
  "inside_front_cover",
  "inside_back_cover",
  "back_cover",
  "front_cover_feature",
  "sponsored_2",
  "sponsored_3",
  "sponsored_4",
  "homepage_7d",
] as const;
export type AdFormat = (typeof AD_FORMATS)[number];

export interface AdProduct {
  format: AdFormat;
  label: string;
  /** AUD cents (proposed prices, spec section 3). */
  cents: number;
  /** How many of this placement one issue (or one month on the homepage) holds: bookings past it are refused. */
  perIssue: number;
  group: "page" | "cover" | "sponsored" | "homepage";
  note: string;
  /** Only Business customers may book it (spec: the 4-page sponsored article). */
  businessOnly?: boolean;
}

/**
 * ponytail: capacities are planning numbers until the issue templates and their ad slots are signed off (spec section
 * 3: slot geometry). They stop overbooking; they are not page numbers, and MYHitch places each ad in layout.
 */
export const AD_CATALOG: Record<AdFormat, AdProduct> = {
  quarter_page: { format: "quarter_page", label: "Quarter page", cents: 1499, perIssue: 8, group: "page", note: "A quarter of one magazine page." },
  half_page: { format: "half_page", label: "Half page", cents: 2499, perIssue: 4, group: "page", note: "Half of one magazine page." },
  full_page: { format: "full_page", label: "Full page", cents: 3999, perIssue: 2, group: "page", note: "One whole magazine page." },
  double_page: { format: "double_page", label: "Double page", cents: 6999, perIssue: 1, group: "page", note: "Two facing pages (a spread)." },
  inside_front_cover: { format: "inside_front_cover", label: "Inside front cover", cents: 9999, perIssue: 1, group: "cover", note: "The page inside the front cover." },
  inside_back_cover: { format: "inside_back_cover", label: "Inside back cover", cents: 7999, perIssue: 1, group: "cover", note: "The page inside the back cover." },
  back_cover: { format: "back_cover", label: "Back cover", cents: 14999, perIssue: 1, group: "cover", note: "The outside back cover." },
  front_cover_feature: { format: "front_cover_feature", label: "Front cover feature", cents: 19999, perIssue: 1, group: "cover", note: "Featured on the front cover, labelled as sponsored." },
  sponsored_2: { format: "sponsored_2", label: "Sponsored article (2 pages)", cents: 4999, perIssue: 3, group: "sponsored", note: "Your article on 2 pages, labelled as sponsored." },
  sponsored_3: { format: "sponsored_3", label: "Sponsored article (3 pages)", cents: 6999, perIssue: 2, group: "sponsored", note: "Your article on 3 pages, labelled as sponsored." },
  sponsored_4: { format: "sponsored_4", label: "Sponsored article (4 pages)", cents: 8999, perIssue: 1, group: "sponsored", note: "4 pages, labelled as sponsored. Business customers only.", businessOnly: true },
  homepage_7d: { format: "homepage_7d", label: "Homepage feature (7 days)", cents: 2999, perIssue: 4, group: "homepage", note: "Featured on the Lens homepage for 7 days." },
};

export function isAdFormat(v: unknown): v is AdFormat {
  return typeof v === "string" && (AD_FORMATS as readonly string[]).includes(v);
}

/** "YYYY-MM" of the issues an ad can be booked into: the next [count] months after [now]'s month. */
export function bookableIssues(now: Date, count = 3): { id: string; label: string }[] {
  const out: { id: string; label: string }[] = [];
  for (let i = 1; i <= count; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1));
    out.push({ id: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`, label: d.toLocaleDateString("en-AU", { month: "long", year: "numeric", timeZone: "UTC" }) });
  }
  return out;
}

export function issueLabel(id: string): string {
  const [y, m] = id.split("-").map(Number);
  if (!y || !m) return id;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-AU", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** A reservation lasts this long after approval; unpaid by then, the space goes back on sale. */
export const AD_HOLD_DAYS = 7;

/** True when a booking in [status] (held until [holdUntil]) takes up space in its issue at [now]. */
export function takesSpace(status: string, holdUntil: Date | null, now: Date): boolean {
  if (status === "booked") return true;
  return status === "approved" && !!holdUntil && holdUntil.getTime() > now.getTime();
}

/** Space left for [format] in an issue, given the bookings already in it. */
export function spaceLeft(format: AdFormat, bookings: { status: string; holdUntil: Date | null }[], now: Date): number {
  return Math.max(0, AD_CATALOG[format].perIssue - bookings.filter((b) => takesSpace(b.status, b.holdUntil, now)).length);
}
