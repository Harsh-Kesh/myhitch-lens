import { formatAud, type PlanCode } from "@/lib/plans";
import { MONTHLY_CAP, type ArticleFees } from "@/lib/publishPackages";

/**
 * What the public pricing page (/pricing) says each Lens plan includes: its short description and its feature list.
 * Higher plans list only what they add, after their `lead` ("Everything in Creator, plus:").
 * One source for the page and for NexBoard's plans feed (GET /api/nexboard/plans), so both always show the same text.
 */
export const PRICING_TEXT: Record<PlanCode, { desc: string; lead?: string; features: string[] }> = {
  free: {
    desc: "Read, write and publish your first articles.",
    features: [
      "Read public articles",
      "Create an author profile",
      "Submit up to 2 articles a month",
      "Magazine pages 121–124",
      "Up to 2 magazine pages per approved article",
      "1 Exchange Hub listing, with sponsorship requests",
      "Basic images in articles",
      "Comment, like and share",
      "Follow authors and topics",
      "Bookmark articles",
      "Basic article analytics",
      "AI writing help (limited)",
      "Editorial review by MYHitch",
    ],
  },
  creator: {
    desc: "For bloggers, students and emerging writers.",
    lead: "Everything in Free, plus:",
    features: [
      "Submit up to 10 articles a month",
      "Magazine pages 57–120",
      "5 Exchange Hub listings, with sponsorship requests",
      "Images, media and video in articles",
      "Standard article analytics",
      "Full AI writing help",
      "Grammar and style check",
      "Basic SEO optimisation",
      "Scheduled publishing",
      "Verified Author badge eligibility",
      "Track your performance as an author",
    ],
  },
  professional: {
    desc: "For journalists, researchers and industry experts.",
    lead: "Everything in Creator, plus:",
    features: [
      "Unlimited articles",
      "Any magazine page from 9 to 120",
      "Up to 3 magazine pages per article",
      "Unlimited Exchange Hub listings",
      "Advanced analytics and audience insights",
      "Advanced AI writing help",
      "Advanced SEO tools",
      "Priority editorial review",
      "Earn from your articles",
      "Publish sponsored articles",
      "Promotion across MYHitch",
      "Custom article categories (subject to approval)",
    ],
  },
  business: {
    desc: "For companies, organisations and media publishers.",
    lead: "Everything in Professional, plus:",
    features: [
      "Up to 4 pages of your own in the monthly Business magazine, designed by you in the Edit Studio",
      "Your own monthly magazine: a cover and as many pages as you like, published after MYHitch's check",
      "Up to 4 magazine pages per article",
      "Branded company or organisation profile",
      "5 user accounts included, then AU$5 per extra user a month",
      "Team management and roles",
      "Advanced analytics dashboard",
      "Advertising campaign tools (separate fees apply)",
      "Priority promotion across MYHitch",
      "Lead generation tools",
      "Custom branding",
      "Dedicated account support",
    ],
  },
};

/** One plan's features as a single list, for feeds: the "Everything in ..., plus:" line comes first. */
export function planFeatureList(code: PlanCode): string[] {
  const t = PRICING_TEXT[code];
  return t.lead ? [t.lead, ...t.features] : t.features;
}

/**
 * Pay per publication (developer specification v1.0): Creator and Professional are publishing packages bought once per
 * approved article, not monthly plans. What the pricing page says about them while LENS_PAY_PER_ARTICLE is on.
 */
export const perArticleText = (fees: ArticleFees): Record<"creator" | "professional", { desc: string; lead: string; features: string[] }> => ({
  creator: {
    desc: "Pay once per article: for bloggers, students and emerging writers.",
    lead: "For each approved article:",
    features: [
      `${formatAud(fees.creator)} one-time, paid only after MYHitch approves it`,
      "Magazine pages 57–120",
      "Up to 2 magazine pages",
      "Images, media and video in the article",
      `Up to ${MONTHLY_CAP.creator} Creator articles a month`,
      "No subscription: nothing renews",
    ],
  },
  professional: {
    desc: "Pay once per article: for journalists, researchers and industry experts.",
    lead: "For each approved article:",
    features: [
      `${formatAud(fees.professional)} one-time, paid only after MYHitch approves it`,
      "Any magazine page from 9 to 120",
      "Up to 3 magazine pages",
      "Images, media and video in the article",
      "Unlimited Professional articles",
      "No subscription: nothing renews",
    ],
  },
});
