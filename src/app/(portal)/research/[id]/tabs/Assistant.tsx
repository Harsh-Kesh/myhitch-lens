"use client";

import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/Button";
import { formControl, formLabel } from "@/components/ui/Form";
import { cn } from "@/lib/cn";
import { TONE_MAX_WORDS, type AiAllowance } from "@/lib/research/access";
import type { AbstractAdvice, MethodExplanation, OutlineAdvice, SourceSummary, TopicAdvice, ToneSuggestion } from "@/lib/research/assistant";
import type { PaperView } from "@/lib/research/papers";
import { countWords, htmlToText } from "@/lib/research/render";

import { abstractAction, explainAction, outlineAction, plainSummaryAction, summariseTextAction, toneAction, topicAction } from "../../actions";
import { Alert, AllowanceMeter, Muted, Panel } from "../../ui";
import type { LocalDoc } from "../Workspace";

type Tool = "topic" | "outline" | "summarise" | "explain" | "tone" | "abstract" | "plain";

const TOOLS: { id: Tool; name: string; blurb: string }[] = [
  { id: "topic", name: "Refine my topic", blurb: "Turn a rough idea into focused, researchable questions." },
  { id: "outline", name: "Outline builder", blurb: "What each section should cover, as prompts you write from." },
  { id: "summarise", name: "Summarise a source", blurb: "Notes on a paper you're reading: question, methods, findings, limits." },
  { id: "explain", name: "Explain a method or statistic", blurb: "Plain-language help with a test, design or result." },
  { id: "tone", name: "Academic tone", blurb: "Sentence-level suggestions on a passage you wrote." },
  { id: "abstract", name: "Abstract and keywords", blurb: "Does your abstract cover aim, method, results and conclusion?" },
  { id: "plain", name: "Plain-language summary", blurb: "A summary for non-specialists, e.g. for your portfolio." },
];

/**
 * The AI research assistant. Every tool coaches; none writes the paper. Each use counts against the monthly allowance
 * and is listed in the paper's AI use declaration.
 */
export function AssistantTab({ view, doc, allowance, aiConfigured }: { view: PaperView; doc: LocalDoc; allowance: AiAllowance; aiConfigured: boolean }) {
  const [tool, setTool] = useState<Tool>("topic");
  const [used, setUsed] = useState(allowance.used);
  const onUse = (remaining: number) => setUsed(Math.max(0, allowance.limit - remaining));

  return (
    <div className="grid grid-cols-[260px_1fr] gap-5 max-[900px]:grid-cols-1">
      <div className="grid content-start gap-4">
        <div className="rounded-xl border border-line/60 bg-bg-secondary p-4">
          <AllowanceMeter used={used} limit={allowance.limit} label={allowance.label} resetsAt={allowance.resetsAt} />
        </div>
        <nav className="grid gap-1 rounded-xl border border-line/60 bg-bg-secondary p-2" aria-label="Assistant tools">
          {TOOLS.map((t) => (
            <button key={t.id} type="button" onClick={() => setTool(t.id)} className={cn("rounded-lg px-3 py-2 text-left", tool === t.id ? "bg-primary-glow" : "hover:bg-bg-tertiary")}>
              <span className={cn("block text-[13px] font-semibold", tool === t.id ? "text-primary" : "text-text-main")}>{t.name}</span>
              <span className="block text-[11.5px] leading-snug text-text-muted">{t.blurb}</span>
            </button>
          ))}
        </nav>
        <p className="px-1 text-[11.5px] leading-relaxed text-text-muted">The assistant coaches; it never writes your paper. Each use is listed in your AI use declaration, which your supervisor and readers see.</p>
      </div>
      <div>
        {!aiConfigured && <Alert error="The AI assistant isn't set up on this server yet. The literature finder, references and health checks that don't need AI still work." />}
        {tool === "topic" && <TopicTool paperId={view.id} onUse={onUse} />}
        {tool === "outline" && <OutlineTool paperId={view.id} onUse={onUse} />}
        {tool === "summarise" && <SummariseTool paperId={view.id} onUse={onUse} />}
        {tool === "explain" && <ExplainTool paperId={view.id} onUse={onUse} />}
        {tool === "tone" && <ToneTool paperId={view.id} doc={doc} onUse={onUse} />}
        {tool === "abstract" && <AbstractTool paperId={view.id} onUse={onUse} />}
        {tool === "plain" && <PlainTool paperId={view.id} onUse={onUse} />}
      </div>
    </div>
  );
}

type Run = { ok: true; result: unknown; remaining: number } | { ok: false; error: string };

function useTool<T>(onUse: (n: number) => void) {
  const [result, setResult] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const go = async (fn: () => Promise<Run>) => {
    setPending(true);
    setError(null);
    try {
      const r = await fn();
      if (r.ok) {
        setResult(r.result as T);
        onUse(r.remaining);
      } else setError(r.error);
    } catch {
      setError("Something went wrong. Please try again.");
    }
    setPending(false);
  };
  return { result, error, pending, go, setError };
}

function Out({ children }: { children: ReactNode }) {
  return <div className="mt-4 grid gap-3 rounded-lg border border-line/70 bg-bg-primary p-4 text-[13.5px] leading-relaxed text-text-main">{children}</div>;
}
function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <p className="mb-1 font-semibold">{title}</p>
      <ul className="list-disc pl-5">
        {items.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </div>
  );
}

function TopicTool({ paperId, onUse }: { paperId: string; onUse: (n: number) => void }) {
  const [idea, setIdea] = useState("");
  const [field, setField] = useState("");
  const [level, setLevel] = useState("Undergraduate");
  const t = useTool<TopicAdvice>(onUse);
  return (
    <Panel title="Refine my topic">
      <label className={formLabel}>Your idea, in a few sentences</label>
      <textarea className={cn(formControl, "min-h-[100px]")} value={idea} maxLength={4000} onChange={(e) => setIdea(e.target.value)} placeholder="I'm interested in how social media affects sleep in teenagers…" />
      <div className="mt-3 grid grid-cols-2 gap-3 max-[640px]:grid-cols-1">
        <div>
          <label className={formLabel}>Field</label>
          <input className={formControl} value={field} onChange={(e) => setField(e.target.value)} placeholder="Psychology" />
        </div>
        <div>
          <label className={formLabel}>Level</label>
          <select className={formControl} value={level} onChange={(e) => setLevel(e.target.value)}>
            {["Undergraduate", "Honours", "Master's", "PhD", "Other"].map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </div>
      </div>
      <Button className="mt-3" disabled={t.pending || !idea.trim()} onClick={() => void t.go(() => topicAction(paperId, { idea, field, level }))}>
        {t.pending ? "Thinking…" : "Refine (1 AI use)"}
      </Button>
      <Alert error={t.error} />
      {t.result && (
        <Out>
          <p>{t.result.assessment}</p>
          <div className="grid gap-2">
            {t.result.questions.map((q, i) => (
              <div key={i} className="rounded-md border border-line/60 p-3">
                <p className="font-semibold">{q.question}</p>
                <p className="text-[12.5px] text-text-muted">Why: {q.why}</p>
                <p className="text-[12.5px] text-text-muted">Scope: {q.scope}</p>
              </div>
            ))}
          </div>
          <List title="Tips" items={t.result.tips} />
        </Out>
      )}
    </Panel>
  );
}

function OutlineTool({ paperId, onUse }: { paperId: string; onUse: (n: number) => void }) {
  const [question, setQuestion] = useState("");
  const [notes, setNotes] = useState("");
  const t = useTool<OutlineAdvice>(onUse);
  return (
    <Panel title="Outline builder">
      <label className={formLabel}>Research question</label>
      <input className={formControl} value={question} maxLength={600} onChange={(e) => setQuestion(e.target.value)} />
      <label className={cn(formLabel, "mt-3")}>Your notes (optional)</label>
      <textarea className={cn(formControl, "min-h-[90px]")} value={notes} maxLength={6000} onChange={(e) => setNotes(e.target.value)} placeholder="What you already know, your data, your method…" />
      <Button className="mt-3" disabled={t.pending || !question.trim()} onClick={() => void t.go(() => outlineAction(paperId, { question, notes }))}>
        {t.pending ? "Building…" : "Build outline (1 AI use)"}
      </Button>
      <Alert error={t.error} />
      {t.result && (
        <Out>
          {t.result.sections.map((s, i) => (
            <div key={i}>
              <p className="font-semibold">{s.heading}</p>
              <ul className="list-disc pl-5">
                {s.points.map((p, j) => (
                  <li key={j}>{p}</li>
                ))}
              </ul>
              {s.evidence.length > 0 && <p className="mt-1 text-[12.5px] text-text-muted">Evidence to find: {s.evidence.join("; ")}</p>}
            </div>
          ))}
          {t.result.advice && <p className="text-text-muted">{t.result.advice}</p>}
        </Out>
      )}
    </Panel>
  );
}

function SummaryOut({ s }: { s: SourceSummary }) {
  return (
    <Out>
      <p>{s.summary}</p>
      <p>
        <strong>Question:</strong> {s.question}
      </p>
      <p>
        <strong>Methods:</strong> {s.methods}
      </p>
      <List title="Key findings" items={s.keyFindings} />
      <List title="Limitations" items={s.limitations} />
      <p className="text-text-muted">
        <strong>For your question:</strong> {s.relevance}
      </p>
    </Out>
  );
}

function SummariseTool({ paperId, onUse }: { paperId: string; onUse: (n: number) => void }) {
  const [text, setText] = useState("");
  const [question, setQuestion] = useState("");
  const t = useTool<SourceSummary>(onUse);
  const upload = async (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("question", question);
    fd.append("paperId", paperId);
    await t.go(async () => {
      const res = await fetch("/api/research/summarise", { method: "POST", body: fd }).catch(() => null);
      const body = (await res?.json().catch(() => null)) as { result?: SourceSummary; remaining?: number; error?: string } | null;
      if (!res?.ok || !body?.result) return { ok: false, error: body?.error ?? "The summary failed." };
      return { ok: true, result: body.result, remaining: body.remaining ?? 0 };
    });
  };
  return (
    <Panel title="Summarise a source">
      <Muted className="mb-3">Upload the paper you&apos;re reading (PDF, Word or text, up to 15 MB; it isn&apos;t stored) or paste its text. Read the source yourself before you cite it.</Muted>
      <label className={formLabel}>Your research question (optional, for relevance)</label>
      <input className={cn(formControl, "mb-3")} value={question} maxLength={600} onChange={(e) => setQuestion(e.target.value)} />
      <label className="mb-3 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2 text-[12.5px] font-semibold text-primary hover:bg-primary-glow">
        <input
          type="file"
          accept=".pdf,.docx,.txt,.md"
          className="hidden"
          disabled={t.pending}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void upload(f);
          }}
        />
        {t.pending ? "Reading…" : "Upload a source (1 AI use)"}
      </label>
      <textarea className={cn(formControl, "min-h-[140px]")} value={text} onChange={(e) => setText(e.target.value)} placeholder="…or paste the source's text here" />
      <Button className="mt-3" disabled={t.pending || text.trim().length < 200} onClick={() => void t.go(() => summariseTextAction(paperId, text, question))}>
        {t.pending ? "Summarising…" : "Summarise pasted text (1 AI use)"}
      </Button>
      <Alert error={t.error} />
      {t.result && <SummaryOut s={t.result} />}
    </Panel>
  );
}

function ExplainTool({ paperId, onUse }: { paperId: string; onUse: (n: number) => void }) {
  const [topic, setTopic] = useState("");
  const [context, setContext] = useState("");
  const t = useTool<MethodExplanation>(onUse);
  return (
    <Panel title="Explain a method or statistic">
      <label className={formLabel}>Method or test</label>
      <input className={formControl} value={topic} maxLength={300} onChange={(e) => setTopic(e.target.value)} placeholder="e.g. Mann–Whitney U test, thematic analysis, odds ratio" />
      <label className={cn(formLabel, "mt-3")}>Context or results you&apos;re unsure about (optional)</label>
      <textarea className={cn(formControl, "min-h-[90px]")} value={context} maxLength={8000} onChange={(e) => setContext(e.target.value)} placeholder="U = 312, p = .04, n1 = 30, n2 = 28" />
      <Button className="mt-3" disabled={t.pending || !topic.trim()} onClick={() => void t.go(() => explainAction(paperId, { topic, context }))}>
        {t.pending ? "Explaining…" : "Explain (1 AI use)"}
      </Button>
      <Alert error={t.error} />
      {t.result && (
        <Out>
          <p>{t.result.explanation}</p>
          <List title="Assumptions" items={t.result.assumptions} />
          <p>
            <strong>When to use it:</strong> {t.result.whenToUse}
          </p>
          <List title="Common mistakes" items={t.result.commonMistakes} />
          <p>
            <strong>How to report it:</strong> <span className="font-mono text-[12.5px]">{t.result.howToReport}</span>
          </p>
        </Out>
      )}
    </Panel>
  );
}

function ToneTool({ paperId, doc, onUse }: { paperId: string; doc: LocalDoc; onUse: (n: number) => void }) {
  const [passage, setPassage] = useState("");
  const t = useTool<{ suggestions: ToneSuggestion[]; note: string }>(onUse);
  const words = countWords(passage);
  return (
    <Panel title="Academic tone">
      <Muted className="mb-3">Paste a passage you wrote (up to {TONE_MAX_WORDS} words) or pick a paragraph. You get suggestions to accept or ignore; your ideas and citations stay yours.</Muted>
      <select
        className={cn(formControl, "mb-2")}
        defaultValue=""
        onChange={(e) => {
          const [sid, pi] = e.target.value.split(":");
          const s = doc.sections.find((x) => x.id === sid);
          if (!s) return;
          const paras = s.html.split(/<\/p>/).map(htmlToText).filter((x) => x.trim());
          setPassage(paras[Number(pi)] ?? "");
        }}
      >
        <option value="">Pick a paragraph from your paper…</option>
        {doc.sections.map((s) =>
          s.html
            .split(/<\/p>/)
            .map(htmlToText)
            .filter((x) => x.trim())
            .map((p, i) => (
              <option key={`${s.id}:${i}`} value={`${s.id}:${i}`}>
                {s.heading}: {p.slice(0, 70)}…
              </option>
            )),
        )}
      </select>
      <textarea className={cn(formControl, "min-h-[120px]")} value={passage} onChange={(e) => setPassage(e.target.value)} />
      <p className={cn("mt-1 text-[11.5px]", words > TONE_MAX_WORDS ? "text-danger" : "text-text-muted")}>
        {words} / {TONE_MAX_WORDS} words
      </p>
      <Button className="mt-2" disabled={t.pending || words < 10 || words > TONE_MAX_WORDS} onClick={() => void t.go(() => toneAction(paperId, passage))}>
        {t.pending ? "Reading…" : "Suggest (1 AI use)"}
      </Button>
      <Alert error={t.error} />
      {t.result && (
        <Out>
          {t.result.note && <p className="text-text-muted">{t.result.note}</p>}
          {t.result.suggestions.length === 0 && <p>No changes suggested: the tone already reads well.</p>}
          {t.result.suggestions.map((s, i) => (
            <div key={i} className="rounded-md border border-line/60 p-3">
              <p className="text-danger line-through decoration-1">{s.original}</p>
              <p className="text-success">{s.revised}</p>
              <p className="mt-1 text-[12px] text-text-muted">{s.reason}</p>
            </div>
          ))}
          <p className="text-[12px] text-text-muted">Make the changes you agree with in the Write tab, in your own words where you can.</p>
        </Out>
      )}
    </Panel>
  );
}

function AbstractTool({ paperId, onUse }: { paperId: string; onUse: (n: number) => void }) {
  const t = useTool<AbstractAdvice>(onUse);
  return (
    <Panel title="Abstract and keywords">
      <Muted className="mb-3">Checks the abstract you wrote against your paper: does it state the aim, method, main results and conclusion, and are your keywords the terms readers search for? Your changes are saved first.</Muted>
      <Button disabled={t.pending} onClick={() => void t.go(() => abstractAction(paperId))}>
        {t.pending ? "Checking…" : "Check my abstract (1 AI use)"}
      </Button>
      <Alert error={t.error} />
      {t.result && (
        <Out>
          <ul className="grid gap-1">
            {t.result.covers.map((c, i) => (
              <li key={i}>
                <span className={c.present ? "text-success" : "text-danger"}>{c.present ? "✓" : "✗"}</span> <strong>{c.part}</strong>: {c.comment}
              </li>
            ))}
          </ul>
          <List title="Feedback" items={t.result.feedback} />
          {t.result.keywords.length > 0 && <p className="text-text-muted">Keywords to consider: {t.result.keywords.join(", ")}</p>}
        </Out>
      )}
    </Panel>
  );
}

function PlainTool({ paperId, onUse }: { paperId: string; onUse: (n: number) => void }) {
  const t = useTool<{ summary: string; jargon: { term: string; plain: string }[] }>(onUse);
  return (
    <Panel title="Plain-language summary">
      <Muted className="mb-3">A short summary of your finished paper for non-specialists (family, employers, your portfolio). It isn&apos;t added to the paper; it&apos;s for you to adapt.</Muted>
      <Button disabled={t.pending} onClick={() => void t.go(() => plainSummaryAction(paperId))}>
        {t.pending ? "Writing…" : "Summarise my paper (1 AI use)"}
      </Button>
      <Alert error={t.error} />
      {t.result && (
        <Out>
          <p>{t.result.summary}</p>
          {t.result.jargon.length > 0 && (
            <div>
              <p className="mb-1 font-semibold">Jargon to explain</p>
              <ul className="list-disc pl-5">
                {t.result.jargon.map((j, i) => (
                  <li key={i}>
                    <strong>{j.term}</strong>: {j.plain}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Out>
      )}
    </Panel>
  );
}
