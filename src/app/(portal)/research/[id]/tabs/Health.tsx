"use client";

import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import type { CheckStatus } from "@/lib/research/health";
import type { PaperView } from "@/lib/research/papers";

import { runHealthReportAction } from "../../actions";
import { Alert, fmtDate, Muted, Panel, Pill, scoreTone, useAction, type Tone } from "../../ui";

const STATUS: Record<CheckStatus, { tone: Tone; label: string; icon: string }> = {
  pass: { tone: "good", label: "Pass", icon: "✓" },
  warn: { tone: "warn", label: "Check", icon: "!" },
  fail: { tone: "bad", label: "Fix", icon: "✗" },
  info: { tone: "info", label: "Info", icon: "i" },
  pending: { tone: "muted", label: "Running", icon: "…" },
};

/**
 * The paper health report: 14 checks and a readiness score. The student and their supervisors see the same report.
 * AI-text detection is a signal for a conversation, never a verdict, and isn't part of the score.
 */
export function HealthTab({ view, history, canRun, flush, aiConfigured, originalityConfigured }: { view: PaperView; history: { id: string; score: number; createdAt: string }[]; canRun: boolean; flush: () => Promise<boolean>; aiConfigured: boolean; originalityConfigured: boolean }) {
  const router = useRouter();
  const act = useAction();
  const r = view.report;
  const pending = r?.checks.some((c) => c.status === "pending");

  return (
    <div className="grid gap-5">
      <Panel
        title="Paper health report"
        actions={
          canRun && (
            <Button
              disabled={act.pending}
              onClick={async () => {
                await flush();
                void act.run(() => runHealthReportAction(view.id), { done: "Report ready." });
              }}
            >
              {act.pending ? "Checking your paper… (up to a minute)" : r ? "Run again" : "Run the health report"}
            </Button>
          )
        }
      >
        <Muted>
          Checks your citations against your reference list, every DOI against Crossref (including retractions), structure and word limits, figures, ethics statements, claims and statistics, and gives a mock peer review and rubric check.
          {aiConfigured ? " Uses one AI use." : " The AI checks (claims, methods, peer review, rubric) aren't set up on this server, so they're skipped."}
          {originalityConfigured ? " The originality and AI-text scans run in the background and appear here in a few minutes." : " Originality scanning isn't set up on this server yet."}
        </Muted>
        <p className="mt-2 text-[12.5px] text-text-muted">Your supervisors see exactly the same report. The AI-text signal is shown to start a conversation, not to make a judgement, and doesn&apos;t change your score.</p>
        <Alert error={act.error} notice={act.notice} />
      </Panel>

      {!r ? (
        <Muted className="px-1">No report yet.</Muted>
      ) : (
        <>
          <div className="grid grid-cols-[220px_1fr] gap-5 max-[760px]:grid-cols-1">
            <div className="flex flex-col items-center justify-center rounded-xl border border-line/60 bg-bg-secondary p-6 text-center">
              <ScoreRing score={r.score} />
              <p className="mt-2 text-[12.5px] text-text-muted">
                Readiness, run {fmtDate(r.createdAt, true)}
                {r.runByName ? ` by ${r.runByName}` : ""}
              </p>
              {pending && (
                <Button className="mt-3" size="sm" variant="secondary" onClick={() => router.refresh()}>
                  Check for scan results
                </Button>
              )}
            </div>
            <div className="rounded-xl border border-line/60 bg-bg-secondary p-5">
              <p className="mb-2 font-heading text-[15px] font-semibold text-text-main">At a glance</p>
              <div className="flex flex-wrap gap-1.5">
                {r.checks.map((c) => (
                  <a key={c.id} href={`#check-${c.id}`} className="no-underline">
                    <Pill tone={STATUS[c.status].tone}>
                      {STATUS[c.status].icon} {c.title}
                    </Pill>
                  </a>
                ))}
              </div>
              {history.length > 1 && (
                <div className="mt-4">
                  <p className="mb-1 text-[12px] font-semibold text-text-muted uppercase">Score over time</p>
                  <div className="flex items-end gap-1" aria-label="Readiness score history">
                    {[...history].reverse().map((h) => (
                      <div key={h.id} title={`${h.score} on ${fmtDate(h.createdAt)}`} className={cn("w-4 rounded-t", h.score >= 80 ? "bg-success" : h.score >= 60 ? "bg-warning" : "bg-danger")} style={{ height: `${Math.max(6, h.score * 0.6)}px` }} />
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="grid gap-3">
            {r.checks.map((c) => (
              <section id={`check-${c.id}`} key={c.id} className="rounded-xl border border-line/60 bg-bg-secondary p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={cn("flex size-6 items-center justify-center rounded-full text-[12px] font-bold", c.status === "pass" ? "bg-[rgba(5,150,105,0.12)] text-success" : c.status === "fail" ? "bg-[rgba(220,38,38,0.1)] text-danger" : c.status === "warn" ? "bg-[rgba(217,119,6,0.12)] text-warning" : "bg-primary-glow text-primary")}>
                    {STATUS[c.status].icon}
                  </span>
                  <h4 className="font-heading text-[14.5px] font-semibold text-text-main">{c.title}</h4>
                  <Pill tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Pill>
                </div>
                <p className="mt-1.5 text-[13px] leading-relaxed text-text-main">{c.summary}</p>
                {c.items.length > 0 && (
                  <ul className="mt-2 list-disc pl-5 text-[12.5px] leading-relaxed text-text-muted">
                    {c.items.map((it, i) => (
                      <li key={i}>{it}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function ScoreRing({ score }: { score: number }) {
  const tone = scoreTone(score);
  const color = tone === "good" ? "var(--success-color)" : tone === "warn" ? "var(--warning-color)" : "var(--danger-color)";
  const c = 2 * Math.PI * 46;
  return (
    <svg width="120" height="120" viewBox="0 0 120 120" role="img" aria-label={`Readiness score ${score} out of 100`}>
      <circle cx="60" cy="60" r="46" fill="none" stroke="currentColor" strokeOpacity="0.08" strokeWidth="10" />
      <circle cx="60" cy="60" r="46" fill="none" stroke={color} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${(score / 100) * c} ${c}`} transform="rotate(-90 60 60)" />
      <text x="60" y="66" textAnchor="middle" fontSize="28" fontWeight="700" fill="currentColor">
        {score}
      </text>
    </svg>
  );
}
