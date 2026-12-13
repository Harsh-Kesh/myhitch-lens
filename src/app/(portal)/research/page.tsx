import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";

import { ButtonLink } from "@/components/ui/Button";
import { dashCard, dashHeading, StatChip } from "@/components/ui/DashboardKit";
import { BookIcon, CalendarIcon, FileTextIcon, SparklesIcon } from "@/components/ui/icons";
import { aiAllowanceFor } from "@/lib/research/allowance";
import { eventsFor } from "@/lib/research/community";
import { GUIDES } from "@/lib/research/guides";
import { listMyPapers, sendDueReminders } from "@/lib/research/papers";

import { NewPaper } from "./NewPaper";
import { PaperList } from "./PaperList";
import { StudioHeader, studioUser } from "./StudioHeader";
import { fmtDate } from "./tones";
import { AllowanceMeter } from "./ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Research Studio" };

/** Research Studio home: the student's papers, AI allowance, new paper, what's coming up. */
export default async function ResearchHome() {
  const u = await studioUser();
  const [papers, allowance, events] = await Promise.all([listMyPapers(u.userId), aiAllowanceFor(u.userId), eventsFor(u.userId)]);
  // Due-date reminders: cheap and idempotent, so any Studio visit can send the ones that are due.
  after(() => sendDueReminders().catch((err) => console.error("[research] reminders failed", err)));

  const scored = papers.own.filter((p) => p.score !== null);
  const avg = scored.length ? Math.round(scored.reduce((n, p) => n + (p.score ?? 0), 0) / scored.length) : null;
  const inst = u.membership?.institution;

  return (
    <>
      <StudioHeader title="Research Studio" subtitle="Write research papers and articles with templates, real references, an AI coach that never writes for you, and a health report before you submit." />

      <div className="mb-5 grid grid-cols-4 gap-4 max-[1100px]:grid-cols-2 max-[560px]:grid-cols-1">
        <StatChip accent icon={<FileTextIcon className="size-5" />} value={papers.own.length} label="My papers" />
        <StatChip icon={<BookIcon className="size-5" />} value={papers.shared.length} label="Co-authoring" />
        <StatChip icon={<SparklesIcon className="size-5" />} value={Math.max(0, allowance.limit - allowance.used)} label="AI uses left" />
        <StatChip icon={<CalendarIcon className="size-5" />} value={avg ?? "–"} label="Avg readiness" />
      </div>

      <div className="mb-5">
        <NewPaper />
      </div>

      <div className="grid grid-cols-[1fr_320px] gap-5 max-[1100px]:grid-cols-1">
        <div className="grid content-start gap-5">
          <section className={dashCard}>
            <h3 className={dashHeading}>My papers</h3>
            <PaperList papers={papers.own} empty="No papers yet. Start one from a template above." />
          </section>
          {papers.shared.length > 0 && (
            <section className={dashCard}>
              <h3 className={dashHeading}>Co-authoring</h3>
              <PaperList papers={papers.shared} showOwner empty="" />
            </section>
          )}
          {papers.supervising.length > 0 && (
            <section className={dashCard}>
              <h3 className={dashHeading}>Supervising</h3>
              <PaperList papers={papers.supervising.slice(0, 5)} showOwner showRole empty="" />
              {papers.supervising.length > 5 && (
                <Link href="/research/supervising" className="mt-3 inline-block text-[13px] font-semibold text-primary">
                  All {papers.supervising.length} papers →
                </Link>
              )}
            </section>
          )}
        </div>

        <aside className="grid content-start gap-5">
          <section className={dashCard}>
            <AllowanceMeter used={allowance.used} limit={allowance.limit} label={allowance.label} resetsAt={allowance.resetsAt} />
            <div className="mt-4 border-t border-line/60 pt-3 text-[12.5px] leading-relaxed text-text-muted">
              {inst ? (
                <p>
                  Your Research Studio access is <strong className="text-text-main">free through {inst.name}</strong>. Your university sets the monthly AI allowance.
                </p>
              ) : (
                <>
                  <p>Studying at a university? When it joins Lens Academic, students get the Studio free with a monthly AI allowance.</p>
                  <p className="mt-2">
                    Or <Link href="/billing" className="font-semibold text-primary">upgrade your plan</Link> for more AI uses.{" "}
                    <Link href="/lens-academic" className="font-semibold text-primary">About Lens Academic</Link>
                  </p>
                </>
              )}
            </div>
          </section>

          <section className={dashCard}>
            <h3 className={dashHeading}>Coming up</h3>
            {events.length === 0 ? (
              <p className="text-[12.5px] text-text-muted">No webinars or challenges scheduled.</p>
            ) : (
              <ul className="grid gap-2.5">
                {events.slice(0, 4).map((e) => (
                  <li key={e.id} className="text-[13px]">
                    <span className="font-semibold text-text-main">{e.title}</span>
                    <span className="block text-[11.5px] text-text-muted">
                      {e.kind === "challenge" ? "Challenge" : e.kind === "workshop" ? "Workshop" : "Webinar"}
                      {e.startsAt ? ` · ${fmtDate(e.startsAt, true)}` : ""}
                      {e.kind === "challenge" && e.endsAt ? ` · closes ${fmtDate(e.endsAt)}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <ButtonLink href="/research/events" variant="secondary" size="sm" className="mt-3">
              All events
            </ButtonLink>
          </section>

          <section className={dashCard}>
            <h3 className={dashHeading}>Guides</h3>
            <ul className="grid gap-2">
              {GUIDES.slice(0, 5).map((g) => (
                <li key={g.slug}>
                  <Link href={`/research/guides/${g.slug}`} className="text-[13px] font-semibold text-text-main hover:text-primary">
                    {g.title}
                  </Link>
                  <span className="block text-[11.5px] text-text-muted">{g.minutes} min read</span>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </>
  );
}
