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
    title: "User Management",
    desc: "Author portfolios, ranking tiers (Bronze to Gold), vetted profiles, and corporate publisher onboarding logs.",
  },
  {
    icon: <CreditCardIcon className={iconClass} />,
    title: "Subscription Tiers",
    desc: "Access-controlled options (Reader, Author, Publisher) supporting payment gateways and analytics telemetry.",
  },
  {
    icon: <PencilIcon className={iconClass} />,
    title: "Submission Workspace",
    desc: "Draft whitepapers inside the rich editor, or upload Word/PDF files to trigger automatic parsing routines.",
  },
  {
    icon: <SettingsIcon className={iconClass} />,
    title: "Vetting Workflows",
    desc: "Structured routes pushing drafts through real-time quality scanning before loading into editor workspaces.",
  },
  {
    icon: <ColumnsIcon className={iconClass} />,
    title: "Editorial Dashboards",
    desc: "Allows moderator compliance boards to assign reviewers, schedule releases, and moderate discussion boards.",
  },
  {
    icon: <FolderIcon className={iconClass} />,
    title: "11 Curated Categories",
    desc: "Publications cataloged under Business, Supply Chain, Technology, AI, Healthcare, Education, Travel, Finance, Lifestyle, Research, and Community.",
  },
  {
    icon: <ActivityIcon className={iconClass} />,
    title: "Ecosystem Monetization",
    desc: "Split ad-share revenue payouts, sell premium reports, or earn direct subscriptions based on user reading durations.",
  },
  {
    icon: <CpuIcon className={iconClass} />,
    title: "AI Quality Assistants",
    desc: "Writing helpers for grammar, summaries and SEO tags, plus plagiarism and AI-text checks on every submission.",
  },
  {
    icon: <BookIcon className={iconClass} />,
    title: "Reader Engagement",
    desc: "Personalized alert dashboards, bookmark collections, comment boards, followed writers, and reading history.",
  },
  {
    icon: <BarChartIcon className={iconClass} />,
    title: "Telemetry Analytics",
    desc: "Interactive SVG dashboards showing view trends, categories interest, payout estimates, and user retention levels.",
  },
  {
    icon: <ShieldIcon className={iconClass} />,
    title: "Governance Bylaws",
    desc: "Reports, copyright claims, appeals and moderation, handled by the Lens Trust & Safety team.",
  },
  {
    icon: <PowerIcon className={iconClass} />,
    title: "MYHitch Integrations",
    desc: "Sign in with your MYHitch account, and open Lens from the MYHitch business hub and NexBoard.",
  },
];

const TIMELINE = [
  {
    title: "1. Draft Ingestion",
    desc: "Upload Word/PDF drafts. Automated parsing extracts outline details.",
  },
  {
    title: "2. AI Optimization",
    desc: "Quality Assistant checks grammar, generates summaries, and handles SEO tags.",
  },
  {
    title: "3. Editorial Review",
    desc: "Lens editors review each submission, alongside plagiarism and AI-text checks.",
  },
  {
    title: "4. Publishing",
    desc: "Approved articles are published straight away or on a scheduled date.",
  },
  {
    title: "5. Readers & Earnings",
    desc: "The article becomes searchable, and its author follows views and earnings in their dashboard.",
  },
];

const HERO: Slide[] = [
  {
    chip: "Vision: Trusted Knowledge. Verified Voices.",
    title: "Where Experts Write and AI Refines.",
    dek: "The publishing platform designed for verified authors, corporate publishers, and high-impact research. Combining rigorous editorial workflows with cutting-edge AI features.",
    image: photo(PHOTOS.writing, 2000),
    primary: { href: "/auth/login?mode=signup", label: "Get Started Today" },
    secondary: { href: "/contact", label: "Contact Support" },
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
              <span className="lx-label">Ecosystem Index</span>
              <h2 className="lx-h2">Core Platform Functions &amp; Vetting Capabilities</h2>
              <p className="lx-lede">
                A verified workspace built strictly to the 12 platform specifications ensuring trust, safe revenue, and
                advanced editorial reviews.
              </p>
            </div>
            <Link href="/functions" className="lx-btn lx-btn-line">
              View Detailed Technical Specifications →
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
              <span className="lx-label">Publication Lifecycle</span>
              <h2 className="lx-h2">The Landscape Workflow Timeline</h2>
              <p className="lx-lede">
                Trace the structural lifecycle of articles as they progress through our vetting, AI optimization, peer
                review, and monetization channels.
              </p>
            </div>
            <Link href="/workflow" className="lx-btn lx-btn-ghost">
              View Detailed Workflow Timeline →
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
              <h2 className="lx-h2">Enterprise Solutions for Modern Publisher Standards</h2>
              <p className="lx-lede">
                Connect your logistics journals, academic institution reviews, or technical departments directly to the
                MYHitch Lens review workflow. Manage your authors, run your own review queue before Lens editors, and
                handle copyright reports through Trust &amp; Safety.
              </p>
            </div>
            <div className="lx-actions">
              <Link href="/contact?subject=Partnership" className="lx-btn lx-btn-sky">
                Get in Touch with our Partnerships Team →
              </Link>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
