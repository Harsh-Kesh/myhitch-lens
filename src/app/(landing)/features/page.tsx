"use client";

import { useState, type ReactNode } from "react";

import { HERO_REVEAL, LandingHero } from "@/components/layout/LandingHero";
import { photo, PHOTOS } from "@/lib/photos";
import { buttonClasses } from "@/components/ui/Button";
import { FeatureCard, featuresGrid } from "@/components/ui/FeatureCard";
import {
  BarChartIcon,
  CheckCircleIcon,
  CpuIcon,
  DollarSignIcon,
  EditSquareIcon,
  PackageIcon,
  ShieldIcon,
  ShoppingCartIcon,
  UsersGroupIcon,
} from "@/components/ui/icons";
import { BadgePill, Container, HeroAccent } from "@/components/ui/Primitives";
import { useGsapReveal } from "@/hooks/useGsapReveal";
import { cn } from "@/lib/cn";

const featureIcon = "size-6";

const FEATURES = [
  {
    icon: <UsersGroupIcon className={featureIcon} />,
    title: "Verified Contributor Profiles",
    text: "We restrict publishing access to domain experts and corporate profiles who successfully pass credentials vetting procedures. Vetted authors receive a verified badge, build an indexed public portfolio, and rank based on contributions.",
  },
  {
    icon: <EditSquareIcon className={featureIcon} />,
    title: "Rich Ingestion Workspace",
    text: "Submit publications with ease. Our workspace supports uploading Word docs or PDFs, executing direct parsing routines to extract headlines and text. Embed figures, charts, tables and videos directly.",
  },
  {
    icon: <PackageIcon className={featureIcon} />,
    title: "AI Quality Assistant",
    text: "A writing assistant helps with grammar, summaries and SEO keywords, and every submission is checked for plagiarism and AI-generated text before an editor reviews it.",
  },
  {
    icon: <CheckCircleIcon className={featureIcon} />,
    title: "Editorial Vetting Workflow",
    text: "Ensure quality standards with structured editorial boards. Assign drafts to specific editors, write revision requirements, schedule release times, moderate comment feeds, and re-classify categories inside the dashboard.",
  },
  {
    icon: <BarChartIcon className={featureIcon} />,
    title: "Telemetry Analytics",
    text: "Monitor readers' activities in real-time. View SVG charts graphing monthly view trends, reader retention levels, category focus shares, subscriber growth, and estimated revenue payouts.",
  },
  {
    icon: <DollarSignIcon className={featureIcon} />,
    title: "Monetization Hub",
    text: "Authors and publishers monetize their knowledge. Tiers support subscription revenue payouts based on user read times, sponsored posts, paid corporate report downloads, and direct programmatic ad splits.",
  },
];

type BlueprintKey = "chain" | "ai" | "mart";

interface Blueprint {
  tab: string;
  title: string;
  icon: ReactNode;
  desc: string;
  bullets: string[];
  simulatorTitle: string;
  simulator: string;
}

const blueprintIcon = "size-[22px] text-primary";

const BLUEPRINTS: Record<BlueprintKey, Blueprint> = {
  chain: {
    tab: "Review & Originality",
    title: "Editorial Review & Originality Checks",
    icon: <ShieldIcon className={blueprintIcon} />,
    desc: "Every submission is checked for plagiarism and AI-generated text, then reviewed by a Lens editor who approves it, asks for changes, or declines it. Readers can report copyright problems, and authors can appeal decisions.",
    bullets: ["Plagiarism and AI-text checks on submission", "Editor approval before anything is published", "Copyright reports and appeals"],
    simulatorTitle: "HOW A SUBMISSION MOVES",
    simulator: `> Submitted for review
> Originality check: plagiarism and AI text
> Editor review: approve, request changes or decline
> Published, or scheduled for a date`,
  },
  ai: {
    tab: "AI Writing Assistant",
    title: "AI Writing Assistant",
    icon: <CpuIcon className={blueprintIcon} />,
    desc: "Import a Word document into the editor, then get help tightening the writing, drafting a summary and choosing SEO keywords. The assistant suggests; the author decides, and writes the article.",
    bullets: ["Word document import", "Summaries and SEO keyword suggestions", "Grammar and clarity help"],
    simulatorTitle: "WHAT THE ASSISTANT DOES",
    simulator: `> Import: Word document into the editor
> Suggest: a summary for the article
> Suggest: SEO keywords
> The author accepts or ignores each one`,
  },
  mart: {
    tab: "Article Exchange",
    title: "Article Exchange with NexBoard",
    icon: <ShoppingCartIcon className={blueprintIcon} />,
    desc: "Authors can offer articles that passed Lens review to publishers on NexBoard. An agreement is recorded, and a second Lens reviewer confirms it before the article moves.",
    bullets: ["Only reviewed articles can be offered", "Agreements recorded with the publisher", "Two-person confirmation by Lens staff"],
    simulatorTitle: "HOW AN EXCHANGE WORKS",
    simulator: `> Author offers a reviewed article
> The agreement with the publisher is recorded
> A second Lens reviewer confirms it
> The article moves to the publisher`,
  },
};

const BLUEPRINT_ORDER: BlueprintKey[] = ["chain", "ai", "mart"];

export default function FeaturesPage() {
  const mainRef = useGsapReveal<HTMLDivElement>([HERO_REVEAL]);
  const [activeKey, setActiveKey] = useState<BlueprintKey>("chain");
  const active = BLUEPRINTS[activeKey];

  return (
    <div ref={mainRef}>
      <LandingHero
        image={photo(PHOTOS.desk, 1800)}
        badge="Platform Capabilities"
        title={
          <>
            Core Ecosystem <HeroAccent>Features</HeroAccent>
          </>
        }
        subtitle="A breakdown of the specialized capabilities designed for verified experts, academic researchers, and enterprise publishers."
      />

      <main className="py-15">
        <Container>
          <div className={featuresGrid}>
            {FEATURES.map((feature) => (
              <FeatureCard key={feature.title} icon={feature.icon} title={feature.title}>
                {feature.text}
              </FeatureCard>
            ))}
          </div>
        </Container>
      </main>

      {/* Interactive Platform Capabilities Blueprint */}
      <section className="border-y border-line bg-bg-secondary py-20 max-[768px]:py-14">
        <div className="lx-wrap">
          <div className="mb-[50px] text-center max-[768px]:mb-10">
            <BadgePill className="mb-3">Technical Blueprint</BadgePill>
            <h2 className="mb-4 font-heading text-[32px] leading-[1.25] font-extrabold text-text-main max-[768px]:text-[26px] max-[480px]:text-[23px]">
              Interactive Platform Capabilities Explorer
            </h2>
            <p className="mx-auto max-w-[600px] text-base text-text-muted max-[480px]:text-[15px]">
              Select an operational pillar below to explore how our verification
              technology secures journals, ledgers, and publications.
            </p>
          </div>

          <div className="mb-10 flex flex-wrap justify-center gap-3">
            {BLUEPRINT_ORDER.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveKey(key)}
                aria-pressed={key === activeKey}
                className={cn(
                  buttonClasses(
                    "secondary",
                    "md",
                    "px-5 py-2.5 text-[13.5px] max-[560px]:w-full max-[560px]:px-4",
                  ),
                  key === activeKey && "border-primary bg-primary text-white",
                )}
              >
                {BLUEPRINTS[key].tab}
              </button>
            ))}
          </div>

          <div className="grid min-h-[380px] grid-cols-[1fr_1.2fr] items-center gap-10 rounded-xl border border-line bg-bg-primary p-10 max-[992px]:grid-cols-1 max-[768px]:gap-6 max-[768px]:p-6 max-[480px]:p-5">
            {/* Left: details */}
            <div>
              <div className="mb-5 inline-flex size-11 items-center justify-center rounded-full bg-primary-glow">
                {active.icon}
              </div>
              <h3 className="mb-4 font-heading text-2xl leading-[1.25] font-extrabold text-text-main max-[480px]:text-xl">
                {active.title}
              </h3>
              <p className="mb-6 text-sm leading-[1.7] text-text-muted">{active.desc}</p>
              <ul className="list-disc pl-5 text-[13.5px] leading-[2] text-text-muted">
                {active.bullets.map((bullet) => (
                  <li key={bullet}>{bullet}</li>
                ))}
              </ul>
            </div>

            {/* Right: interactive simulator */}
            <div className="flex h-full min-h-[300px] flex-col justify-center gap-4 rounded-lg border border-line bg-bg-secondary p-6 font-mono text-[12.5px] text-text-main max-[480px]:min-h-[240px] max-[480px]:p-4 max-[480px]:text-[11.5px]">
              <div className="flex items-center justify-between gap-2 border-b border-line pb-3 font-bold text-primary">
                <span>{active.simulatorTitle}</span>
                <span className="shrink-0 rounded border border-sky px-1.5 py-0.5 text-[11px] text-sky">
                  ACTIVE
                </span>
              </div>
              <div className="leading-[1.6] break-all whitespace-pre-wrap">
                {active.simulator}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
