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
import { formatAud, PLANS } from "@/lib/plans";

const specIcon = "size-5 align-middle text-primary";

interface Spec {
  icon: ReactNode;
  title: string;
  intro: string;
  /** Rendered between the intro and the bullet list. */
  extra?: ReactNode;
  bullets: { term: string; text: string }[];
  /** Its bullets are the plans, with the prices Lens offers now. */
  plans?: true;
}

/** `.workflow-step-pill` */
const stepPill =
  "rounded-[50px] border border-line bg-bg-secondary px-[18px] py-2.5 text-[13px] font-semibold text-text-main";

const EDITORIAL_FLOW = (
  <div className="my-5 flex flex-wrap items-center justify-center gap-3">
    <span className={stepPill}>1. Draft Created</span>
    <span className="font-bold text-primary">→</span>
    <span className={stepPill}>2. AI Validation</span>
    <span className="font-bold text-primary">→</span>
    <span className={stepPill}>3. Editorial Queue</span>
    <span className="font-bold text-primary">→</span>
    <span className={stepPill}>4. Scheduled Publish</span>
  </div>
);

/** The plans with the prices Lens offers now (lensPrices.ts), so they never drift from /pricing. */
function planBullets(prices: OfferedPrices): Spec["bullets"] {
  const name = (plan: keyof OfferedPrices) => {
    const cents = prices[plan].month;
    return `${PLANS[plan].name} (${cents ? `${formatAud(cents)} a month` : "AU$0"}):`;
  };
  return [
    { term: name("free"), text: "Read public articles and submit up to 2 articles a month." },
    { term: name("creator"), text: "Up to 10 articles a month, AI writing help, scheduling and Verified Author badge eligibility." },
    { term: name("professional"), text: "Unlimited articles, advanced tools, priority review and earnings." },
    { term: name("business"), text: "Five team accounts, a branded company profile and lead generation tools." },
  ];
}

const SPECS: Spec[] = [
  {
    icon: <UsersIcon className={specIcon} />,
    title: "User Management",
    intro:
      "Governs how readers, vetted contributors, and publishers interact with the publishing ecosystem.",
    bullets: [
      {
        term: "User Registration & Profiles:",
        text: "Flexible onboarding profiles supporting customized reader interests, author portfolio bios, and corporate publisher listings.",
      },
      {
        term: "Verified Authors:",
        text: "Domain experts go through academic and professional vetting checks to earn a verified contribution checkmark badge.",
      },
      {
        term: "Contributor ranking:",
        text: "Authors earn score points based on article view counts, positive comment reviews, and validation logs, progressing from Bronze to Silver and Gold status tiers.",
      },
    ],
  },
  {
    icon: <CreditCardIcon className={specIcon} />,
    title: "Subscription Plans",
    intro:
      "The foundation of the platform's access control and contributor payout monetization engine.",
    plans: true,
    bullets: [],
  },
  {
    icon: <PencilIcon className={specIcon} />,
    title: "Article Submission",
    intro: "The author's content drafting workspace, supporting diverse media formats.",
    bullets: [
      {
        term: "Rich Text Editor:",
        text: "Features formatted structures, blockquotes, code fences, and links.",
      },
      {
        term: "PDF & Word parser:",
        text: "Features a drag-and-drop file ingestion module that parses documents, automatically loading titles and drafting text.",
      },
      {
        term: "Media Attachments:",
        text: "Full support for embedding infographics, short videos, audio tracks, and PDF research references.",
      },
    ],
  },
  {
    icon: <SettingsIcon className={specIcon} />,
    title: "Editorial Workflow",
    intro: "The lifecycle tracking content progress from draft to public availability.",
    extra: EDITORIAL_FLOW,
    bullets: [
      {
        term: "Vetted Authors:",
        text: "Submit draft documents. AI scanning is triggered instantly to ensure plagiarism is below compliance thresholds.",
      },
      {
        term: "Human Editors:",
        text: "Reviews drafts, provides feedback, requests revisions, or publishes content.",
      },
    ],
  },
  {
    icon: <ColumnsIcon className={specIcon} />,
    title: "Editorial Dashboard",
    intro:
      "The control room for moderators and publisher admins to schedule and curate content feeds.",
    bullets: [
      {
        term: "Review Queue:",
        text: "A centralized queue listing drafts with automated AI quality checkpoints and assignee selectors.",
      },
      {
        term: "Scheduling:",
        text: "Select release dates and times for posts to automate release calendars.",
      },
      {
        term: "Moderation:",
        text: "Review reader comment feeds, resolve disputes, and manage compliance flags.",
      },
    ],
  },
  {
    icon: <FolderIcon className={specIcon} />,
    title: "Content Categories",
    intro:
      "The taxonomical index organizing publications across 11 key operational sectors.",
    bullets: [
      {
        term: "Core Sectors:",
        text: "AI, Supply Chain, Technology, Business, Finance, Healthcare, Education, Travel, Research, Lifestyle, and Community.",
      },
      {
        term: "Dynamic Filtering:",
        text: "Allows readers to instantly filter search results using sector tags or category grid cards.",
      },
    ],
  },
  {
    icon: <ActivityIcon className={specIcon} />,
    title: "Revenue Model",
    intro: "How the ecosystem pays vetting costs and remunerates quality authors.",
    bullets: [
      {
        term: "Payout Engine:",
        text: "Direct revenue shares allocated to verified authors based on reading time metrics.",
      },
      {
        term: "Corporate Reports:",
        text: "Allows publishers to sell premium industry reports under digital token structures.",
      },
      {
        term: "Programmatic Ads:",
        text: "Ad space revenue divided between the platform and content creators.",
      },
    ],
  },
  {
    icon: <CpuIcon className={specIcon} />,
    title: "AI Features",
    intro: "A suite of AI assistants to help format and optimize content.",
    bullets: [
      {
        term: "Originality checks:",
        text: "Every submission is checked for plagiarism and AI-generated text, and editors see the results.",
      },
      {
        term: "Writing help:",
        text: "Suggestions for grammar, clarity and SEO keywords. The author decides what to keep.",
      },
      {
        term: "Summarization:",
        text: "Abstract summarizer generation to outline key bullet points instantly.",
      },
    ],
  },
  {
    icon: <BookIcon className={specIcon} />,
    title: "Reader Features",
    intro: "Enhances engagement and personalization for platform subscribers.",
    bullets: [
      { term: "Reading Options:", text: "Bookmarks, Likes, and comment discussions." },
      {
        term: "Follow Creators:",
        text: "Follow favorite vetted contributors to populate customized notifications feeds.",
      },
      { term: "Preferences:", text: "Tuned typography and spacing for optimal readability." },
    ],
  },
  {
    icon: <BarChartIcon className={specIcon} />,
    title: "Analytics",
    intro: "Telemetry indicators tracking publication reach and subscriber metrics.",
    bullets: [
      {
        term: "Views & Read Time:",
        text: "Tracks individual reading durations and total view graphs.",
      },
      {
        term: "SVG Dashboards:",
        text: "Modern line charts and bar distributions tracking performance metrics in real-time.",
      },
    ],
  },
  {
    icon: <ShieldIcon className={specIcon} />,
    title: "Governance & Policy",
    intro: "Maintains credibility, copyrights, and editorial standards.",
    bullets: [
      {
        term: "Editorial review:",
        text: "A Lens editor approves every article before it is published.",
      },
      {
        term: "Copyright reports:",
        text: "Readers can report copied work, and the Trust & Safety team investigates.",
      },
      {
        term: "Appeals Intake:",
        text: "Dispute tickets allowing authors to appeal moderator rejections.",
      },
    ],
  },
  {
    icon: <PowerIcon className={specIcon} />,
    title: "MYHitch Integrations",
    intro: "How Lens connects with the rest of MYHitch.",
    bullets: [
      {
        term: "MYHitch sign-in:",
        text: "Sign in to Lens with your MYHitch account.",
      },
      {
        term: "Business hub:",
        text: "Approved MYHitch businesses open Lens as a company account.",
      },
      {
        term: "NexBoard Article Exchange:",
        text: "Reviewed articles can be offered to NexBoard publishers.",
      },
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
        badge="Technical Specification Handbook"
        title={
          <>
            Core Platform <HeroAccent>Capabilities</HeroAccent>
          </>
        }
        subtitle="A deep dive into the 12 core requirements, system architectures, and lifecycle operations governing the MYHitch Lens platform."
      />

      <main>
        <div className="lx-wrap grid items-start gap-x-[30px] py-10 min-[1100px]:grid-cols-2">
          {SPECS.map((spec, index) => (
            <div key={spec.title} className={specCard}>
              <span className="mb-2 inline-block text-sm font-extrabold tracking-[1px] text-primary uppercase">
                {String(index + 1).padStart(2, "0")} / Specification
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
