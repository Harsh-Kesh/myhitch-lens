"use client";

import { useState, useTransition, type ReactNode } from "react";

import { Button } from "@/components/ui/Button";
import { formControlSm } from "@/components/ui/Form";
import { MAX_PAGES, type PageDesign } from "@/lib/businessPageDesign";
import { pageFromCopy, type PageCopy } from "@/lib/businessPageDraft";
import { applyTextChanges, pagePlainText, pageTextFields } from "@/lib/businessPageText";
import { cn } from "@/lib/cn";
import { TRANSLATION_LANGUAGES } from "@/lib/translationLanguages";

import { aiCheckPage, aiCheckWriting, aiSocialPosts, aiTranslatePage, aiWritePage } from "./aiActions";
import { Choice, Field, TextArea, TextInput } from "./StudioEditors";

/**
 * The studio's AI tab: write a page from a brief, check the writing, check the page before sending it to MYHitch,
 * translate a page, and write posts to share it. Every result is a suggestion the company chooses to use; changes
 * go through the studio's undo history like any other edit, and nothing is saved until the company saves.
 */

type Tool = "write" | "writing" | "check" | "translate" | "share";

const TONES = [
  ["professional", "Professional"],
  ["friendly", "Friendly"],
  ["bold", "Bold"],
  ["warm", "Warm"],
  ["formal", "Formal"],
] as const;

const CONCERN_LABELS: Record<string, string> = {
  unsupported_claim: "Needs proof",
  legal_risk: "Legal risk",
  personal_information: "Personal details",
  placeholder_text: "Template words left in",
  unclear: "Unclear",
  other: "Check this",
};

export function StudioAiPanel({
  pages,
  cur,
  onReplacePage,
  onAddPage,
  onFix,
}: {
  pages: PageDesign[];
  cur: number;
  /** Put [page] in place of the open page. */
  onReplacePage: (page: PageDesign) => void;
  /** Add [page] after the open page (only offered while there's room). */
  onAddPage: (page: PageDesign) => void;
  /** Replace [original] with [suggestion] wherever it first appears on the pages; false when it's no longer there. */
  onFix: (original: string, suggestion: string) => boolean;
}) {
  const [open, setOpen] = useState<Tool | null>("write");
  const room = pages.length < MAX_PAGES;
  const design = pages[cur];

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[12px] text-text-muted">
        The AI suggests; you decide. Nothing changes on your pages until you use a suggestion, and you can always undo it.
      </p>
      <ToolCard id="write" open={open} setOpen={setOpen} title="✨ Write a page with AI" hint="Tell it about your business and it writes a full page you can edit.">
        <WritePage design={design} cur={cur} room={room} onReplacePage={onReplacePage} onAddPage={onAddPage} />
      </ToolCard>
      <ToolCard id="writing" open={open} setOpen={setOpen} title="Check the writing" hint="Spelling, grammar and clearer wording on all your pages.">
        <WritingCheck pages={pages} onFix={onFix} />
      </ToolCard>
      <ToolCard id="check" open={open} setOpen={setOpen} title="Check before sending" hint="Claims that need proof, legal risks and template words left in.">
        <PageCheck pages={pages} />
      </ToolCard>
      <ToolCard id="translate" open={open} setOpen={setOpen} title="Translate a page" hint={`Translate the words on page ${cur + 1} into another language.`}>
        <Translate design={design} cur={cur} room={room} onReplacePage={onReplacePage} onAddPage={onAddPage} />
      </ToolCard>
      <ToolCard id="share" open={open} setOpen={setOpen} title="Share your page" hint="Posts for LinkedIn, Facebook, Instagram and X.">
        <SharePosts pages={pages} />
      </ToolCard>
    </div>
  );
}

function ToolCard({ id, open, setOpen, title, hint, children }: { id: Tool; open: Tool | null; setOpen: (t: Tool | null) => void; title: string; hint: string; children: ReactNode }) {
  const isOpen = open === id;
  return (
    <div className={cn("rounded-lg border", isOpen ? "border-primary/40 bg-bg-primary" : "border-line bg-bg-primary")}>
      <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : id)} className="flex w-full cursor-pointer items-start gap-2 px-3 py-2.5 text-left">
        <span className="flex-1">
          <span className="block text-[13px] font-semibold text-text-main">{title}</span>
          <span className="block text-[11.5px] text-text-muted">{hint}</span>
        </span>
        <span className="text-[12px] text-text-muted">{isOpen ? "▲" : "▼"}</span>
      </button>
      {/* Kept mounted while closed, so a brief or a result isn't lost by opening another tool. */}
      <div className={cn("flex flex-col gap-3 border-t border-line px-3 py-3", !isOpen && "hidden")}>{children}</div>
    </div>
  );
}

function ErrorText({ text }: { text: string | null }) {
  return text ? <p className="rounded-md border border-danger/40 bg-danger/8 px-3 py-2 text-[12px] font-medium text-danger">{text}</p> : null;
}

/** "Use it on page 2" / "Add as page 3": where an AI-made page goes. */
function PlaceButtons({ page, cur, room, onReplacePage, onAddPage, onDone }: { page: PageDesign; cur: number; room: boolean; onReplacePage: (p: PageDesign) => void; onAddPage: (p: PageDesign) => void; onDone: () => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        size="sm"
        onClick={() => {
          if (!window.confirm(`Replace what's on page ${cur + 1} with this? You can undo it.`)) return;
          onReplacePage(page);
          onDone();
        }}
      >
        Use on page {cur + 1}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        disabled={!room}
        title={room ? undefined : `Up to ${MAX_PAGES} pages in an issue`}
        onClick={() => {
          onAddPage(page);
          onDone();
        }}
      >
        Add as a new page
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------

function WritePage({ design, cur, room, onReplacePage, onAddPage }: { design: PageDesign; cur: number; room: boolean; onReplacePage: (p: PageDesign) => void; onAddPage: (p: PageDesign) => void }) {
  const [brief, setBrief] = useState({ about: "", audience: "", goal: "", facts: "" });
  const [tone, setTone] = useState<(typeof TONES)[number][0]>("professional");
  const [copy, setCopy] = useState<PageCopy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof brief) => (v: string) => setBrief((b) => ({ ...b, [k]: v }));

  function write() {
    setError(null);
    start(async () => {
      const res = await aiWritePage({ ...brief, tone });
      if ("error" in res) setError(res.error);
      else setCopy(res.copy);
    });
  }

  return (
    <>
      <Field label="About your business" hint="What you do, for whom, and what makes you different.">
        <TextArea rows={4} value={brief.about} max={1500} placeholder="We're a Melbourne architecture studio designing energy-efficient family homes…" onChange={set("about")} />
      </Field>
      <Field label="Who is it for? (optional)">
        <TextInput value={brief.audience} max={300} placeholder="Home owners planning a renovation" onChange={set("audience")} />
      </Field>
      <Field label="What should readers do? (optional)">
        <TextInput value={brief.goal} max={300} placeholder="Book a free first meeting" onChange={set("goal")} />
      </Field>
      <Field label="Facts and numbers to use (optional)" hint="The AI only uses numbers you give it here.">
        <TextArea rows={2} value={brief.facts} max={1000} placeholder="Founded 2012, 300+ homes designed, 2024 HIA award" onChange={set("facts")} />
      </Field>
      <Field label="Tone">
        <Choice value={tone} options={TONES} onChange={setTone} />
      </Field>
      <Button size="sm" disabled={pending || !brief.about.trim()} onClick={write}>
        {pending ? "Writing…" : copy ? "Write it again" : "✨ Write my page"}
      </Button>
      <ErrorText text={error} />
      {copy && (
        <div className="flex flex-col gap-2 rounded-md border border-line bg-bg-secondary p-3">
          {copy.label && <span className="text-[10.5px] font-bold tracking-wider text-primary uppercase">{copy.label}</span>}
          <p className="font-heading text-[15px] leading-snug font-bold text-text-main">{copy.heading}</p>
          {copy.intro && <p className="text-[12.5px] text-text-muted">{copy.intro}</p>}
          <p className="text-[11.5px] text-text-muted">
            Plus the story, {copy.highlights.length} highlight{copy.highlights.length === 1 ? "" : "s"}
            {copy.stats.length ? `, ${copy.stats.length} key number${copy.stats.length === 1 ? "" : "s"}` : ""}
            {copy.points.length ? `, ${copy.points.length} points` : ""} and a call to action. Add your photos and your link afterwards.
          </p>
          <PlaceButtons page={pageFromCopy(copy, design.theme)} cur={cur} room={room} onReplacePage={onReplacePage} onAddPage={onAddPage} onDone={() => setCopy(null)} />
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------

type Issue = { type: string; original: string; suggestion: string; reason: string };

function WritingCheck({ pages, onFix }: { pages: PageDesign[]; onFix: (original: string, suggestion: string) => boolean }) {
  const [result, setResult] = useState<{ summary: string; issues: (Issue & { state: "open" | "fixed" | "gone" | "ignored" })[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function run() {
    setError(null);
    start(async () => {
      const res = await aiCheckWriting(pagePlainText(pages));
      if ("error" in res) setError(res.error);
      else setResult({ summary: res.result.summary, issues: res.result.issues.map((i) => ({ ...i, state: "open" as const })) });
    });
  }
  const mark = (i: number, state: "fixed" | "gone" | "ignored") => setResult((r) => r && { ...r, issues: r.issues.map((x, j) => (j === i ? { ...x, state } : x)) });

  return (
    <>
      <Button size="sm" disabled={pending} onClick={run}>
        {pending ? "Checking…" : result ? "Check again" : "Check my writing"}
      </Button>
      <ErrorText text={error} />
      {result && (
        <div className="flex flex-col gap-2">
          <p className="text-[12.5px] text-text-main">{result.summary}</p>
          {result.issues.length === 0 && <p className="text-[12px] font-semibold text-emerald-700">No problems found.</p>}
          {result.issues.map((issue, i) => (
            <div key={i} className={cn("flex flex-col gap-1 rounded-md border border-line p-2.5 text-[12px]", issue.state !== "open" && "opacity-60")}>
              <span className="text-[10.5px] font-bold tracking-wider text-text-muted uppercase">{issue.type}</span>
              <p>
                <span className="text-danger line-through">{issue.original}</span> → <span className="font-semibold text-emerald-700">{issue.suggestion}</span>
              </p>
              <p className="text-text-muted">{issue.reason}</p>
              {issue.state === "open" ? (
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => mark(i, onFix(issue.original, issue.suggestion) ? "fixed" : "gone")}>
                    Fix it
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => mark(i, "ignored")}>
                    Ignore
                  </Button>
                </div>
              ) : (
                <p className="text-[11.5px] font-semibold text-text-muted">
                  {issue.state === "fixed" ? "Fixed." : issue.state === "gone" ? "That text has changed since the check." : "Ignored."}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------

function PageCheck({ pages }: { pages: PageDesign[] }) {
  const [result, setResult] = useState<{ summary: string; concerns: { kind: string; quote: string; reason: string }[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function run() {
    setError(null);
    start(async () => {
      const text = pages.map((p, i) => `${pages.length > 1 ? `[Page ${i + 1}]\n` : ""}${pagePlainText([p])}`).join("\n\n");
      const res = await aiCheckPage(text);
      if ("error" in res) setError(res.error);
      else setResult(res);
    });
  }

  return (
    <>
      <Button size="sm" disabled={pending} onClick={run}>
        {pending ? "Checking…" : result ? "Check again" : "Check my pages"}
      </Button>
      <ErrorText text={error} />
      {result && (
        <div className="flex flex-col gap-2">
          <p className={cn("text-[12.5px] font-semibold", result.concerns.length ? "text-amber-800" : "text-emerald-700")}>{result.summary}</p>
          {result.concerns.map((c, i) => (
            <div key={i} className="flex flex-col gap-1 rounded-md border border-amber-200 bg-amber-50 p-2.5 text-[12px] text-amber-950">
              <span className="text-[10.5px] font-bold tracking-wider uppercase">{CONCERN_LABELS[c.kind] ?? "Check this"}</span>
              {c.quote && <p className="italic">“{c.quote}”</p>}
              <p>{c.reason}</p>
            </div>
          ))}
          <p className="text-[11px] text-text-muted">A heads-up only: MYHitch&apos;s editors make the decision.</p>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------

function Translate({ design, cur, room, onReplacePage, onAddPage }: { design: PageDesign; cur: number; room: boolean; onReplacePage: (p: PageDesign) => void; onAddPage: (p: PageDesign) => void }) {
  const [language, setLanguage] = useState<string>(TRANSLATION_LANGUAGES[0].code);
  const [result, setResult] = useState<{ page: PageDesign; language: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function run() {
    setError(null);
    setResult(null);
    const source = design;
    start(async () => {
      const res = await aiTranslatePage(
        pageTextFields(source).map((f) => ({ key: f.key, text: f.text })),
        language,
      );
      if ("error" in res) setError(res.error);
      else setResult({ page: applyTextChanges(structuredClone(source), res.texts), language });
    });
  }
  const label = TRANSLATION_LANGUAGES.find((l) => l.code === result?.language)?.label;

  return (
    <>
      <div className="flex gap-2">
        <select className={cn(formControlSm, "flex-1")} value={language} onChange={(e) => setLanguage(e.target.value)} aria-label="Language">
          {TRANSLATION_LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.label}
            </option>
          ))}
        </select>
        <Button size="sm" disabled={pending} onClick={run}>
          {pending ? "Translating…" : `Translate page ${cur + 1}`}
        </Button>
      </div>
      <ErrorText text={error} />
      {result && (
        <div className="flex flex-col gap-2 rounded-md border border-line bg-bg-secondary p-3">
          <p className="text-[12.5px] text-text-main">
            Page {cur + 1} in {label} is ready. Names, numbers and links stay as they are.
          </p>
          <PlaceButtons page={result.page} cur={cur} room={room} onReplacePage={onReplacePage} onAddPage={onAddPage} onDone={() => setResult(null)} />
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------

const NETWORKS = [
  ["linkedin", "LinkedIn"],
  ["facebook", "Facebook"],
  ["instagram", "Instagram"],
  ["x", "X"],
] as const;

function SharePosts({ pages }: { pages: PageDesign[] }) {
  const [posts, setPosts] = useState<Record<string, string> | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function run() {
    setError(null);
    start(async () => {
      const fields = pageTextFields(pages[0]);
      const title = fields.find((f) => f.label === "Heading" || f.label === "Banner headline")?.text ?? "";
      const intro = fields.find((f) => f.label === "Text")?.text ?? "";
      const res = await aiSocialPosts(title, intro, pagePlainText(pages));
      if ("error" in res) setError(res.error);
      else setPosts(res.posts);
    });
  }
  async function copy(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
    } catch {
      setError("Couldn't copy. Select the text and copy it yourself.");
    }
  }

  return (
    <>
      <Button size="sm" disabled={pending} onClick={run}>
        {pending ? "Writing…" : posts ? "Write them again" : "Write my posts"}
      </Button>
      <ErrorText text={error} />
      {posts &&
        NETWORKS.map(([key, label]) => (
          <div key={key} className="flex flex-col gap-1 rounded-md border border-line p-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold tracking-wider text-text-muted uppercase">{label}</span>
              <button type="button" className="cursor-pointer text-[12px] font-semibold text-primary hover:underline" onClick={() => copy(key, posts[key])}>
                {copied === key ? "Copied" : "Copy"}
              </button>
            </div>
            <p className="text-[12px] whitespace-pre-line text-text-main">{posts[key]}</p>
          </div>
        ))}
      {posts && <p className="text-[11px] text-text-muted">Add the link to the magazine once your page is released.</p>}
    </>
  );
}
