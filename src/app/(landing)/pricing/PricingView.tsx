"use client";

import Link from "next/link";
import { useState } from "react";

import { HERO_REVEAL, LandingHero } from "@/components/layout/LandingHero";
import { BriefcaseIcon } from "@/components/ui/icons";
import { photo, PHOTOS } from "@/lib/photos";
import { buttonClasses, type ButtonVariant } from "@/components/ui/Button";
import { Container, HeroAccent } from "@/components/ui/Primitives";
import { useGsapReveal } from "@/hooks/useGsapReveal";
import { cn } from "@/lib/cn";
import type { OfferedPrices } from "@/lib/lensPrices";
import { formatAud, yearlySaving as saving, type BillingInterval, type PlanCode } from "@/lib/plans";
import type { AdProduct } from "@/lib/adCatalog";
import { perArticleText, PRICING_TEXT } from "@/lib/pricingFeatures";
import type { ArticleFees } from "@/lib/publishPackages";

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

/** Pay per publication: Creator and Professional are bought once per approved article (no subscription). */
function perArticlePlans(fees: ArticleFees): Plan[] {
  const text = perArticleText(fees);
  return PLANS.map((p) =>
    p.code === "creator" || p.code === "professional"
      ? {
          ...p,
          ...text[p.code],
          price: formatAud(fees[p.code]),
          period: "per article",
          excluded: undefined,
          cta: "Publish an article",
          href: "/submit",
        }
      : { ...p, excluded: undefined, desc: "Read, write and publish up to 2 articles a month at no cost." },
  );
}

/**
 * The pricing page; [prices], [fees] and [ads] are what Lens offers now (page.tsx reads them). [fees] is null while pay per
 * publication is off.
 */
export function PricingView({ prices, fees, ads }: { prices: OfferedPrices; fees: ArticleFees | null; ads: AdProduct[] }) {
  const perArticle = fees !== null;
  const rootRef = useGsapReveal<HTMLDivElement>([HERO_REVEAL]);
  const [interval, setInterval] = useState<BillingInterval>("month");
  const plans = fees ? perArticlePlans(fees) : PLANS;
  const bestSaving = Math.max(...PLANS.map((p) => saving(prices[p.code].month, prices[p.code].year)));
  const businessMonth = prices.business.month;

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
        subtitle={
          perArticle
            ? "Publish free, or pay once for an article only after MYHitch approves it. No subscription for writers. Prices are in Australian dollars."
            : "Start free, then upgrade when you need more articles and better tools. Prices are in Australian dollars."
        }
      />

      <main className="py-15">
        <Container>
          {!perArticle && (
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
          )}

          <div className="mx-auto mt-8 grid max-w-[1140px] grid-cols-1 items-stretch gap-6 md:grid-cols-2 lg:grid-cols-3 max-md:max-w-[480px]">
            {plans.map((plan) => (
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
                    {perArticle
                      ? plan.price
                      : interval === "year" && prices[plan.code].year
                      ? formatAud(prices[plan.code].year!)
                      : prices[plan.code].month
                        ? formatAud(prices[plan.code].month!)
                        : plan.price}
                  </span>
                  <span className="text-sm font-medium whitespace-nowrap text-text-muted">
                    {!perArticle && interval === "year" && prices[plan.code].year ? "a year" : plan.period}
                  </span>
                </div>
                <p className="mt-1 mb-6 min-h-[20px] text-[13px] text-text-muted">
                  {perArticle
                    ? plan.code === "free"
                      ? "Magazine pages 121–124"
                      : "One-time payment, after approval"
                    : interval === "year" && prices[plan.code].year
                    ? `That’s ${formatAud(Math.round(prices[plan.code].year! / 12))} a month, billed yearly`
                    : prices[plan.code].year
                      ? `or ${formatAud(prices[plan.code].year!)} a year${saving(prices[plan.code].month, prices[plan.code].year) ? ` (save ${saving(prices[plan.code].month, prices[plan.code].year)}%)` : ""}`
                      : null}
                </p>

                {perArticle && plan.code !== "free" ? (
                  <Link href={plan.href} className={buttonClasses(plan.variant, "md", "w-full")}>
                    {plan.cta}
                  </Link>
                ) : (
                  <PlanCta
                    code={plan.code}
                    interval={interval}
                    label={plan.cta}
                    variant={plan.variant}
                    freeHref={plan.href}
                  />
                )}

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
              <h2 className="font-heading text-lg font-bold text-text-main">
                Publishing as a company or team?{perArticle && businessMonth ? ` Lens Business is ${formatAud(businessMonth)} a month.` : ""}
              </h2>
              <p className="mt-1 text-[14px] leading-[1.6] text-text-muted">
                Lens Business gives your organisation its own dashboard: team accounts and roles, your own review
                queue, team analytics and a branded company profile.
                {perArticle ? " 5 users included (AU$5 per extra user a month), up to 4 pages per article, and your team publishes with no per-article fee." : ""}
              </p>
            </div>
            <Link href="/business" className="lx-btn lx-btn-sky shrink-0">
              See Lens Business
            </Link>
          </div>

          {perArticle && (
            <section className="mx-auto mt-12 max-w-[1140px] rounded-2xl border border-line bg-bg-secondary p-6 max-md:max-w-[480px]">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h2 className="font-heading text-lg font-bold text-text-main">Advertise in MYHitch Lens</h2>
                  <p className="mt-1 max-w-[640px] text-[14px] leading-[1.6] text-text-muted">
                    One-time prices per placement, per issue. MYHitch reviews every ad first; once it&apos;s approved, the space is
                    held for you while you pay.
                  </p>
                </div>
                <Link href="/advertise" className="lx-btn lx-btn-sky shrink-0">
                  Place an advertisement
                </Link>
              </div>
              <ul className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {ads.map((ad) => (
                  <li key={ad.format} className="flex items-baseline justify-between gap-3 rounded-lg border border-line bg-bg-primary px-4 py-3 text-[13.5px]">
                    <span className="text-text-main">
                      {ad.label}
                      {ad.businessOnly && <span className="ml-1 text-[11px] text-text-muted">(Business only)</span>}
                    </span>
                    <span className="font-semibold whitespace-nowrap text-text-main">{formatAud(ad.cents)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="mx-auto mt-12 max-w-[640px] text-center">
            <h2 className="mb-2 font-heading text-lg font-bold text-text-main">What are magazine pages?</h2>
            <p className="text-[14.5px] leading-[1.7] text-text-muted">
              {perArticle
                ? "Approved articles can appear in Lens magazine issues. The package you choose for an article sets which pages it can appear on and how many pages it can fill."
                : "Approved articles can appear in Lens magazine issues. Your plan sets which pages your article can appear on and how many pages it can fill."}
            </p>
          </div>
        </Container>
      </main>
    </div>
  );
}
