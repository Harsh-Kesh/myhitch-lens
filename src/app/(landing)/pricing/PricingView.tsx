"use client";

import Link from "next/link";
import { useState } from "react";

import { HERO_REVEAL, LandingHero } from "@/components/layout/LandingHero";
import { BriefcaseIcon } from "@/components/ui/icons";
import { photo, PHOTOS } from "@/lib/photos";
import { type ButtonVariant } from "@/components/ui/Button";
import { Container, HeroAccent } from "@/components/ui/Primitives";
import { useGsapReveal } from "@/hooks/useGsapReveal";
import { cn } from "@/lib/cn";
import type { OfferedPrices } from "@/lib/lensPrices";
import { formatAud, type BillingInterval, type PlanCode } from "@/lib/plans";
import { PRICING_TEXT } from "@/lib/pricingFeatures";

import { PlanCta } from "./PlanCta";

interface Plan {
  code: PlanCode;
  badge?: string;
  title: string;
  /** Paid plans: their price comes from Lens (lensPrices.ts), not from here. */
  price?: string;
  period: string;
  desc: string;
  /** "Everything in Creator, plus:", shown above the features. */
  lead?: string;
  features: string[];
  excluded?: string[];
  cta: string;
  href: string;
  variant: ButtonVariant;
  featured?: boolean;
}

// Lens Business has its own page (/business): its dashboard, how it differs and where it's activated.
const PLANS: Plan[] = [
  {
    code: "free",
    title: "Lens Free",
    price: "AU$0",
    period: "forever free",
    ...PRICING_TEXT.free,
    excluded: [
      "Video and media embeds",
      "SEO tools",
      "Scheduled publishing",
      "Earn from your articles",
      "More Exchange Hub listings",
      "Business profile",
    ],
    cta: "Start free",
    href: "/auth/login?mode=signup&role=reader",
    variant: "secondary",
  },
  {
    code: "creator",
    title: "Lens Creator",
    period: "a month",
    ...PRICING_TEXT.creator,
    excluded: [
      "Advanced analytics",
      "Earn from your articles",
      "Unlimited Exchange Hub listings",
      "Business profile",
      "Multiple users",
    ],
    cta: "Choose Creator",
    href: "/auth/login?mode=signup&role=author",
    variant: "secondary",
  },
  {
    badge: "Most popular",
    code: "professional",
    title: "Lens Professional",
    period: "a month",
    ...PRICING_TEXT.professional,
    cta: "Choose Professional",
    href: "/auth/login?mode=signup&role=author",
    variant: "primary",
    featured: true,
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
        badge="Pricing"
        title={
          <>
            Publishing plans <HeroAccent>for every writer and team</HeroAccent>
          </>
        }
        subtitle="Start free, then upgrade when you need more articles and better tools. Prices are in Australian dollars."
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

          <div className="mx-auto mt-8 grid max-w-[1140px] grid-cols-1 items-stretch gap-6 md:grid-cols-2 lg:grid-cols-3 max-md:max-w-[480px]">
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
                    {interval === "year" && prices[plan.code].year ? "a year" : plan.period}
                  </span>
                </div>
                <p className="mt-1 mb-6 min-h-[20px] text-[13px] text-text-muted">
                  {interval === "year" && prices[plan.code].year
                    ? `That’s ${formatAud(Math.round(prices[plan.code].year! / 12))} a month, billed yearly`
                    : prices[plan.code].year
                      ? `or ${formatAud(prices[plan.code].year!)} a year${saving(prices[plan.code].month, prices[plan.code].year) ? ` (save ${saving(prices[plan.code].month, prices[plan.code].year)}%)` : ""}`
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
                  {plan.lead && <li className="text-[13.5px] leading-snug font-semibold text-text-main">{plan.lead}</li>}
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

          <div className="mx-auto mt-12 flex max-w-[1140px] items-center gap-5 rounded-2xl border border-line bg-bg-secondary p-6 max-md:max-w-[480px] max-md:flex-col max-md:text-center">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-primary-glow text-primary">
              <BriefcaseIcon className="size-6" />
            </span>
            <div className="flex-1">
              <h2 className="font-heading text-lg font-bold text-text-main">Publishing as a company or team?</h2>
              <p className="mt-1 text-[14px] leading-[1.6] text-text-muted">
                Lens Business gives your organisation its own dashboard: team accounts and roles, your own review
                queue, team analytics and a branded company profile.
              </p>
            </div>
            <Link href="/business" className="lx-btn lx-btn-sky shrink-0">
              See Lens Business
            </Link>
          </div>

          <div className="mx-auto mt-12 max-w-[640px] text-center">
            <h2 className="mb-2 font-heading text-lg font-bold text-text-main">What are magazine pages?</h2>
            <p className="text-[14.5px] leading-[1.7] text-text-muted">
              Approved articles can appear in Lens magazine issues. Your plan sets which pages your article can appear on
              and how many pages it can fill.
            </p>
          </div>
        </Container>
      </main>
    </div>
  );
}
