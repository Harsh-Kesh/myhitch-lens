"use client";

import type { ReactNode } from "react";

import { HERO_REVEAL, LandingHero } from "@/components/layout/LandingHero";
import { photo, PHOTOS } from "@/lib/photos";
import {
  ActivityIcon,
  BarChartIcon,
  BookIcon,
  ColumnsIcon,
  CpuIcon,
  CreditCardIcon,
  FolderIcon,
  PencilIcon,
  PowerIcon,
  SettingsIcon,
  ShieldIcon,
  UsersIcon,
} from "@/components/ui/icons";
import { HeroAccent } from "@/components/ui/Primitives";
import { useGsapReveal } from "@/hooks/useGsapReveal";
import type { OfferedPrices } from "@/lib/lensPrices";
import { formatAud, type PlanCode } from "@/lib/plans";

const specIcon = "size-5 align-middle text-primary";

interface Spec {
  icon: ReactNode;
  title: string;
  intro: string;
  /** Rendered between the intro and the bullet list. */
  extra?: ReactNode;
  bullets: { term: string; text: string }[];
  /** Section 02: its bullets are the plans, with the prices Lens offers now. */
  plans?: true;
}

/** `.workflow-step-pill` */
const stepPill =
  "rounded-[50px] border border-line bg-bg-secondary px-[18px] py-2.5 text-[13px] font-semibold text-text-main";

const EDITORIAL_FLOW = (
  <div className="my-5 flex flex-wrap items-center justify-center gap-3">
    <span className={stepPill}>1. Draft</span>
    <span className="font-bold text-primary">→</span>
    <span className={stepPill}>2. Originality check</span>
    <span className="font-bold text-primary">→</span>
    <span className={stepPill}>3. Editorial review</span>
    <span className="font-bold text-primary">→</span>
    <span className={stepPill}>4. Published or scheduled</span>
  </div>
);

/** Section 02 lists the plans with the prices Lens offers now (lensPrices.ts), so it never drifts from /pricing. */
function planBullets(prices: OfferedPrices): Spec["bullets"] {
  const month = (plan: Exclude<PlanCode, "free">) => {
    const cents = prices[plan].month;
    return cents ? ` (${formatAud(cents)} a month)` : "";
  };
  return [
    { term: "Lens Free (AU$0):", text: "Read public articles and submit up to 2 articles a month." },
    { term: `Lens Creator${month("creator")}:`, text: "Up to 10 articles a month, AI writing help, scheduling and Verified Author badge eligibility." },
    { term: `Lens Professional${month("professional")}:`, text: "Unlimited articles, advanced tools, priority review and earnings." },
    { term: `Lens Business${month("business")}:`, text: "Five team accounts, a branded company profile and lead generation tools." },
  ];
}

const SPECS: Spec[] = [
  {
    icon: <UsersIcon className={specIcon} />,
    title: "Profiles and verification",
    intro: "How readers, verified authors and publishers use Lens.",
    bullets: [
      { term: "Profiles:", text: "Readers set their interests, authors build a portfolio and bio, and companies list as publishers." },
      { term: "Verified authors:", text: "Experts pass academic and professional checks to earn a verified badge." },
      { term: "Author ranking:", text: "Authors earn points from views, positive comments and review history, moving up from Bronze to Silver and Gold." },
    ],
  },
  {
    icon: <CreditCardIcon className={specIcon} />,
    title: "Plans",
    intro: "Four plans set how much you can publish and what you can earn.",
    plans: true,
    bullets: [],
  },
  {
    icon: <PencilIcon className={specIcon} />,
    title: "Writing and uploads",
    intro: "Where authors write, with support for many media types.",
    bullets: [
      { term: "Rich text editor:", text: "Headings, block quotes, code blocks and links." },
      { term: "Word and PDF import:", text: "Drag and drop a file, and Lens fills in the title and text." },
      { term: "Media:", text: "Embed infographics, short videos, audio and PDF references (video needs a paid plan)." },
    ],
  },
  {
    icon: <SettingsIcon className={specIcon} />,
    title: "Editorial workflow",
    intro: "How an article moves from draft to published.",
    extra: EDITORIAL_FLOW,
    bullets: [
      { term: "Verified authors:", text: "Submit a draft, and it is checked straight away for plagiarism and AI-generated text." },
      { term: "Editors:", text: "Review each draft, give feedback, request revisions, or approve it for publishing." },
    ],
  },
  {
    icon: <ColumnsIcon className={specIcon} />,
    title: "Editorial dashboard",
    intro: "Where editors and publisher admins schedule and curate articles.",
    bullets: [
      { term: "Review queue:", text: "One list of drafts, each with its check results and an assigned editor." },
      { term: "Scheduling:", text: "Set a release date and time for each article." },
      { term: "Moderation:", text: "Review comments, resolve disputes and handle flagged content." },
    ],
  },
  {
    icon: <FolderIcon className={specIcon} />,
    title: "Categories",
    intro: "Articles are organised into 11 categories.",
    bullets: [
      { term: "Categories:", text: "AI, Supply Chain, Technology, Business, Finance, Healthcare, Education, Travel, Research, Lifestyle and Community." },
      { term: "Filtering:", text: "Readers filter search results by category tag or category card." },
    ],
  },
  {
    icon: <ActivityIcon className={specIcon} />,
    title: "Earnings",
    intro: "How Lens funds review and pays authors.",
    bullets: [
      { term: "Revenue share:", text: "Verified authors earn a share of revenue based on reading time." },
      { term: "Premium reports:", text: "Publishers can sell premium industry reports." },
      { term: "Ad revenue:", text: "Advertising revenue is shared between Lens and authors." },
    ],
  },
  {
    icon: <CpuIcon className={specIcon} />,
    title: "AI tools",
    intro: "AI that helps authors – it never writes for them.",
    bullets: [
      { term: "Originality checks:", text: "Every submission is checked for plagiarism and AI-generated text, and editors see the results." },
      { term: "Writing help:", text: "Suggestions for grammar, clarity and SEO keywords. The author decides what to keep." },
      { term: "Summaries:", text: "Suggests a short summary of your key points." },
    ],
  },
  {
    icon: <BookIcon className={specIcon} />,
    title: "For readers",
    intro: "What readers get on Lens.",
    bullets: [
      { term: "Reading:", text: "Bookmark, like and comment on articles." },
      { term: "Follow authors:", text: "Follow your favourite verified authors and get notified when they publish." },
      { term: "Comfortable reading:", text: "Typography and spacing designed for easy reading." },
    ],
  },
  {
    icon: <BarChartIcon className={specIcon} />,
    title: "Analytics",
    intro: "Track your reach and subscribers.",
    bullets: [
      { term: "Views and read time:", text: "See total views and how long people read." },
      { term: "Dashboards:", text: "Line and bar charts that update in real time." },
    ],
  },
  {
    icon: <ShieldIcon className={specIcon} />,
    title: "Trust and safety",
    intro: "How Lens protects credibility, copyright and editorial standards.",
    bullets: [
      { term: "Editorial review:", text: "A Lens editor approves every article before it is published." },
      { term: "Copyright reports:", text: "Readers can report copied work, and the Trust & Safety team investigates." },
      { term: "Appeals:", text: "Authors can appeal a moderator’s decision." },
    ],
  },
  {
    icon: <PowerIcon className={specIcon} />,
    title: "MYHitch Integrations",
    intro: "How Lens connects with the rest of MYHitch.",
    bullets: [
      { term: "MYHitch sign-in:", text: "Sign in to Lens with your MYHitch account." },
      { term: "Business hub:", text: "Approved MYHitch businesses open Lens as a company account." },
      { term: "NexBoard Article Exchange:", text: "Reviewed articles can be offered to NexBoard publishers." },
    ],
  },
];

/** `.spec-card` */
const specCard =
  "mb-[30px] rounded-xl border border-line bg-bg-primary p-[30px] shadow-card transition-all duration-300 hover:-translate-y-0.5 hover:border-primary max-[768px]:mb-5 max-[480px]:p-5";

/** The How it works page; [prices] are the plan prices Lens offers now (page.tsx reads them). */
export function FunctionsView({ prices }: { prices: OfferedPrices }) {
  const rootRef = useGsapReveal<HTMLDivElement>([HERO_REVEAL]);

  return (
    <div ref={rootRef}>
      <LandingHero
        image={photo(PHOTOS.analytics, 1800)}
        badge="How it works"
        title={
          <>
            How <HeroAccent>MYHitch Lens</HeroAccent> works
          </>
        }
        subtitle="A closer look at the 12 parts of MYHitch Lens – from profiles and plans to review, publishing, analytics and earnings."
      />

      <main>
        <div className="lx-wrap grid items-start gap-x-[30px] py-10 min-[1100px]:grid-cols-2">
          {SPECS.map((spec, index) => (
            <div key={spec.title} className={specCard}>
              <span className="mb-2 inline-block text-sm font-extrabold tracking-[1px] text-primary uppercase">
                {String(index + 1).padStart(2, "0")}
              </span>
              <h3 className="mb-4 flex items-center gap-2.5 font-heading text-[22px] font-bold text-text-main max-[480px]:text-[19px]">
                <span className="text-2xl">{spec.icon}</span>
                {spec.title}
              </h3>
              <p className="text-[14.5px] leading-[1.6] text-text-muted">{spec.intro}</p>
              {spec.extra}
              <ul className="mt-3 ml-5 flex list-disc flex-col gap-2">
                {(spec.plans ? planBullets(prices) : spec.bullets).map((bullet) => (
                  <li
                    key={bullet.term}
                    className="text-sm leading-[1.6] text-text-muted"
                  >
                    <strong className="text-text-main">{bullet.term}</strong>{" "}
                    {bullet.text}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
