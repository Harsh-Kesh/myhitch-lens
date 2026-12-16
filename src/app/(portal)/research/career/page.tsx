import type { Metadata } from "next";
import Link from "next/link";

import { buttonClasses } from "@/components/ui/Button";
import { dashCard, dashHeading, EmptyState, StatChip } from "@/components/ui/DashboardKit";
import { BookIcon, BriefcaseIcon, StarBurstIcon, UsersGroupIcon } from "@/components/ui/icons";
import { myPortfolio, opportunityBoard } from "@/lib/research/career";

import { StudioHeader, studioUser } from "../StudioHeader";
import { fmtDate } from "../tones";
import { PortfolioSettings } from "./PortfolioSettings";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Portfolio & career · Research Studio" };

/** The student's portfolio page and CV, and the opportunities board. */
export default async function CareerPage() {
  const u = await studioUser();
  const [p, board] = await Promise.all([myPortfolio(u.userId), opportunityBoard(u.userId)]);
  if (!p) return null;
  return (
    <>
      <StudioHeader title="Portfolio & career" subtitle="Turn your published research into a portfolio page and CV, and find opportunities that fit your work." />
      <div className="mb-5 grid grid-cols-4 gap-4 max-[1100px]:grid-cols-2 max-[560px]:grid-cols-1">
        <StatChip accent icon={<BookIcon className="size-5" />} value={p.publications.length} label="Publications" />
        <StatChip icon={<StarBurstIcon className="size-5" />} value={p.awards.length} label="Awards" />
        <StatChip icon={<UsersGroupIcon className="size-5" />} value={p.peerReviews} label="Peer reviews given" />
        <StatChip icon={<BriefcaseIcon className="size-5" />} value={p.contributorPoints} label={`Contributor score (${p.contributorTier})`} />
      </div>
      <div className="grid grid-cols-[1fr_360px] gap-5 max-[1100px]:grid-cols-1">
        <div className="grid content-start gap-5">
          <section className={dashCard}>
            <h3 className={dashHeading}>Opportunities board</h3>
            <p className="mb-3 text-[12.5px] text-text-muted">Calls for papers, internships and industry projects listed on the Lens Exchange Hub.</p>
            {board.listed.length === 0 ? (
              <EmptyState text="No open opportunities right now. Check back soon." />
            ) : (
              <ul className="grid gap-3">
                {board.listed.map((o) => (
                  <li key={o.id} className="rounded-lg border border-line/70 p-3">
                    <p className="font-semibold text-text-main">{o.title}</p>
                    <p className="text-[12px] text-text-muted">
                      {o.platform}
                      {o.category ? ` · ${o.category}` : ""} · posted {fmtDate(o.postedAt)}
                    </p>
                    <p className="mt-1 line-clamp-3 text-[13px] text-text-main">{o.description}</p>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/exchange" className="mt-3 inline-block text-[13px] font-semibold text-primary">
              Open the Exchange Hub →
            </Link>
          </section>
          <section className={dashCard}>
            <h3 className={dashHeading}>Industry interest in your work</h3>
            {board.interest.length === 0 ? (
              <EmptyState text="When an organisation asks about one of your published papers, it shows here." />
            ) : (
              <ul className="grid gap-2">
                {board.interest.map((c, i) => (
                  <li key={i} className="text-[13px]">
                    <span className="font-semibold text-text-main">{c.organisation ?? "An organisation"}</span> asked about <em>{c.articleTitle}</em>: {c.purpose}
                    <span className="block text-[11.5px] text-text-muted">{fmtDate(c.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className={dashCard}>
            <h3 className={dashHeading}>Mentors and challenges</h3>
            <div className="flex flex-wrap gap-2">
              <Link href="/research/mentors" className={buttonClasses("secondary", "sm")}>
                Find a mentor
              </Link>
              <Link href="/research/events" className={buttonClasses("secondary", "sm")}>
                Research challenges
              </Link>
            </div>
          </section>
        </div>
        <aside className="grid content-start gap-5">
          <section className={dashCard}>
            <h3 className={dashHeading}>Your portfolio</h3>
            <PortfolioSettings portfolioPublic={p.portfolioPublic} education={p.education ?? ""} username={p.username} />
            <div className="mt-4 flex flex-wrap gap-2 border-t border-line/60 pt-3">
              <a className={buttonClasses("primary", "sm")} href="/research-print/cv" target="_blank" rel="noopener">
                Download CV (PDF)
              </a>
              <Link className={buttonClasses("secondary", "sm")} href="/profile">
                Edit bio & skills
              </Link>
            </div>
          </section>
          <section className={dashCard}>
            <h3 className={dashHeading}>Publications</h3>
            {p.publications.length === 0 ? (
              <p className="text-[12.5px] text-text-muted">Published papers appear here and on your portfolio.</p>
            ) : (
              <ul className="grid gap-2">
                {p.publications.slice(0, 8).map((a) => (
                  <li key={a.slug} className="text-[13px]">
                    <span className="font-semibold text-text-main">{a.title}</span>
                    <span className="block text-[11.5px] text-text-muted">
                      {a.contentType}
                      {a.publishedAt ? ` · ${fmtDate(a.publishedAt)}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
