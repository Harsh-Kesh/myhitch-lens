import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { after } from "next/server";

import { auth } from "@/auth";
import { ButtonLink } from "@/components/ui/Button";
import { dashCard, dashHeading, StatChip } from "@/components/ui/DashboardKit";
import { CalendarIcon, FileTextIcon, SparklesIcon, StarBurstIcon } from "@/components/ui/icons";
import { ViewHeader } from "@/components/ui/ViewHeader";
import { cn } from "@/lib/cn";
import { resolveMembership } from "@/lib/institutions";
import { STAGE_LABEL, STAGE_STEPS, STAGE_TONE, stageStep } from "@/lib/research/dashboardRules";
import { sendDueReminders } from "@/lib/research/papers";
import { studentDashboard, studentMembership, type DashPaper, type TodoItem } from "@/lib/research/studentDashboard";
import { studentOnboarded } from "@/lib/studentSignIn";

import { StudentBadge } from "../research/StudentBadge";
import { fmtDate, scoreTone } from "../research/tones";
import { AllowanceMeter, Pill } from "../research/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Student Dashboard" };

/**
 * The home of a university's student: their papers and where each stands, what to do next, deadlines and feedback,
 * peer reviews, published work, opportunities and their portfolio. Access and the AI allowance come through the
 * university, so there is nothing to buy here.
 */
export default async function StudentDashboardPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/login");
  const userId = session.user.id;
  const membership = await studentMembership(userId);
  // Not a student (yet): members of a university who aren't students keep the Research Studio; anyone else goes to
  // the student welcome, which says whether they're waiting for approval, invited, or not matched to a university.
  // A student of a paused university also goes to the welcome, which explains it (and never sends them back here).
  if (!membership) {
    const other = await resolveMembership(userId);
    redirect(other && other.role !== "student" ? "/research" : "/student/welcome");
  }
  if (!(await studentOnboarded(membership.memberId))) redirect("/student/welcome");

  const d = await studentDashboard(userId, membership);
  after(() => sendDueReminders().catch((err) => console.error("[student dashboard] reminders failed", err)));

  const inProgress = d.papers.filter((p) => p.stage !== "published" && p.stage !== "rejected");
  const nextDue = d.deadlines.find((x) => !x.overdue) ?? d.deadlines[0] ?? null;
  const firstName = d.name.split(/\s+/)[0] || "there";

  return (
    <>
      <ViewHeader
        title="Student Dashboard"
        subtitle={`Hi ${firstName}. ${d.department ? `${d.department} · ` : ""}${d.institution.name}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StudentBadge institution={d.institution.name} />
            <ButtonLink href="/research" size="sm">
              + New paper
            </ButtonLink>
          </div>
        }
      />

      <div className="mb-5 grid grid-cols-4 gap-4 max-[1100px]:grid-cols-2 max-[560px]:grid-cols-1">
        <StatChip accent icon={<FileTextIcon className="size-5" />} value={inProgress.length} label="Papers in progress" />
        <StatChip
          icon={<CalendarIcon className="size-5" />}
          value={nextDue ? (nextDue.overdue ? "Overdue" : nextDue.days <= 0 ? "Today" : `${nextDue.days} day${nextDue.days === 1 ? "" : "s"}`) : "–"}
          label="Next deadline"
        />
        <StatChip icon={<SparklesIcon className="size-5" />} value={Math.max(0, d.allowance.limit - d.allowance.used)} label="AI uses left" />
        <StatChip icon={<StarBurstIcon className="size-5" />} value={d.contributor.points} label="Contributor points" />
      </div>

      <div className="grid grid-cols-[1fr_340px] gap-5 max-[1100px]:grid-cols-1">
        <div className="grid min-w-0 content-start gap-5">
          <ContinueCard paper={d.current} />
          <TodoCard items={d.todo} />
          <PapersCard papers={d.papers} />
          <PeerCard peer={d.peer} />
          <PublishedCard published={d.published} />
        </div>

        <aside className="grid min-w-0 content-start gap-5">
          <section className={dashCard}>
            <AllowanceMeter used={d.allowance.used} limit={d.allowance.limit} label={d.allowance.label} resetsAt={d.allowance.resetsAt} />
            <p className="mt-4 border-t border-line/60 pt-3 text-[12.5px] leading-relaxed text-text-muted">
              Your Research Studio access is <strong className="text-text-main">free through {d.institution.name}</strong>. Your university sets the monthly AI
              allowance, and your papers are published through it.
            </p>
          </section>

          <section className={dashCard}>
            <h3 className={dashHeading}>Deadlines</h3>
            {d.deadlines.length === 0 ? (
              <p className="text-[12.5px] text-text-muted">No due dates yet. Your supervisor sets them on each paper.</p>
            ) : (
              <ul className="grid grid-cols-1 gap-2.5">
                {d.deadlines.slice(0, 5).map((x) => (
                  <li key={x.paperId} className="flex items-start justify-between gap-3 text-[13px]">
                    <Link href={`/research/${x.paperId}`} className="min-w-0 truncate font-semibold text-text-main hover:text-primary">
                      {x.title}
                    </Link>
                    <span className={cn("shrink-0 text-[12px] font-semibold", x.overdue ? "text-danger" : x.days <= 3 ? "text-warning" : "text-text-muted")}>
                      {x.overdue ? "Overdue" : fmtDate(x.dueAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={dashCard}>
            <h3 className={dashHeading}>Suggested guide</h3>
            <Link href={`/research/guides/${d.guide.slug}`} className="text-[14px] font-semibold text-text-main hover:text-primary">
              {d.guide.title}
            </Link>
            <p className="mt-1 text-[12.5px] leading-relaxed text-text-muted">{d.guide.summary}</p>
            <p className="mt-2 text-[11.5px] text-text-muted">
              {d.guide.minutes} min read · {d.guide.reason}
            </p>
            <Link href="/research/guides" className="mt-3 inline-block text-[12.5px] font-semibold text-primary">
              All guides →
            </Link>
          </section>

          <section className={dashCard}>
            <h3 className={dashHeading}>My portfolio</h3>
            <div className="mb-1.5 flex items-baseline justify-between text-[12.5px]">
              <span className="font-semibold text-text-main">{d.portfolio.percent}% complete</span>
              <span className="text-text-muted">{d.portfolio.public ? "Public" : "Private"}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-bg-tertiary">
              <div className="h-full rounded-full bg-primary" style={{ width: `${d.portfolio.percent}%` }} />
            </div>
            {d.portfolio.items.some((i) => !i.done) && (
              <ul className="mt-3 grid gap-1 text-[12.5px] text-text-muted">
                {d.portfolio.items
                  .filter((i) => !i.done)
                  .slice(0, 4)
                  .map((i) => (
                    <li key={i.label}>○ Add: {i.label}</li>
                  ))}
              </ul>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <ButtonLink href="/research/career" variant="secondary" size="sm">
                Edit portfolio
              </ButtonLink>
              <ButtonLink href="/research-print/cv" variant="secondary" size="sm">
                CV
              </ButtonLink>
              {d.portfolio.public && d.portfolio.username && (
                <ButtonLink href={`/students/${d.portfolio.username}`} variant="secondary" size="sm">
                  Public page
                </ButtonLink>
              )}
            </div>
          </section>

          <section className={dashCard}>
            <h3 className={dashHeading}>Coming up</h3>
            {d.events.length === 0 ? (
              <p className="text-[12.5px] text-text-muted">No webinars or challenges scheduled.</p>
            ) : (
              <ul className="grid gap-2.5">
                {d.events.map((e) => (
                  <li key={e.id} className="text-[13px]">
                    <span className="font-semibold text-text-main">{e.title}</span>
                    <span className="block text-[11.5px] text-text-muted">
                      {e.kind === "challenge" ? "Challenge" : e.kind === "workshop" ? "Workshop" : "Webinar"}
                      {e.startsAt ? ` · ${fmtDate(e.startsAt, true)}` : ""}
                      {e.kind === "challenge" && e.endsAt ? ` · closes ${fmtDate(e.endsAt)}` : ""}
                      {e.myEntry ? " · entered" : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/research/events" className="mt-3 inline-block text-[12.5px] font-semibold text-primary">
              All events →
            </Link>
          </section>

          <section className={dashCard}>
            <h3 className={dashHeading}>Opportunities</h3>
            {d.interest.length > 0 && (
              <ul className="mb-3 grid gap-2">
                {d.interest.map((i, n) => (
                  <li key={n} className="rounded-lg bg-primary-glow px-3 py-2 text-[12.5px] text-text-main">
                    <strong>{i.organisation ?? "An organisation"}</strong> is interested in &ldquo;{i.articleTitle}&rdquo;
                  </li>
                ))}
              </ul>
            )}
            {d.opportunities.length === 0 ? (
              <p className="text-[12.5px] text-text-muted">No opportunities listed right now.</p>
            ) : (
              <ul className="grid gap-2">
                {d.opportunities.map((o) => (
                  <li key={o.id} className="text-[13px]">
                    <span className="font-semibold text-text-main">{o.title}</span>
                    <span className="block text-[11.5px] text-text-muted">
                      {o.platform}
                      {o.category ? ` · ${o.category}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {d.mentors.length > 0 && (
              <>
                <h4 className="mt-4 mb-2 text-[12px] font-semibold text-text-muted uppercase">Mentors</h4>
                <ul className="grid gap-2">
                  {d.mentors.map((m) => (
                    <li key={m.userId} className="text-[13px]">
                      <span className="font-semibold text-text-main">{m.name}</span>
                      {m.match && <Pill tone="good" className="ml-2">Matches your topic</Pill>}
                      <span className="block text-[11.5px] text-text-muted">{m.topics.join(", ") || m.department || "Staff mentor"}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <div className="mt-3 flex flex-wrap gap-3 text-[12.5px] font-semibold">
              <Link href="/research/career" className="text-primary">
                Opportunities →
              </Link>
              <Link href="/research/mentors" className="text-primary">
                Mentors →
              </Link>
            </div>
          </section>
        </aside>
      </div>
    </>
  );
}

function stepHref(p: DashPaper): string {
  if (!p.next.inStudio && p.article) return `/submit?draft=${p.article.id}`;
  return `/research/${p.id}?tab=${p.next.tab}`;
}

function Progress({ paper }: { paper: DashPaper }) {
  const at = stageStep(paper.stage);
  const done = paper.stage === "published";
  return (
    <ol className="flex items-center gap-1.5" aria-label={`Stage: ${STAGE_LABEL[paper.stage]}`}>
      {STAGE_STEPS.map((label, i) => (
        <li key={label} className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={cn("h-1.5 rounded-full", i < at || done ? "bg-primary" : i === at ? (paper.stage === "returned" || paper.stage === "changes" || paper.stage === "rejected" ? "bg-danger" : "bg-primary/50") : "bg-bg-tertiary")} />
          <span className={cn("truncate text-[10.5px]", i === at ? "font-semibold text-text-main" : "text-text-muted")}>{label}</span>
        </li>
      ))}
    </ol>
  );
}

function ContinueCard({ paper }: { paper: DashPaper | null }) {
  if (!paper) {
    return (
      <section className={dashCard}>
        <h3 className={dashHeading}>Start your first paper</h3>
        <p className="text-[13px] leading-relaxed text-text-muted">
          Choose a template (research paper, thesis chapter, literature review, lab report and more), add your sources, and write with an AI coach that
          explains and checks but never writes for you.
        </p>
        <ButtonLink href="/research" className="mt-4">
          Start a paper
        </ButtonLink>
      </section>
    );
  }
  const pct = paper.targetWords > 0 ? Math.min(100, Math.round((paper.words / paper.targetWords) * 100)) : 0;
  return (
    <section className={dashCard}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11.5px] font-semibold text-text-muted uppercase">Continue · {paper.templateName}</p>
          <h3 className="mt-0.5 font-heading text-[18px] font-semibold text-text-main">{paper.title}</h3>
          {paper.role === "coauthor" && <p className="text-[12px] text-text-muted">Co-authoring with {paper.ownerName}</p>}
        </div>
        <Pill tone={STAGE_TONE[paper.stage]}>{STAGE_LABEL[paper.stage]}</Pill>
      </div>

      <Progress paper={paper} />

      <div className="mt-4 grid grid-cols-3 gap-3 max-[640px]:grid-cols-1">
        <div>
          <p className="text-[11.5px] text-text-muted">Words</p>
          <p className="text-[14px] font-semibold text-text-main">
            {paper.words.toLocaleString("en-AU")}
            {paper.targetWords > 0 && <span className="font-normal text-text-muted"> / {paper.targetWords.toLocaleString("en-AU")}+</span>}
          </p>
          {paper.targetWords > 0 && (
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-bg-tertiary">
              <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
            </div>
          )}
        </div>
        <div>
          <p className="text-[11.5px] text-text-muted">Readiness</p>
          <p className="text-[14px] font-semibold">
            {paper.score === null ? <span className="text-text-muted">No report yet</span> : <Pill tone={scoreTone(paper.score)}>{paper.score} / 100{paper.scoreFresh ? "" : " · old"}</Pill>}
          </p>
        </div>
        <div>
          <p className="text-[11.5px] text-text-muted">Supervisor</p>
          <p className="truncate text-[13px] font-semibold text-text-main">{paper.supervisors.join(", ") || <span className="font-normal text-text-muted">Not added</span>}</p>
        </div>
      </div>

      <div className="mt-4 rounded-lg border border-primary/30 bg-primary-glow px-4 py-3">
        <p className="text-[13.5px] font-semibold text-text-main">Next: {paper.next.label}</p>
        <p className="mt-0.5 text-[12.5px] text-text-muted">{paper.next.detail}</p>
      </div>

      {paper.topIssues.length > 0 && (
        <div className="mt-4">
          <p className="mb-1.5 text-[12px] font-semibold text-text-muted uppercase">From your latest health report</p>
          <ul className="grid gap-1.5">
            {paper.topIssues.map((i) => (
              <li key={i.id} className="flex items-start gap-2 text-[12.5px]">
                <Pill tone={i.status === "fail" ? "bad" : "warn"}>{i.status === "fail" ? "Fix" : "Check"}</Pill>
                <span className="text-text-main">
                  <strong>{i.title}:</strong> {i.summary}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <ButtonLink href={stepHref(paper)}>Continue</ButtonLink>
        <ButtonLink href={`/research/${paper.id}`} variant="secondary">
          Open paper
        </ButtonLink>
      </div>
    </section>
  );
}

const TODO_TONE: Record<TodoItem["kind"], "bad" | "warn" | "info" | "good" | "muted"> = {
  overdue: "bad",
  returned: "bad",
  changes: "bad",
  due: "warn",
  suggestions: "warn",
  submitting: "warn",
  approved: "good",
  peer_review: "info",
  challenge: "info",
  mentor: "good",
  declaration: "warn",
};

const TODO_LABEL: Record<TodoItem["kind"], string> = {
  overdue: "Overdue",
  returned: "Returned",
  changes: "Changes",
  due: "Due soon",
  suggestions: "Feedback",
  submitting: "Submit",
  approved: "Approved",
  peer_review: "Review",
  challenge: "Challenge",
  mentor: "Mentor",
  declaration: "AI declaration",
};

function TodoCard({ items }: { items: TodoItem[] }) {
  return (
    <section className={dashCard}>
      <h3 className={dashHeading}>
        To do
        {items.length > 0 && <Pill tone="info">{items.length}</Pill>}
      </h3>
      {items.length === 0 ? (
        <p className="text-[13px] text-text-muted">You&apos;re all caught up.</p>
      ) : (
        <ul className="divide-y divide-line/60">
          {items.slice(0, 8).map((t, i) => (
            <li key={i}>
              <Link href={t.href} className="flex items-center gap-3 py-2.5 text-[13px] text-text-main hover:text-primary">
                <Pill tone={TODO_TONE[t.kind]} className="w-[104px] shrink-0 justify-center">
                  {TODO_LABEL[t.kind]}
                </Pill>
                <span className="min-w-0">{t.text}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PapersCard({ papers }: { papers: DashPaper[] }) {
  return (
    <section className={dashCard}>
      <div className="mb-4 flex items-center justify-between gap-2">
        <h3 className={cn(dashHeading, "mb-0")}>My papers</h3>
        <Link href="/research" className="text-[12.5px] font-semibold text-primary">
          Research Studio →
        </Link>
      </div>
      {papers.length === 0 ? (
        <p className="text-[13px] text-text-muted">No papers yet.</p>
      ) : (
        <ul className="divide-y divide-line/60">
          {papers.slice(0, 8).map((p) => (
            <li key={p.id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 py-3 max-[640px]:grid-cols-1">
              <div className="min-w-0">
                <Link href={`/research/${p.id}`} className="block truncate text-[13.5px] font-semibold text-text-main hover:text-primary">
                  {p.title}
                </Link>
                <span className="text-[11.5px] text-text-muted">
                  {p.templateName} · {p.words.toLocaleString("en-AU")} words
                  {p.supervisors.length ? ` · ${p.supervisors.join(", ")}` : ""}
                  {p.dueAt ? ` · due ${fmtDate(p.dueAt)}` : ""}
                  {p.role === "coauthor" ? ` · with ${p.ownerName}` : ""}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {p.openFeedback > 0 && <Pill tone="warn">{p.openFeedback} feedback</Pill>}
                {p.score !== null && <Pill tone={scoreTone(p.score)}>{p.score}</Pill>}
                <Pill tone={STAGE_TONE[p.stage]}>{STAGE_LABEL[p.stage]}</Pill>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PeerCard({ peer }: { peer: { toReview: { paperId: string; title: string; author: string }[]; given: number; helpful: number; points: number } }) {
  return (
    <section className={dashCard}>
      <div className="mb-4 flex items-center justify-between gap-2">
        <h3 className={cn(dashHeading, "mb-0")}>Peer review</h3>
        <Link href="/research/circles" className="text-[12.5px] font-semibold text-primary">
          Review circles →
        </Link>
      </div>
      <div className="mb-3 grid grid-cols-3 gap-3 text-center">
        <div className="rounded-lg bg-bg-tertiary px-2 py-2">
          <p className="font-heading text-[18px] font-semibold text-text-main">{peer.given}</p>
          <p className="text-[11px] text-text-muted">Reviews given</p>
        </div>
        <div className="rounded-lg bg-bg-tertiary px-2 py-2">
          <p className="font-heading text-[18px] font-semibold text-text-main">{peer.helpful}</p>
          <p className="text-[11px] text-text-muted">Marked helpful</p>
        </div>
        <div className="rounded-lg bg-bg-tertiary px-2 py-2">
          <p className="font-heading text-[18px] font-semibold text-text-main">{peer.points}</p>
          <p className="text-[11px] text-text-muted">Points earned</p>
        </div>
      </div>
      {peer.toReview.length === 0 ? (
        <p className="text-[12.5px] text-text-muted">No classmates&apos; papers waiting for your review.</p>
      ) : (
        <ul className="grid gap-2">
          {peer.toReview.map((r) => (
            <li key={r.paperId} className="flex items-center justify-between gap-3 text-[13px]">
              <span className="min-w-0 truncate">
                <span className="font-semibold text-text-main">{r.title}</span> <span className="text-text-muted">by {r.author}</span>
              </span>
              <ButtonLink href={`/research/${r.paperId}?tab=peer`} variant="secondary" size="sm">
                Review
              </ButtonLink>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PublishedCard({ published }: { published: { articleId: string; slug: string; title: string; views: number; publishedAt: string | null; paperId: string | null; award: string | null }[] }) {
  if (published.length === 0) return null;
  return (
    <section className={dashCard}>
      <h3 className={dashHeading}>Published</h3>
      <ul className="divide-y divide-line/60">
        {published.map((a) => (
          <li key={a.articleId} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <Link href={`/article?id=${a.articleId}`} className="block truncate text-[13.5px] font-semibold text-text-main hover:text-primary">
                {a.title}
              </Link>
              <span className="text-[11.5px] text-text-muted">
                {a.publishedAt ? fmtDate(a.publishedAt) : ""} · {a.views.toLocaleString("en-AU")} view{a.views === 1 ? "" : "s"}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {a.award && <Pill tone="good">★ {a.award}</Pill>}
              {a.paperId && (
                <ButtonLink href={`/research-print/certificate/${a.paperId}`} variant="secondary" size="sm">
                  Certificate
                </ButtonLink>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
