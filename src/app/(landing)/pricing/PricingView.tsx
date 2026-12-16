"use client";

import { useState } from "react";

import { HERO_REVEAL, LandingHero } from "@/components/layout/LandingHero";
import { photo, PHOTOS } from "@/lib/photos";
import { type ButtonVariant } from "@/components/ui/Button";
import { Container, HeroAccent } from "@/components/ui/Primitives";
import { useGsapReveal } from "@/hooks/useGsapReveal";
import { cn } from "@/lib/cn";
import type { OfferedPrices } from "@/lib/lensPrices";
import { formatAud, type BillingInterval, type PlanCode } from "@/lib/plans";

import { PlanCta } from "./PlanCta";

interface Plan {
  code: PlanCode;
  badge?: string;
  title: string;
  /** Paid plans: their price comes from Lens (lensPrices.ts), not from here. */
  price?: string;
  period: string;
  desc: string;
  features: string[];
  excluded?: string[];
  cta: string;
  href: string;
  variant: ButtonVariant;
  featured?: boolean;
}

const PLANS: Plan[] = [
  {
    code: "free",
    title: "Lens Free",
    price: "AU$0",
    period: "forever free",
    desc: "Start your journey on MYHitch Lens.",
    features: [
      "Read public articles",
      "Create author profile",
      "Submit up to 2 articles per month",
      "Eligible for magazine pages 121–124 only",
      "2 magazine pages per approved article",
      "1 Exchange Hub listing; request sponsorships",
      "Basic images in articles",
      "Comment, like and share",
      "Follow authors and topics",
      "Bookmark articles",
      "Basic article analytics",
      "AI writing assistance (limited)",
      "MYHitch editorial approval",
    ],
    excluded: [
      "Video/Media embedding",
      "SEO tools",
      "Schedule publishing",
      "Monetisation eligibility",
      "More than 1 Exchange Hub listing",
      "Business profile",
    ],
    cta: "Get Started Free",
    href: "/auth/login?mode=signup&role=reader",
    variant: "secondary",
  },
  {
    code: "creator",
    title: "Lens Creator",
    period: "/ month",
    desc: "For bloggers, students and emerging writers.",
    features: [
      "All Free plan features",
      "Submit up to 10 articles per month",
      "Eligible for magazine pages 57–120",
      "2 magazine pages per approved article",
      "5 Exchange Hub listings; request sponsorships",
      "Images and media in articles",
      "Video embedding",
      "Standard article analytics",
      "AI writing assistance",
      "Grammar and style check",
      "Basic SEO optimisation",
      "Schedule publishing",
      "Eligible for Verified Author badge",
      "Follow author performance",
      "MYHitch editorial approval",
    ],
    excluded: [
      "Advanced analytics",
      "Monetisation tools",
      "Unlimited Exchange Hub listings",
      "Business profile",
      "Multiple users",
    ],
    cta: "Choose Creator Plan",
    href: "/auth/login?mode=signup&role=author",
    variant: "secondary",
  },
  {
    badge: "Most Popular",
    code: "professional",
    title: "Lens Professional",
    period: "/ month",
    desc: "For journalists, researchers and industry experts.",
    features: [
      "All Creator plan features",
      "Unlimited article submissions",
      "Eligible for any editorial page, 9–120",
      "Up to 3 magazine pages per article",
      "Unlimited Exchange Hub listings",
      "Advanced article analytics",
      "Advanced AI writing assistance",
      "Grammar and style check",
      "Advanced SEO tools",
      "Schedule publishing",
      "Priority editorial review",
      "Monetisation eligibility",
      "Publish sponsored articles",
      "Eligible for Verified Author badge",
      "MYHitch ecosystem promotion",
      "Author audience insights",
      "Custom article categories (subject to approval)",
    ],
    cta: "Choose Professional Plan",
    href: "/auth/login?mode=signup&role=author",
    variant: "primary",
    featured: true,
  },
  {
    code: "business",
    title: "Lens Business",
    period: "/ month",
    desc: "For companies, organisations and media publishers.",
    features: [
      "All Professional plan features",
      "Eligible for any editorial page, 9–120",
      "Up to 4 magazine pages per article",
      "Unlimited Exchange Hub listings",
      "Branded company/organisation profile",
      "5 author/user accounts included",
      "Additional users at AU$5/user/month",
      "Team management and roles",
      "Advanced analytics dashboard",
      "Publish unlimited articles",
      "Sponsored content capability",
      "Advertising campaign tools (separate fees apply)",
      "Priority editorial review",
      "MYHitch ecosystem promotion (priority)",
      "Lead generation tools",
      "Custom branding options",
      "Dedicated account support",
    ],
    cta: "Choose Business Plan",
    href: "/auth/login?mode=signup&role=author",
    variant: "secondary",
  },
];

/** `.pricing-card` */
const pricingCard =
  "relative flex flex-col rounded-2xl border p-7 pt-9 transition-all duration-300 hover:-translate-y-2 hover:border-line-hover hover:shadow-card";

/** Whole percent saved by paying yearly instead of 12 months; 0 when nothing is saved. */
const saving = (month: number | null, year: number | null) => (month && year ? Math.max(0, Math.round((1 - year / (12 * month)) * 100)) : 0);

/** The pricing page; [prices] are the prices Lens offers now (page.tsx reads them). */
export function PricingView({ prices }: { prices: OfferedPrices }) {
  const rootRef = useGsapReveal<HTMLDivElement>([HERO_REVEAL]);
  const [interval, setInterval] = useState<BillingInterval>("month");
  const bestSaving = Math.max(...PLANS.map((p) => saving(prices[p.code].month, prices[p.code].year)));

  return (
    <div ref={rootRef}>
      <LandingHero
        image={photo(PHOTOS.pricing, 1800)}
        badge="Subscription Packages"
        title={
          <>
            Flexible Plans for Our <HeroAccent>Diverse Ecosystem</HeroAccent>
          </>
        }
        subtitle="Select the tier that matches your goals, from free readers to global publishers."
      />

      <main className="py-15">
        <Container>
          <div className="mx-auto mt-10 flex w-fit items-center gap-1 rounded-full border border-line bg-bg-secondary p-1 text-[13px] font-semibold">
            {(["month", "year"] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setInterval(value)}
                className={cn(
                  "cursor-pointer rounded-full px-5 py-2 transition-colors",
                  interval === value ? "bg-primary text-text-inverse" : "text-text-muted hover:text-text-main",
                )}
              >
                {value === "month" ? "Monthly" : bestSaving ? `Yearly (save ${bestSaving}%)` : "Yearly"}
              </button>
            ))}
          </div>

          <div className="mt-8 grid grid-cols-1 items-stretch gap-6 md:grid-cols-2 xl:grid-cols-4 max-md:mx-auto max-md:max-w-[480px]">
            {PLANS.map((plan) => (
              <div
                key={plan.title}
                className={cn(
                  pricingCard,
                  plan.featured
                    ? "border-primary bg-bg-tertiary shadow-[0_10px_40px_-10px_var(--primary-glow)]"
                    : "border-line bg-bg-secondary",
                )}
              >
                {plan.badge && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-primary px-3.5 py-1 text-[11px] font-bold tracking-[0.5px] whitespace-nowrap text-text-inverse uppercase">
                    {plan.badge}
                  </div>
                )}

                <h3 className="mb-2 font-heading text-[22px] font-bold text-text-main">
                  {plan.title}
                </h3>
                <p className="mb-5 min-h-[40px] text-[13.5px] leading-snug text-text-muted">
                  {plan.desc}
                </p>

                <div className="flex flex-wrap items-baseline gap-x-1.5 font-heading text-text-main">
                  <span className="text-[32px] leading-tight font-extrabold whitespace-nowrap">
                    {interval === "year" && prices[plan.code].year
                      ? formatAud(prices[plan.code].year!)
                      : prices[plan.code].month
                        ? formatAud(prices[plan.code].month!)
                        : plan.price}
                  </span>
                  <span className="text-sm font-medium whitespace-nowrap text-text-muted">
                    {interval === "year" && prices[plan.code].year ? "/ year" : plan.period}
                  </span>
                </div>
                <p className="mt-1 mb-6 min-h-[20px] text-[13px] text-text-muted">
                  {interval === "year" && prices[plan.code].year
                    ? `That's ${formatAud(Math.round(prices[plan.code].year! / 12))} / month, billed yearly`
                    : prices[plan.code].year
                      ? `or ${formatAud(prices[plan.code].year!)} / year${saving(prices[plan.code].month, prices[plan.code].year) ? ` (Save ${saving(prices[plan.code].month, prices[plan.code].year)}%)` : ""}`
                      : null}
                </p>

                <PlanCta
                  code={plan.code}
                  interval={interval}
                  label={plan.cta}
                  variant={plan.variant}
                  freeHref={plan.href}
                />

                <ul className="mt-6 flex flex-1 list-none flex-col gap-3 border-t border-line pt-6">
                  {plan.features.map((feature) => (
                    <li
                      key={feature}
                      className={cn(
                        "pricing-check flex items-start gap-2.5 text-[13.5px] leading-snug",
                        plan.featured && "pricing-check-accent",
                      )}
                    >
                      {feature}
                    </li>
                  ))}
                  {plan.excluded?.map((feature) => (
                    <li
                      key={feature}
                      className="pricing-cross flex items-start gap-2.5 text-[13.5px] leading-snug text-text-muted opacity-60"
                    >
                      {feature}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Container>
      </main>
    </div>
  );
}
