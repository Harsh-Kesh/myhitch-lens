import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { HeroSlider, type Slide } from "@/components/landing/HeroSlider";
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
import { photo, PHOTOS } from "@/lib/photos";

const iconClass = "size-6";

/** The 12 platform specifications rendered in the ecosystem index grid. */
const CAPABILITIES: { icon: ReactNode; title: string; desc: string }[] = [
  {
    icon: <UsersIcon className={iconClass} />,
    title: "Verified profiles",
    desc: "Vetted author profiles and portfolios, ranking tiers from Bronze to Gold, and company publisher accounts.",
  },
  {
    icon: <CreditCardIcon className={iconClass} />,
    title: "Plans for every writer",
    desc: "Four plans – Free, Creator, Professional and Business – from your first article to a full publishing team.",
  },
  {
    icon: <PencilIcon className={iconClass} />,
    title: "Writing workspace",
    desc: "Write in the editor, or upload a Word or PDF file and Lens turns it into a formatted draft.",
  },
  {
    icon: <SettingsIcon className={iconClass} />,
    title: "Originality checks",
    desc: "Every draft is checked for plagiarism and AI-generated text before an editor sees it.",
  },
  {
    icon: <ColumnsIcon className={iconClass} />,
    title: "Editorial dashboard",
    desc: "Editors assign reviewers, schedule releases and moderate comments in one place.",
  },
  {
    icon: <FolderIcon className={iconClass} />,
    title: "11 categories",
    desc: "Articles are organised under Business, Supply Chain, Technology, AI, Healthcare, Education, Travel, Finance, Lifestyle, Research and Community.",
  },
  {
    icon: <ActivityIcon className={iconClass} />,
    title: "Ways to earn",
    desc: "Earn a share of subscription revenue based on reading time, a share of ad revenue, or sell premium reports.",
  },
  {
    icon: <CpuIcon className={iconClass} />,
    title: "AI writing assistant",
    desc: "Suggestions for grammar, summaries and SEO keywords – you decide what to keep.",
  },
  {
    icon: <BookIcon className={iconClass} />,
    title: "For readers",
    desc: "Follow writers, bookmark articles, join the comments, and get personalised alerts and reading history.",
  },
  {
    icon: <BarChartIcon className={iconClass} />,
    title: "Author analytics",
    desc: "Live dashboards show views, reader retention, popular categories and estimated earnings.",
  },
  {
    icon: <ShieldIcon className={iconClass} />,
    title: "Trust and safety",
    desc: "The Lens Trust & Safety team handles reports, copyright claims, appeals and moderation.",
  },
  {
    icon: <PowerIcon className={iconClass} />,
    title: "Part of MYHitch",
    desc: "Sign in with your MYHitch account, and open Lens from the MYHitch business hub and NexBoard.",
  },
];

const TIMELINE = [
  {
    title: "1. Upload your draft",
    desc: "Upload a Word or PDF file, and Lens pulls out the headings and text for you.",
  },
  {
    title: "2. Polish with AI",
    desc: "The AI assistant suggests grammar fixes, a summary and SEO keywords.",
  },
  {
    title: "3. Editorial review",
    desc: "A Lens editor reviews each submission with its plagiarism and AI-text results.",
  },
  {
    title: "4. Publishing",
    desc: "Approved articles are published straight away or on a scheduled date.",
  },
  {
    title: "5. Reach readers and earn",
    desc: "Your article becomes searchable, and you track views and earnings in your dashboard.",
  },
];

const HOME_TITLE = "MYHitch Lens – Publishing Platform for Verified Experts";
const HOME_DESCRIPTION =
  "Publish articles, research and reports as a verified author. Every article gets AI writing help, originality checks and editorial review. Start free.";

export const metadata: Metadata = {
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
  openGraph: { title: HOME_TITLE, description: HOME_DESCRIPTION, siteName: "MYHitch Lens", type: "website" },
};

const HERO: Slide[] = [
  {
    chip: "Trusted Knowledge. Verified Voices.",
    title: "Where Experts Write and AI Refines.",
    dek: "MYHitch Lens is the online publishing platform for verified authors, companies and researchers. Every article gets AI writing help, originality checks and a human editor’s approval before it goes live.",
    image: photo(PHOTOS.writing, 2000),
    primary: { href: "/auth/login?mode=signup", label: "Start publishing free" },
    secondary: { href: "/contact", label: "Talk to our team" },
  },
];

/** Stagger index for `[data-reveal]` (read by the CSS as `--i`). */
const stagger = (i: number) => ({ ["--i" as string]: i });

export default function HomePage() {
  return (
    <main>
      {/* Hero */}
      <section className="lx-portal">
        <div className="lx-wrap">
          <HeroSlider slides={HERO} />
        </div>
      </section>

      {/* Features Showcase Grid (12 Capabilities) */}
      <section className="lx-band lx-band-grey" id="features">
        <div className="lx-wrap">
          <div className="lx-band-head" data-reveal>
            <div>
              <span className="lx-label">Platform</span>
              <h2 className="lx-h2">Everything you need to publish with credibility</h2>
              <p className="lx-lede">
                Twelve tools for writing, review, publishing and earning – each built so readers can trust what they read.
              </p>
            </div>
            <Link href="/functions" className="lx-btn lx-btn-line">
              See how it all works →
            </Link>
          </div>
          <div className="lx-caps">
            {CAPABILITIES.map((capability, i) => (
              <div key={capability.title} className="lx-cap" data-reveal style={stagger(i % 4)}>
                <span className="lx-cap-ic">{capability.icon}</span>
                <h3>{capability.title}</h3>
                <p>{capability.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Platform Workflow Diagram (Editorial Flow) */}
      <section className="lx-band lx-band-navy lx-dark" id="workflow">
        <div className="lx-wrap">
          <div className="lx-band-head" data-reveal>
            <div>
              <span className="lx-label">How publishing works</span>
              <h2 className="lx-h2">From draft to published in five steps</h2>
              <p className="lx-lede">
                Every article follows the same path: upload, AI help, editorial review, publishing and earning.
              </p>
            </div>
            <Link href="/workflow" className="lx-btn lx-btn-ghost">
              See the full workflow →
            </Link>
          </div>
          <ol className="lx-steps">
            {TIMELINE.map((step, index) => (
              <li key={step.title} className="lx-step" data-reveal style={stagger(index)}>
                <i aria-hidden="true">{index + 1}</i>
                <h3>{step.title.replace(/^\d+\.\s*/, "")}</h3>
                <p>{step.desc}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Corporate Partnership Section */}
      <section className="lx-band">
        <div className="lx-wrap">
          <div className="lx-cta lx-dark" data-reveal>
            <div>
              <span className="lx-label">Corporate &amp; Academic Publishing</span>
              <h2 className="lx-h2">Publishing for companies, journals and universities</h2>
              <p className="lx-lede">
                Bring your journal, research team or company department onto MYHitch Lens. Manage your authors, run your
                own review before Lens editors see each article, and handle copyright reports through Trust &amp; Safety.
              </p>
            </div>
            <div className="lx-actions">
              <Link href="/contact?subject=Partnership" className="lx-btn lx-btn-sky">
                Talk to our partnerships team →
              </Link>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
