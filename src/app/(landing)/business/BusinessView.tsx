"use client";

import Link from "next/link";
import { useState } from "react";

import { HERO_REVEAL, LandingHero } from "@/components/layout/LandingHero";
import { buttonClasses } from "@/components/ui/Button";
import {
  BarChartIcon,
  BookIcon,
  BriefcaseIcon,
  CheckSquareIcon,
  CreditCardIcon,
  KeyIcon,
  UsersGroupIcon,
} from "@/components/ui/icons";
import { BadgePill, HeroAccent } from "@/components/ui/Primitives";
import { useGsapReveal } from "@/hooks/useGsapReveal";
import { cn } from "@/lib/cn";
import type { OfferedPrices } from "@/lib/lensPrices";
import { EXTRA_SEAT_MONTHLY_CENTS, formatAud, MAX_EXTRA_SEATS, PLANS, type BillingInterval } from "@/lib/plans";
import { PRICING_TEXT } from "@/lib/pricingFeatures";
import { photo, PHOTOS } from "@/lib/photos";

import { PlanCta } from "../pricing/PlanCta";

const INCLUDED_SEATS = PLANS.business.entitlements.includedSeats;
const SEAT_PRICE = formatAud(EXTRA_SEAT_MONTHLY_CENTS);

/** What the Business dashboard (/company) gives a company: shown first on the page. */
const DASHBOARD_FEATURES = [
  {
    icon: UsersGroupIcon,
    title: "Team and user accounts",
    body: `Invite people by email from the dashboard. ${INCLUDED_SEATS} user accounts are included, and you can add more for ${SEAT_PRICE} per user a month whenever you need them.`,
  },
  {
    icon: KeyIcon,
    title: "Roles for everyone",
    body: "The owner runs the team and billing, editors review and publish, and authors write. Each person sees only what their role needs.",
  },
  {
    icon: CheckSquareIcon,
    title: "Your own review queue",
    body: "Your team's articles go to your editor first. They approve and publish, or send an article back, before anything goes out under your name.",
  },
  {
    icon: BarChartIcon,
    title: "Team analytics",
    body: "Reads and engagement across every author in your company in one dashboard, not just your own articles.",
  },
  {
    icon: BriefcaseIcon,
    title: "Branded company profile",
    body: "Your company or organisation appears as the publisher, with its legal name and ABN kept in step with your MYHitch Business profile.",
  },
  {
    icon: CreditCardIcon,
    title: "Billing in one place",
    body: "Monthly or yearly billing, extra users, payment method and invoices, all managed from Manage billing.",
  },
];

/** Professional vs Business, row by row; `null` means the plan doesn't include it. */
const DIFFERENCES: { label: string; professional: string | null; business: string }[] = [
  { label: "Your own pages in the Business magazine", professional: null, business: "Up to 4 a month, designed by you" },
  { label: "Articles", professional: "Unlimited", business: "Unlimited" },
  { label: "Magazine pages per article", professional: "Up to 3", business: "Up to 4" },
  { label: "User accounts", professional: "1 (just you)", business: `${INCLUDED_SEATS} included, then ${SEAT_PRICE} per extra user a month` },
  { label: "Team roles (owner, editor, author)", professional: null, business: "Included" },
  { label: "Your own review queue", professional: null, business: "Your editor approves before publishing" },
  { label: "Analytics", professional: "Advanced, for your own articles", business: "Team dashboard across every author" },
  { label: "Profile", professional: "Author profile", business: "Branded company or organisation profile" },
  { label: "Promotion across MYHitch", professional: "Included", business: "Priority" },
  { label: "Advertising campaign tools", professional: null, business: "Included (separate fees apply)" },
  { label: "Lead generation tools", professional: null, business: "Included" },
  { label: "Support", professional: "Standard", business: "Dedicated account support" },
];

const MAGAZINE_POINTS = [
  "Design it in the Edit Studio, right in your Business dashboard",
  "Your colours, fonts, logo, images, text, key numbers, quotes and buttons",
  "Start from a template, or from last month's page",
  "MYHitch reviews it, then it goes out in that month's issue",
];

const STEPS = [
  {
    title: "Sign in as your company",
    body: "Use the MYHitch account that holds your approved MYHitch Business profile. Lens opens a company account with you as its owner.",
  },
  {
    title: "Activate Lens Business",
    body: "Choose monthly or yearly below and pay securely. Lens Business is on as soon as the payment goes through.",
  },
  {
    title: "Invite your team",
    body: "From your Business dashboard, invite people by email and give each one a role. They join when they sign in.",
  },
  {
    title: "Publish as a team",
    body: "Authors write, your editor reviews and publishes, and you follow the whole team's results in one place.",
  },
];

const sectionHeading = "font-heading text-[28px] leading-[1.25] font-bold tracking-[-0.5px] text-text-main max-[640px]:text-[23px]";

/** Whole percent saved by paying yearly instead of 12 months; 0 when nothing is saved. */
const saving = (month: number | null, year: number | null) => (month && year ? Math.max(0, Math.round((1 - year / (12 * month)) * 100)) : 0);

/** The Lens Business page; [prices] are the prices Lens offers now (page.tsx reads them). */
export function BusinessView({ prices, onBusiness = false }: { prices: OfferedPrices; onBusiness?: boolean }) {
  const rootRef = useGsapReveal<HTMLDivElement>([HERO_REVEAL]);
  const [interval, setInterval] = useState<BillingInterval>("month");
  const business = prices.business;
  const professional = prices.professional;
  const yearlySaving = saving(business.month, business.year);
  const showYear = interval === "year" && !!business.year;

  return (
    <div ref={rootRef}>
      <LandingHero
        image={photo(PHOTOS.analytics, 1800)}
        badge="Lens Business · For companies and teams"
        title={
          <>
            One publishing home <HeroAccent>for your whole team</HeroAccent>
          </>
        }
        subtitle="Lens Business gives your company or organisation its own dashboard on MYHitch Lens: team accounts and roles, your own review before anything is published, team analytics, and up to 4 pages of your own in the monthly Business magazine that you design yourself."
        actions={
          <>
            <a href="#activate" className="lx-btn lx-btn-sky">
              Activate Lens Business
            </a>
            <a href="#dashboard" className="lx-btn lx-btn-ghost">
              See the dashboard
            </a>
          </>
        }
      />

      <main className="py-15">
        <div className="lx-wrap flex flex-col gap-20 max-[640px]:gap-14">
          {/* The dashboard */}
          <section id="dashboard" aria-labelledby="business-dashboard" className="flex scroll-mt-28 flex-col gap-8">
            <div className="flex max-w-[720px] flex-col gap-3">
              <BadgePill className="self-start">The Business dashboard</BadgePill>
              <h2 id="business-dashboard" className={sectionHeading}>
                Everything your team needs, in one dashboard
              </h2>
              <p className="text-[15.5px] leading-[1.8] text-text-muted">
                When Lens Business is on, your company gets its own dashboard. The owner manages the team and billing,
                editors review the team&apos;s work, and authors write and submit, all under your company&apos;s name.
              </p>
            </div>

            <div className="grid grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] items-start gap-8 max-[1024px]:grid-cols-1">
              <DashboardPreview />
              <ul className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
                {DASHBOARD_FEATURES.map(({ icon: Icon, title, body }) => (
                  <li key={title} className="flex flex-col gap-2 rounded-xl border border-line bg-bg-secondary p-5">
                    <span className="flex size-9 items-center justify-center rounded-lg bg-primary-glow text-primary">
                      <Icon className="size-[18px]" />
                    </span>
                    <h3 className="font-heading text-[15px] font-bold text-text-main">{title}</h3>
                    <p className="text-[13px] leading-[1.6] text-text-muted">{body}</p>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* The Business magazine page: the plan's own feature */}
          <section aria-labelledby="business-magazine" className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] items-center gap-10 rounded-2xl border border-line bg-bg-secondary p-10 max-[900px]:grid-cols-1 max-[640px]:p-6">
            <div className="flex flex-col gap-4">
              <BadgePill className="self-start">Only on Lens Business</BadgePill>
              <h2 id="business-magazine" className={sectionHeading}>
                Your own pages in the Business magazine
              </h2>
              <p className="text-[15.5px] leading-[1.8] text-text-muted">
                Each month MYHitch releases the Lens Business magazine, made of pages the companies on Lens Business design
                themselves. Your team still writes articles like every other author; this page is extra, and it&apos;s
                entirely yours.
              </p>
              <ul className="flex flex-col gap-2.5">
                {MAGAZINE_POINTS.map((point) => (
                  <li key={point} className="pricing-check flex items-start gap-2.5 text-[14px] leading-snug">
                    {point}
                  </li>
                ))}
              </ul>
            </div>
            <MagazinePagePreview />
          </section>

          {/* What's different */}
          <section aria-labelledby="business-diff" className="flex flex-col gap-8">
            <div className="flex max-w-[720px] flex-col gap-3">
              <BadgePill className="self-start">What&apos;s different</BadgePill>
              <h2 id="business-diff" className={sectionHeading}>
                Lens Business compared with Lens Professional
              </h2>
              <p className="text-[15.5px] leading-[1.8] text-text-muted">
                Lens Business includes everything in Lens Professional. This is what it adds for a team.
              </p>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-line">
              <table className="w-full min-w-[620px] border-collapse text-left text-[14px]">
                <thead>
                  <tr className="bg-bg-secondary">
                    <th scope="col" className="w-[34%] p-4 font-heading text-[13px] font-bold text-text-muted">
                      &nbsp;
                    </th>
                    <th scope="col" className="w-[30%] p-4 font-heading font-bold text-text-main">
                      Lens Professional
                      <span className="block text-[12.5px] font-medium text-text-muted">
                        {professional.month ? `${formatAud(professional.month)} a month` : ""}
                      </span>
                    </th>
                    <th scope="col" className="w-[36%] bg-primary-glow p-4 font-heading font-bold text-primary">
                      Lens Business
                      <span className="block text-[12.5px] font-medium text-text-muted">
                        {business.month ? `${formatAud(business.month)} a month` : ""}
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {DIFFERENCES.map((row) => (
                    <tr key={row.label} className="border-t border-line">
                      <th scope="row" className="p-4 font-semibold text-text-main">
                        {row.label}
                      </th>
                      <td className="p-4 text-text-muted">
                        {row.professional ?? <span className="opacity-60">Not included</span>}
                      </td>
                      <td className="bg-primary-glow/40 p-4 font-medium text-text-main">{row.business}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* How to activate */}
          <section aria-labelledby="business-how" className="flex flex-col gap-8">
            <div className="flex max-w-[720px] flex-col gap-3">
              <BadgePill className="self-start">How to activate</BadgePill>
              <h2 id="business-how" className={sectionHeading}>
                Up and running in four steps
              </h2>
            </div>
            <ol className="grid grid-cols-4 gap-5 max-[1024px]:grid-cols-2 max-[560px]:grid-cols-1">
              {STEPS.map((step, i) => (
                <li key={step.title} className="flex flex-col gap-2 rounded-xl border border-line bg-bg-secondary p-6">
                  <span className="flex size-8 items-center justify-center rounded-full bg-primary font-heading text-sm font-bold text-text-inverse">
                    {i + 1}
                  </span>
                  <h3 className="font-heading text-[15px] font-bold text-text-main">{step.title}</h3>
                  <p className="text-[13.5px] leading-[1.6] text-text-muted">{step.body}</p>
                </li>
              ))}
            </ol>
          </section>

          {/* Activate */}
          <section
            id="activate"
            aria-labelledby="business-activate"
            className="grid scroll-mt-28 grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-10 rounded-2xl border border-primary/30 bg-primary-glow p-10 max-[900px]:grid-cols-1 max-[640px]:p-6"
          >
            <div className="flex flex-col gap-4">
              <BadgePill className="self-start">Activate</BadgePill>
              <h2 id="business-activate" className={sectionHeading}>
                Turn on Lens Business
              </h2>
              <p className="text-[15px] leading-[1.7] text-text-muted">
                Pay monthly, or yearly and save. You can change or cancel your plan any time in Manage billing.
              </p>

              <div className="flex w-fit items-center gap-1 rounded-full border border-line bg-bg-secondary p-1 text-[13px] font-semibold">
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
                    {value === "month" ? "Monthly" : yearlySaving ? `Yearly (save ${yearlySaving}%)` : "Yearly"}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-baseline gap-x-1.5 font-heading text-text-main">
                <span className="text-[40px] leading-tight font-extrabold whitespace-nowrap">
                  {showYear ? formatAud(business.year!) : business.month ? formatAud(business.month) : "—"}
                </span>
                <span className="text-sm font-medium whitespace-nowrap text-text-muted">{showYear ? "a year" : "a month"}</span>
              </div>
              <p className="-mt-2 min-h-[20px] text-[13px] text-text-muted">
                {showYear
                  ? `That’s ${formatAud(Math.round(business.year! / 12))} a month, billed yearly`
                  : business.year
                    ? `or ${formatAud(business.year)} a year${yearlySaving ? ` (save ${yearlySaving}%)` : ""}`
                    : null}
              </p>

              <div className="max-w-[360px]">
                {onBusiness ? (
                  <div className="flex flex-col gap-2">
                    <p className="text-[13px] font-semibold text-success">Your account is already on Lens Business.</p>
                    <Link href="/company/magazine-page" className={buttonClasses("primary", "md", "w-full")}>
                      Open your magazine page
                    </Link>
                    <Link href="/billing" className="text-[12.5px] font-semibold text-primary hover:underline">
                      Plan &amp; billing
                    </Link>
                  </div>
                ) : (
                  <PlanCta
                    code="business"
                    interval={interval}
                    label="Activate Lens Business"
                    variant="primary"
                    freeHref="/pricing"
                    returnPath="/business"
                  />
                )}
              </div>

              <p className="text-[12.5px] leading-[1.6] text-text-muted">
                No MYHitch Business profile yet, or need more than {INCLUDED_SEATS + MAX_EXTRA_SEATS} users?{" "}
                <Link href="/contact" className="font-semibold text-primary hover:underline">
                  Talk to our team
                </Link>
                . Looking for a plan just for you?{" "}
                <Link href="/pricing" className="font-semibold text-primary hover:underline">
                  See the other plans
                </Link>
                .
              </p>
            </div>

            <ul className="flex list-none flex-col gap-3 rounded-xl border border-line bg-bg-secondary p-6">
              <li className="text-[13.5px] leading-snug font-semibold text-text-main">{PRICING_TEXT.business.lead}</li>
              {PRICING_TEXT.business.features.map((feature) => (
                <li key={feature} className="pricing-check flex items-start gap-2.5 text-[13.5px] leading-snug">
                  {feature}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
    </div>
  );
}

/** A drawn magazine page, to show the kind of page a company designs (illustration only). */
function MagazinePagePreview() {
  return (
    <figure aria-label="Example of a company page in the Business magazine" className="mx-auto w-full max-w-[340px]">
      <div className="flex aspect-[794/1123] flex-col gap-3 rounded-md bg-[#0f1b3d] p-6 text-white shadow-[0_20px_50px_-15px_rgba(15,27,61,0.6)]">
        <span className="flex size-9 items-center justify-center rounded-md bg-white/15">
          <BookIcon className="size-5" />
        </span>
        <p className="font-heading text-[22px] leading-tight font-bold">Your company, your page</p>
        <p className="text-[11px] leading-relaxed text-white/75">Tell readers who you are and what you do, in your own design.</p>
        <div className="h-24 rounded-md bg-gradient-to-br from-[#1fa2d6] to-[#13306b]" />
        <div className="grid grid-cols-3 gap-2">
          {[
            ["25+", "Years"],
            ["1.2k", "Clients"],
            ["9", "Cities"],
          ].map(([v, l]) => (
            <div key={l} className="border-t-2 border-[#ffb020] pt-1.5">
              <p className="font-heading text-[15px] font-extrabold text-[#ffb020]">{v}</p>
              <p className="text-[9px] text-white/70">{l}</p>
            </div>
          ))}
        </div>
        <p className="border-l-2 border-[#ffb020] pl-2 text-[10.5px] text-white/85 italic">“A quote from a client or your founder.”</p>
        <span className="mt-auto self-start rounded-full bg-[#ffb020] px-3 py-1.5 text-[10px] font-bold text-[#0f1b3d]">Visit our website</span>
        <p className="border-t border-white/15 pt-2 text-[8px] tracking-[0.1em] text-white/60 uppercase">Your company · MYHitch Lens Business</p>
      </div>
      <figcaption className="mt-2 text-center text-[11px] text-text-muted">An example page. You design yours.</figcaption>
    </figure>
  );
}

/** A drawn preview of the company dashboard (illustration only, sample data). */
function DashboardPreview() {
  const team = [
    { name: "Alex Morgan", role: "Owner" },
    { name: "Priya Shah", role: "Editor" },
    { name: "Sam Lee", role: "Author" },
    { name: "Jordan Tan", role: "Author" },
  ];
  const queue = [
    { title: "Q3 supply chain outlook", author: "Sam Lee" },
    { title: "What AI means for logistics teams", author: "Jordan Tan" },
  ];
  const bars = [38, 52, 46, 64, 58, 76, 70];

  return (
    <figure
      aria-label="Preview of the Lens Business dashboard, with sample data"
      className="overflow-hidden rounded-2xl border border-line bg-bg-primary shadow-card"
    >
      <div className="flex items-center gap-2 border-b border-line bg-bg-secondary px-4 py-3">
        <span className="size-2.5 rounded-full bg-line" />
        <span className="size-2.5 rounded-full bg-line" />
        <span className="size-2.5 rounded-full bg-line" />
        <span className="ml-3 text-[11.5px] font-semibold text-text-muted">Your company · Business dashboard</span>
      </div>

      <div className="flex flex-col gap-4 p-5">
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Seats used", value: `4 of ${INCLUDED_SEATS}` },
            { label: "Awaiting review", value: "2" },
            { label: "Team reads (30 days)", value: "12.4k" },
          ].map((s) => (
            <div key={s.label} className="rounded-lg border border-line bg-bg-secondary p-3">
              <p className="text-[10.5px] font-semibold tracking-wide text-text-muted uppercase">{s.label}</p>
              <p className="mt-1 font-heading text-lg font-bold text-text-main">{s.value}</p>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3 max-[480px]:grid-cols-1">
          <div className="rounded-lg border border-line bg-bg-secondary p-3">
            <p className="mb-2 text-[11.5px] font-bold text-text-main">Team</p>
            <ul className="flex flex-col gap-1.5">
              {team.map((m) => (
                <li key={m.name} className="flex items-center justify-between gap-2 text-[11.5px]">
                  <span className="truncate text-text-main">{m.name}</span>
                  <span className="rounded bg-bg-tertiary px-1.5 py-0.5 text-[9.5px] font-bold text-text-muted uppercase">
                    {m.role}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border border-line bg-bg-secondary p-3">
            <p className="mb-2 text-[11.5px] font-bold text-text-main">Review queue</p>
            <ul className="flex flex-col gap-2">
              {queue.map((q) => (
                <li key={q.title} className="text-[11.5px]">
                  <p className="truncate font-semibold text-text-main">{q.title}</p>
                  <p className="text-[10.5px] text-text-muted">by {q.author}</p>
                  <div className="mt-1 flex gap-1.5">
                    <span className="rounded bg-primary px-1.5 py-0.5 text-[9.5px] font-bold text-text-inverse">Approve</span>
                    <span className="rounded border border-line px-1.5 py-0.5 text-[9.5px] font-bold text-text-muted">Send back</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="rounded-lg border border-line bg-bg-secondary p-3">
          <p className="mb-2 text-[11.5px] font-bold text-text-main">Team analytics</p>
          <div className="flex h-20 items-end gap-2" aria-hidden="true">
            {bars.map((h, i) => (
              <span key={i} className="flex-1 rounded-t bg-primary/70" style={{ height: `${h}%` }} />
            ))}
          </div>
        </div>
      </div>
      <figcaption className="border-t border-line px-5 py-2.5 text-[11px] text-text-muted">Sample data, for illustration.</figcaption>
    </figure>
  );
}
