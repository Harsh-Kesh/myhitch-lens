"use client";

import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, useTransition } from "react";

const noSubscribe = () => () => {};

import { Button } from "@/components/ui/Button";
import { formControl, formControlSm, formLabel } from "@/components/ui/Form";
import { dashCard, dashHeading, StatChip } from "@/components/ui/DashboardKit";
import {
  BarChartIcon,
  CalendarIcon,
  CheckIcon,
  ColumnsIcon,
  CpuIcon,
  FolderIcon,
  UsersIcon,
} from "@/components/ui/icons";
import { RichContentRenderer, ArticlePreviewModal } from "@/components/ui/RichEditor";
import { StandalonePreviewModal } from "../article/StandalonePreviewModal";
import { ViewHeader } from "@/components/ui/ViewHeader";
import { cn } from "@/lib/cn";
import type { ReviewOriginality, ReviewQueueItem } from "@/lib/articles";
import { approveAndPublish, rejectSubmission, requestRevisions } from "./actions";

const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 10) / 10}%`);

/** The originality review as it really is: its numbers when it finished, otherwise what state it's in. */
function originalityLabel(o: ReviewOriginality | null): { text: string; tone: "ok" | "warn" | "muted" } {
  if (!o) return { text: "Originality: not checked", tone: "muted" };
  if (o.state === "pending") return { text: "Originality: checking…", tone: "muted" };
  if (o.state === "error") return { text: "Originality: check failed", tone: "warn" };
  return { text: `Plagiarism ${pct(o.plagiarismPercent)} · AI ${pct(o.aiPercent)}`, tone: o.passed ? "ok" : "warn" };
}

function OriginalityBadge({ o }: { o: ReviewOriginality | null }) {
  const { text, tone } = originalityLabel(o);
  return (
    <span
      className={cn(
        "rounded px-2 py-0.5 font-bold",
        tone === "ok" && "bg-[rgba(5,150,105,0.1)] text-success",
        tone === "warn" && "bg-warning/10 text-warning",
        tone === "muted" && "bg-bg-tertiary text-text-muted",
      )}
    >
      {text}
    </span>
  );
}

// Blank = publish now. (It used to default to a fixed 21 July 2026, which backdated every approval that
// didn't change it, and so also filed it under the wrong month's magazine issue.)
const DEFAULT_SCHEDULE = "";

const queueItem = "cursor-pointer rounded-lg border p-4 transition-all duration-200";
const checkItem = "flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-xs";

/** `queue` is the first page in queue order; `total` is how many wait in all; `gate`: MYHitch decides these in NexBoard. */
export function EditorialBoard({ queue, total = queue.length, gate = false }: { queue: ReviewQueueItem[]; total?: number; gate?: boolean }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // False while rendering on the server and hydrating, true after: local times only appear in the browser.
  const mounted = useSyncExternalStore(noSubscribe, () => true, () => false);
  const localDateTime = (iso: string) =>
    mounted
      ? new Date(iso).toLocaleString("en-AU", { timeZone: "Australia/Sydney", dateStyle: "medium", timeStyle: "short" })
      : iso.slice(0, 16).replace("T", " ");
  const localTime = (iso: string) =>
    mounted
      ? new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
      : iso.slice(11, 16);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");
  const [scheduleDate, setScheduleDate] = useState(DEFAULT_SCHEDULE);
  const [showPreview, setShowPreview] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const selected = queue.find((item) => item.id === selectedId) ?? null;
  const checked = queue.filter((item) => item.originality?.state === "completed").length;
  const flagged = queue.filter((item) => item.originality?.state === "completed" && item.originality.passed === false).length;

  function reset() {
    setSelectedId(null);
    setFeedback("");
    setActionError(null);
  }

  /** Runs an editor action; a refusal (already handled by someone else, wrong status) is shown, not thrown. */
  function run(action: () => Promise<{ error: string } | { ok: true }>, done?: string) {
    setActionError(null);
    startTransition(async () => {
      const result = await action().catch(() => ({ error: "That didn't work. Please try again." }));
      if ("error" in result) {
        setActionError(result.error);
        router.refresh();
        return;
      }
      reset();
      router.refresh();
      if (done) alert(done);
    });
  }

  function doApprove(id: string) {
    // The schedule field is the editor's local time; send it as an absolute instant.
    const when = scheduleDate ? new Date(scheduleDate).toISOString() : undefined;
    run(() => approveAndPublish(id, when), when ? "Approved and scheduled." : "Approved and published.");
  }

  function doRevise(id: string) {
    const text = feedback.trim();
    if (!text) {
      setActionError("Write comments or revision requirements for the author first.");
      return;
    }
    run(() => requestRevisions(id, text), "Revision request sent to the author.");
  }

  function doReject(id: string) {
    const text = feedback.trim();
    if (!text) {
      setActionError("Write a reason for rejecting first: the author will see it and can appeal.");
      return;
    }
    if (!confirm("Reject this submission? The author will be notified with your reason.")) return;
    run(() => rejectSubmission(id, text));
  }

  // Full-screen review view when an article is selected
  if (selected) {
    return (
      <>
        <div className="mb-4 flex items-center justify-between">
          <button
            type="button"
            onClick={reset}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-bg-secondary px-3 py-1.5 text-xs font-semibold text-text-muted hover:border-line-hover hover:text-text-main"
          >
            ← Back to Queue
          </button>
          <div className="flex items-center gap-2 text-xs">
            <OriginalityBadge o={selected.originality} />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowPreview(true)}
            >
              Preview as Published
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-[1fr_340px] gap-6 max-[992px]:grid-cols-1">
          {/* Main article content area */}
          <div className="min-w-0">
            {/* Article header */}
            <div className="mb-6 rounded-xl border border-line bg-bg-secondary p-6">
              <h1 className="mb-4 font-heading text-2xl leading-[1.25] font-bold text-text-main max-[640px]:text-xl">
                {selected.title}
              </h1>

              <div className="mb-4 flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-text-muted">
                <span className="inline-flex items-center gap-1">
                  <UsersIcon className="size-3 align-middle" /> <strong>Author:</strong> {selected.author} ({selected.authorRank})
                </span>
                <span className="inline-flex items-center gap-1">
                  <CalendarIcon className="size-3 align-middle" /> <strong>Submitted:</strong> {localDateTime(selected.submittedAt)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <FolderIcon className="size-3 align-middle" /> <strong>Category:</strong> {selected.category}
                </span>
                <span className="inline-flex items-center gap-1">
                  <strong>Type:</strong> {selected.type}
                </span>
              </div>

              <span
                className={cn(
                  "inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-bold",
                  selected.destination === "exchange_hub" ? "bg-warning/10 text-warning" : "bg-primary-glow text-primary",
                )}
              >
                {selected.destination === "exchange_hub" ? "Destination: Exchange Hub" : "Destination: MYHitch Main App"}
              </span>
              {selected.format === "standalone" && (
                <span className="ml-2 inline-flex items-center rounded-full bg-success/10 px-2.5 py-1 text-[11px] font-bold text-success">
                  Standalone article · not in the magazine
                </span>
              )}
            </div>

            {/* Article body — full-width reading area */}
            <div className="mb-6 rounded-xl border border-line bg-bg-secondary p-8 text-[15px] leading-[1.75] max-[640px]:p-5">
              {isRichContent(selected.content) ? (
                <RichContentRenderer content={selected.content} />
              ) : (
                <div className="whitespace-pre-wrap">{selected.content}</div>
              )}
            </div>
          </div>

          {/* Right sidebar: AI report + actions */}
          <div className="flex flex-col gap-5 max-[992px]:order-first">
            {/* AI review report */}
            <div className="rounded-xl border border-line bg-bg-secondary p-5">
              <h4 className="mb-3 flex items-center gap-1.5 font-heading text-[13.5px] font-bold text-primary">
                <CpuIcon className="size-4 align-middle text-primary" /> Originality Review
              </h4>
              {selected.originality?.state === "completed" ? (
                <div className="flex flex-col gap-3">
                  <div className={checkItem}>
                    <span className="text-text-muted">Plagiarism:</span>
                    <span className={cn("inline-flex items-center gap-1", selected.originality.plagiarismPassed ? "text-success" : "text-danger")}>
                      {selected.originality.plagiarismPassed && <CheckIcon className="size-3 align-middle" strokeWidth={3} />}
                      {pct(selected.originality.plagiarismPercent)} {selected.originality.plagiarismPassed ? "within the limit" : "over the limit"}
                    </span>
                  </div>
                  <div className={checkItem}>
                    <span className="text-text-muted">AI-written text:</span>
                    {selected.originality.aiPassed === null ? (
                      <span className="text-text-muted">not checked</span>
                    ) : (
                      <span className={cn("inline-flex items-center gap-1", selected.originality.aiPassed ? "text-success" : "text-danger")}>
                        {selected.originality.aiPassed && <CheckIcon className="size-3 align-middle" strokeWidth={3} />}
                        {pct(selected.originality.aiPercent)} {selected.originality.aiPassed ? "within the limit" : "over the limit"}
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-[12px] text-text-muted">
                  {selected.originality?.state === "pending"
                    ? "The plagiarism and AI-content check is still running."
                    : selected.originality?.state === "error"
                      ? "The plagiarism and AI-content check couldn't run for this article. Review it manually."
                      : "No plagiarism or AI-content check has run for this article. Review it manually."}
                </p>
              )}
            </div>

            {/* Legal and compliance review, plus what the author agreed to */}
            <div className="rounded-xl border border-line bg-bg-secondary p-5">
              <h4 className="mb-3 font-heading text-[13.5px] font-bold text-text-main">Legal &amp; Compliance Review</h4>
              {!selected.legal ? (
                <p className="text-[12px] text-text-muted">Not screened. This article was submitted before the legal check existed.</p>
              ) : (
                <>
                  {!selected.legal.review.available && (
                    <p className="mb-3 rounded-md border border-warning/40 bg-warning/5 p-2.5 text-[11.5px] text-warning">
                      The automated check couldn&apos;t run for this article, so it was not screened. Review it manually.
                    </p>
                  )}
                  <ul className="flex flex-col gap-2.5">
                    {selected.legal.review.checks.map((check) => (
                      <li key={check.id} className="text-[12px]">
                        <p className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-text-main">{check.label}</span>
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase",
                              check.status === "clear" && "bg-success/10 text-success",
                              check.status === "review" && "bg-warning/10 text-warning",
                              check.status === "risk" && "bg-danger/10 text-danger",
                            )}
                          >
                            {check.status === "clear" ? "Clear" : check.status === "review" ? "Check" : "Risk"}
                          </span>
                        </p>
                        {check.findings.map((f, i) => (
                          <div key={i} className="mt-1.5 rounded-md border border-line bg-bg-primary p-2 text-[11.5px]">
                            {f.quote && <p className="text-text-main italic">&ldquo;{f.quote}&rdquo;</p>}
                            <p className="text-text-muted">{f.reason}</p>
                          </div>
                        ))}
                      </li>
                    ))}
                  </ul>
                  {selected.legal.review.jurisdictions.length > 0 && (
                    <p className="mt-2.5 text-[11.5px] text-text-muted">
                      Touches: <strong className="text-text-main">{selected.legal.review.jurisdictions.join(", ")}</strong>
                    </p>
                  )}
                  <p className="mt-3 border-t border-line pt-2.5 text-[11.5px] text-text-muted">
                    {selected.legal.acceptance ? (
                      <>
                        Author accepted the Author Content Terms (v{selected.legal.acceptance.termsVersion}) on{" "}
                        {localDateTime(selected.legal.acceptance.acceptedAt)}.
                      </>
                    ) : (
                      "No record of the author accepting the terms."
                    )}
                  </p>
                  <p className="mt-1 text-[10.5px] text-text-muted">Automated screening, not legal advice.</p>
                </>
              )}
            </div>

            {gate && (
              <div className="rounded-xl border border-line bg-bg-secondary p-5 text-[13px] text-text-muted">
                <h4 className="mb-1.5 font-heading text-[13.5px] font-bold text-text-main">Decided in NexBoard</h4>
                MYHitch approves, returns or rejects this article in NexBoard, under Approvals &gt; Lens &gt; Before publication.
              </div>
            )}

            {/* Editor actions */}
            <div className={cn("rounded-xl border border-line bg-bg-secondary p-5", gate && "hidden")}>
              <h4 className="mb-3 font-heading text-[13.5px] font-bold text-text-main">
                Editor Actions
              </h4>

              <div className="mb-4">
                <label htmlFor="reviewFeedbackText" className={formLabel}>
                  Feedback / Revision Notes
                </label>
                <textarea
                  id="reviewFeedbackText"
                  rows={4}
                  className={cn(formControl, "w-full")}
                  placeholder="Write comments or required revisions for the author..."
                  value={feedback}
                  onChange={(event) => setFeedback(event.target.value)}
                />
              </div>

              {selected.destination === "exchange_hub" ? (
                <div className="mb-5 rounded-lg border border-warning/30 bg-warning/5 p-3 text-[12px] text-text-main">
                  The author flagged this for the Exchange Hub, not direct publication. It&apos;ll leave this queue
                  once they submit it there — resolve it from the Exchange Hub Opportunities section below instead of
                  approving it here.
                </div>
              ) : (
                <div className="mb-5">
                  <label htmlFor="pubScheduleDate" className={formLabel}>Schedule Publication</label>
                  <input id="pubScheduleDate" type="datetime-local" className={formControlSm} value={scheduleDate} onChange={(e) => setScheduleDate(e.target.value)} />
                  <p className="mt-1 text-[11px] text-text-muted">Leave blank to publish now.</p>
                </div>
              )}

              <div className="flex flex-col gap-2">
                {selected.destination !== "exchange_hub" && (
                  <Button disabled={isPending} onClick={() => doApprove(selected.id)} className="w-full">
                    Approve &amp; Publish
                  </Button>
                )}
                <Button variant="secondary" disabled={isPending} onClick={() => doRevise(selected.id)} className="w-full">
                  Request Revisions
                </Button>
                <Button
                  variant="secondary"
                  disabled={isPending}
                  className="w-full border-[rgba(239,68,68,0.2)] text-danger"
                  onClick={() => doReject(selected.id)}
                >
                  Reject
                </Button>
              </div>
              {actionError && (
                <p role="alert" className="mt-3 rounded-md border border-danger/30 bg-danger/5 p-2.5 text-[12px] text-danger">
                  {actionError}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Preview modal: a standalone article as its own page, a magazine article as its magazine page */}
        {showPreview && selected.format === "standalone" && (
          <StandalonePreviewModal
            title={selected.title}
            content={selected.content}
            excerpt={selected.summary}
            author={selected.author}
            authorVerified={selected.authorVerified}
            category={selected.category}
            templateView={selected.templateView}
            language={selected.language}
            wordCount={wordsOf(selected.content)}
            viewerIsAuthor={false}
            onClose={() => setShowPreview(false)}
          />
        )}
        {showPreview && selected.format !== "standalone" && (
          <ArticlePreviewModal
            title={selected.title}
            content={selected.content}
            author={selected.author}
            category={selected.category}
            articleId={selected.id}
            onClose={() => setShowPreview(false)}
          />
        )}
      </>
    );
  }

  // Queue list view (no article selected)
  return (
    <>
      <ViewHeader
        title="Editorial Workflow"
        subtitle="Review, assign, and schedule articles submitted by authors."
      />

      <div className="mb-6 grid grid-cols-3 gap-4 max-[560px]:grid-cols-1">
        <StatChip icon={<ColumnsIcon className="size-4" />} value={total} label="Pending" />
        <StatChip icon={<BarChartIcon className="size-4" />} value={checked} label="Originality checked" />
        <StatChip icon={<CheckIcon className="size-4" strokeWidth={3} />} value={flagged} label="Over a limit" accent />
      </div>

      <div className={dashCard}>
        <h3 className={dashHeading}>
          <ColumnsIcon className="size-[18px] text-primary" /> Pending Reviews
        </h3>
        {total > queue.length && (
          <p className="mb-4 rounded-md border border-line bg-bg-tertiary px-3 py-2 text-[12.5px] text-text-muted">
            Showing the first {queue.length} of {total} in queue order (priority first, then the longest waiting). Decide these and the next ones appear.
          </p>
        )}
        {queue.length === 0 ? (
          <p className="p-8 text-center text-[13px] text-text-muted">
            All clear! There are no submissions pending moderation.
          </p>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(360px,100%),1fr))] gap-4">
            {queue.map((item) => (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedId(item.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setSelectedId(item.id);
                  }
                }}
                className={cn(
                  queueItem,
                  "border-line bg-bg-primary hover:border-primary hover:shadow-card",
                )}
              >
                <div className="mb-2 flex justify-between text-[10.5px] text-text-muted">
                  <span>{item.category} · {item.type}</span>
                  <span>{localTime(item.submittedAt)}</span>
                </div>
                <div className="mb-2 text-[14.5px] font-semibold">{item.title}</div>
                <div className="mb-2 flex items-center justify-between text-[11.5px]">
                  <span>By {item.author}</span>
                  <OriginalityBadge o={item.originality} />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {item.priority && (
                    <span className="inline-flex rounded-full bg-primary-glow px-2 py-0.5 text-[10px] font-bold text-primary uppercase">
                      Priority review
                    </span>
                  )}
                  {item.destination === "exchange_hub" && (
                    <span className="inline-flex rounded-full bg-warning/10 px-2 py-0.5 text-[10px] font-bold text-warning uppercase">
                      Exchange Hub
                    </span>
                  )}
                  {item.format === "standalone" && (
                    <span className="inline-flex rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-bold text-success uppercase">
                      Standalone
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

function isRichContent(content: string): boolean {
  try {
    const parsed = JSON.parse(content);
    return parsed && typeof parsed === "object" && parsed.type === "doc";
  } catch {
    return false;
  }
}

/** Words in an article's editor JSON, for the standalone preview's reading time. */
function wordsOf(content: string): number {
  const text = (node: unknown): string => {
    if (!node || typeof node !== "object") return "";
    const n = node as { text?: string; content?: unknown[] };
    return (n.text ?? "") + " " + (n.content ?? []).map(text).join(" ");
  };
  try {
    return text(JSON.parse(content)).split(/\s+/).filter(Boolean).length;
  } catch {
    return content.split(/\s+/).filter(Boolean).length;
  }
}
