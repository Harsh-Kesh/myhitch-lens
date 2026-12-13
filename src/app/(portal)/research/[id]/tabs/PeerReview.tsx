"use client";

import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { formControl, formLabel } from "@/components/ui/Form";
import { cn } from "@/lib/cn";
import type { PaperView } from "@/lib/research/papers";

import { rateReviewAction, submitPeerReviewAction } from "../../actions";
import { Alert, fmtDate, Muted, Panel, Pill, useAction } from "../../ui";

// Mirrors REVIEW_CRITERIA in lib/research/community.ts (server-only).
const CRITERIA = [
  { id: "clarity", name: "Clarity", help: "Is the question clear, and does the paper answer it?" },
  { id: "method", name: "Method", help: "Is the approach suitable and described well enough to repeat?" },
  { id: "evidence", name: "Evidence", help: "Are claims supported by data or cited sources?" },
  { id: "writing", name: "Writing", help: "Structure, flow, tone and referencing." },
] as const;

/** Peer review circles: classmates review with a short rubric; helpful reviews earn Contributor Score points. */
export function PeerReviewTab({ view }: { view: PaperView }) {
  const isPeer = view.myRole === "peer";
  const mine = view.peerReviews.find((r) => r.reviewerId === view.me);
  const canRate = view.abilities.includes("publish");

  return (
    <div className="grid gap-5">
      {isPeer && <ReviewForm paperId={view.id} existing={mine} />}
      <Panel title={isPeer ? "Your review" : `Peer reviews (${view.peerReviews.length})`}>
        {!isPeer && <Muted className="mb-3">Reviews from your circle. Mark the ones that helped: the reviewer earns Contributor Score points.</Muted>}
        {view.peerReviews.length === 0 ? (
          <Muted>{isPeer ? "You haven't reviewed this paper yet." : view.circleId ? "No reviews yet." : "Share the paper with a circle (People tab) to get peer reviews."}</Muted>
        ) : (
          <ul className="grid gap-3">
            {view.peerReviews.map((r) => (
              <ReviewCard key={r.id} r={r} paperId={view.id} canRate={canRate} />
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function ReviewCard({ r, paperId, canRate }: { r: PaperView["peerReviews"][number]; paperId: string; canRate: boolean }) {
  const act = useAction();
  return (
    <li className="rounded-lg border border-line/70 p-3">
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-text-muted">
        <span className="font-semibold text-text-main">{r.reviewerName}</span>
        <span>{fmtDate(r.createdAt)}</span>
        {r.helpful === true && <Pill tone="good">Helpful</Pill>}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {CRITERIA.map((c) => (
          <Pill key={c.id} tone="info">
            {c.name} {r.scores[c.id] ?? "–"}/5
          </Pill>
        ))}
      </div>
      <p className="mt-2 text-[13px] text-text-main">
        <strong>Strengths:</strong> {r.strengths}
      </p>
      <p className="mt-1 text-[13px] text-text-main">
        <strong>To improve:</strong> {r.improvements}
      </p>
      {canRate && (
        <div className="mt-2 flex gap-2">
          <Button size="sm" variant={r.helpful === true ? "primary" : "secondary"} disabled={act.pending} onClick={() => void act.run(() => rateReviewAction(paperId, r.id, true))}>
            Helpful
          </Button>
          <Button size="sm" variant="secondary" disabled={act.pending || r.helpful === false} onClick={() => void act.run(() => rateReviewAction(paperId, r.id, false))}>
            Not helpful
          </Button>
        </div>
      )}
      <Alert error={act.error} />
    </li>
  );
}

function ReviewForm({ paperId, existing }: { paperId: string; existing?: PaperView["peerReviews"][number] }) {
  const [scores, setScores] = useState<Record<string, number>>(existing?.scores ?? {});
  const [strengths, setStrengths] = useState(existing?.strengths ?? "");
  const [improvements, setImprovements] = useState(existing?.improvements ?? "");
  const act = useAction();
  const complete = CRITERIA.every((c) => scores[c.id] >= 1) && strengths.trim().length >= 30 && improvements.trim().length >= 30;
  return (
    <Panel title={existing ? "Update your review" : "Review this paper"}>
      <Muted className="mb-3">Be specific and kind: point to sections, say what works and one or two things that would make it stronger. You earn 5 points for a review and 10 more if the author marks it helpful.</Muted>
      <div className="grid gap-3">
        {CRITERIA.map((c) => (
          <div key={c.id} className="flex flex-wrap items-center gap-3">
            <div className="w-56 max-[640px]:w-full">
              <p className="text-[13px] font-semibold text-text-main">{c.name}</p>
              <p className="text-[11.5px] text-text-muted">{c.help}</p>
            </div>
            <div className="flex gap-1" role="radiogroup" aria-label={c.name}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={scores[c.id] === n}
                  onClick={() => setScores({ ...scores, [c.id]: n })}
                  className={cn("size-9 rounded-lg border text-[13px] font-semibold", scores[c.id] === n ? "border-primary bg-primary text-text-inverse" : "border-line text-text-main hover:border-primary")}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <label className={cn(formLabel, "mt-4")}>Strengths</label>
      <textarea className={cn(formControl, "min-h-[80px]")} value={strengths} maxLength={4000} onChange={(e) => setStrengths(e.target.value)} />
      <label className={cn(formLabel, "mt-3")}>What would make it stronger</label>
      <textarea className={cn(formControl, "min-h-[80px]")} value={improvements} maxLength={4000} onChange={(e) => setImprovements(e.target.value)} />
      <Button className="mt-3" disabled={act.pending || !complete} onClick={() => void act.run(() => submitPeerReviewAction(paperId, { scores, strengths, improvements }), { done: existing ? "Review updated." : "Review sent. Thank you!" })}>
        {existing ? "Update review" : "Send review"}
      </Button>
      <Alert error={act.error} notice={act.notice} />
    </Panel>
  );
}
