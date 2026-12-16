"use client";

import type { Editor } from "@tiptap/react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button, buttonClasses } from "@/components/ui/Button";
import { formControl, formLabel } from "@/components/ui/Form";
import { cn } from "@/lib/cn";
import { ROLE_NAMES, STATUS_NAMES, type AiAllowance } from "@/lib/research/access";
import { docOfView } from "@/lib/research/document";
import type { PaperView } from "@/lib/research/papers";
import { countWords, PAPER_CSS, renderPaper, sectionWords, type PaperFigure } from "@/lib/research/render";
import { templateById, type PaperSection } from "@/lib/research/templates";

import { changeSectionsAction, savePaperAction, saveVersionAction } from "../actions";
import { Alert, Pill, scoreTone, STATUS_TONE, useAction } from "../ui";
import { FormatBar, SectionEditor } from "./SectionEditor";
import { STUDIO_CSS } from "./studioCss";
import { AssistantTab } from "./tabs/Assistant";
import { FeedbackTab } from "./tabs/Feedback";
import { FiguresTab } from "./tabs/Figures";
import { FilesTab } from "./tabs/Files";
import { HealthTab } from "./tabs/Health";
import { IntegrityTab } from "./tabs/Integrity";
import { PeerReviewTab } from "./tabs/PeerReview";
import { PeopleTab } from "./tabs/People";
import { PublishTab } from "./tabs/Publish";
import { ReferencesTab } from "./tabs/References";
import { VersionsTab } from "./tabs/Versions";

export interface WorkspaceProps {
  view: PaperView;
  allowance: AiAllowance;
  supervisors: { id: string; name: string; role: string }[];
  circles: { id: string; name: string }[];
  isAuthorAccount: boolean;
  reportHistory: { id: string; score: number; createdAt: string }[];
  aiConfigured: boolean;
  originalityConfigured: boolean;
  /** ?tab= from the link (the student dashboard links straight to feedback, the health report or publishing). */
  initialTab?: string;
}

/** The parts of the paper the editor changes and autosaves. */
export interface LocalDoc {
  title: string;
  abstract: string;
  keywords: string[];
  sections: PaperSection[];
  figures: PaperFigure[];
}

type TabId = "write" | "preview" | "references" | "figures" | "files" | "assistant" | "health" | "feedback" | "versions" | "people" | "integrity" | "publish" | "peer";

const TAB_LABELS: Record<TabId, string> = {
  write: "Write",
  preview: "Preview",
  references: "References",
  figures: "Figures & tables",
  files: "Files",
  assistant: "AI assistant",
  health: "Health report",
  feedback: "Feedback",
  versions: "Versions",
  people: "People",
  integrity: "AI declaration",
  publish: "Publish",
  peer: "Peer reviews",
};

type SaveState = "saved" | "dirty" | "saving" | "error";

export function Workspace(props: WorkspaceProps) {
  const { view } = props;
  const can = useCallback((a: string) => view.abilities.includes(a as never), [view.abilities]);
  const editable = can("edit");
  const template = templateById(view.paperType);
  const isPeer = view.myRole === "peer";

  const tabs = useMemo(() => {
    const t: TabId[] = ["write", "preview", "references", "figures"];
    if (!isPeer) t.push("files");
    if (can("run_ai")) t.push("assistant");
    if (!isPeer) t.push("health", "feedback");
    if (editable || can("supervise")) t.push("versions");
    if (!isPeer) t.push("people", "integrity");
    if (can("publish") || view.status === "sent") t.push("publish");
    if (isPeer || view.peerReviews.length || view.circleId) t.push("peer");
    return t;
  }, [can, editable, isPeer, view.status, view.peerReviews.length, view.circleId]);
  const [tab, setTab] = useState<TabId>(() => (props.initialTab && tabs.includes(props.initialTab as TabId) ? (props.initialTab as TabId) : isPeer ? "peer" : "write"));

  // ---- the editable document, autosaved ----
  const [doc, setDoc] = useState<LocalDoc>({ title: view.title, abstract: view.abstract, keywords: view.keywords, sections: view.sections, figures: view.figures });
  const docRef = useRef(doc);
  const [save, setSave] = useState<SaveState>("saved");
  const [saveError, setSaveError] = useState<string | null>(null);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef<Promise<boolean> | null>(null);

  const flush = useCallback(async (): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    if (saving.current) await saving.current;
    if (!dirty.current) return true;
    dirty.current = false;
    setSave("saving");
    const d = docRef.current;
    const p = savePaperAction(view.id, { title: d.title, abstract: d.abstract, keywords: d.keywords, sections: d.sections.map((s) => ({ id: s.id, heading: s.heading, html: s.html })), figures: d.figures })
      .then((r) => {
        if (r.ok) {
          setSave(dirty.current ? "dirty" : "saved");
          setSaveError(null);
          return true;
        }
        dirty.current = true;
        setSave("error");
        setSaveError(r.error);
        return false;
      })
      .catch(() => {
        dirty.current = true;
        setSave("error");
        setSaveError("Couldn't save. Check your connection; your text is kept here.");
        return false;
      });
    saving.current = p;
    const ok = await p;
    saving.current = null;
    return ok;
  }, [view.id]);

  const update = useCallback(
    (patch: Partial<LocalDoc> | ((d: LocalDoc) => Partial<LocalDoc>)) => {
      if (!editable) return;
      const next = { ...docRef.current, ...(typeof patch === "function" ? patch(docRef.current) : patch) };
      docRef.current = next;
      setDoc(next);
      dirty.current = true;
      setSave("dirty");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), 1500);
    },
    [editable, flush],
  );

  // Section structure changes (add, move, delete) come back from the server: keep the local text for sections we have.
  const structureKey = view.sections.map((s) => s.id).join("|");
  useEffect(() => {
    const local = new Map(docRef.current.sections.map((s) => [s.id, s]));
    const next = { ...docRef.current, sections: view.sections.map((s) => local.get(s.id) ?? s) };
    docRef.current = next;
    setDoc(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [structureKey]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current) {
        void flush();
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [flush]);

  const totalWords = doc.sections.reduce((n, s) => n + sectionWords(s.html), 0);

  // ---- header actions ----
  const versionAct = useAction();
  const saveVersion = async () => {
    const label = window.prompt("Name this version (optional), e.g. \"Draft for supervisor\"", "");
    if (label === null) return;
    await flush();
    void versionAct.run(() => saveVersionAction(view.id, label), { done: "Version saved." });
  };
  const openPrint = async () => {
    await flush();
    window.open(`/research-print/paper/${view.id}`, "_blank", "noopener");
  };

  return (
    <div>
      <style>{STUDIO_CSS + PAPER_CSS}</style>
      {/* header */}
      <div className="mb-5 rounded-xl border border-line/60 bg-bg-secondary px-6 py-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] max-[640px]:px-4">
        <div className="mb-2 flex flex-wrap items-center gap-2 text-[12px] text-text-muted">
          <Link href="/research" className="hover:text-primary">
            Research Studio
          </Link>
          <span>/</span>
          <span>{template.name}</span>
          <Pill tone={STATUS_TONE[view.status] ?? "muted"}>{STATUS_NAMES[view.status] ?? view.status}</Pill>
          {view.report && <Pill tone={scoreTone(view.report.score)}>Readiness {view.report.score}</Pill>}
          {view.award && <Pill tone="good">★ {view.award}</Pill>}
          {view.myRole !== "owner" && <Pill tone="info">You: {ROLE_NAMES[view.myRole]}</Pill>}
        </div>
        {editable ? (
          <input
            aria-label="Paper title"
            className="w-full bg-transparent font-heading text-[22px] font-semibold text-text-main outline-none placeholder:text-text-muted/50"
            value={doc.title}
            placeholder="Untitled paper"
            maxLength={300}
            onChange={(e) => update({ title: e.target.value })}
          />
        ) : (
          <h2 className="font-heading text-[22px] font-semibold text-text-main">{doc.title || "Untitled paper"}</h2>
        )}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[12.5px] text-text-muted">
            By {[view.owner.name, ...view.members.filter((m) => m.role === "coauthor").map((m) => m.name)].join(", ")}
            {view.institution ? ` · ${view.institution.name}` : ""} · {totalWords.toLocaleString("en-AU")} words
            {view.dueAt ? ` · due ${new Date(view.dueAt).toLocaleDateString("en-AU")}` : ""}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {editable && (
              <span className={cn("text-[12px]", save === "error" ? "text-danger" : "text-text-muted")} aria-live="polite">
                {save === "saving" ? "Saving…" : save === "dirty" ? "Unsaved changes" : save === "error" ? "Not saved" : "All changes saved"}
              </span>
            )}
            {editable && (
              <Button variant="secondary" size="sm" onClick={saveVersion} disabled={versionAct.pending}>
                Save version
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={openPrint}>
              Print / PDF
            </Button>
            <a className={buttonClasses("secondary", "sm")} href={`/api/research/${view.id}/word`} onClick={() => void flush()}>
              Word
            </a>
          </div>
        </div>
        {saveError && <Alert error={saveError} />}
        <Alert error={versionAct.error} notice={versionAct.notice} />
      </div>

      {/* tabs */}
      <div className="mb-5 flex gap-1 overflow-x-auto rounded-xl border border-line/60 bg-bg-secondary p-1.5" role="tablist">
        {tabs.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => {
              void flush();
              setTab(t);
            }}
            className={cn("shrink-0 rounded-lg px-3.5 py-2 text-[13px] font-semibold transition-colors", tab === t ? "bg-primary text-text-inverse" : "text-text-muted hover:bg-bg-tertiary hover:text-text-main")}
          >
            {TAB_LABELS[t]}
            {t === "feedback" && view.comments.filter((c) => c.status === "open" && !c.parentId).length > 0 && (
              <span className="ml-1.5 rounded-full bg-warning px-1.5 text-[10.5px] text-white">{view.comments.filter((c) => c.status === "open" && !c.parentId).length}</span>
            )}
          </button>
        ))}
      </div>

      {tab === "write" && <WriteTab view={view} doc={doc} update={update} editable={editable} flush={flush} />}
      {tab === "preview" && <PreviewTab view={view} doc={doc} />}
      {tab === "references" && <ReferencesTab view={view} editable={editable} canSettings={can("manage_people")} sections={doc.sections} />}
      {tab === "figures" && <FiguresTab view={view} doc={doc} update={update} editable={editable} />}
      {tab === "files" && <FilesTab view={view} editable={editable} />}
      {tab === "assistant" && <AssistantTab view={view} doc={doc} allowance={props.allowance} aiConfigured={props.aiConfigured} />}
      {tab === "health" && <HealthTab view={view} history={props.reportHistory} canRun={can("run_report")} flush={flush} aiConfigured={props.aiConfigured} originalityConfigured={props.originalityConfigured} />}
      {tab === "feedback" && <FeedbackTab view={view} doc={doc} flush={flush} />}
      {tab === "versions" && <VersionsTab view={view} editable={editable} flush={flush} />}
      {tab === "people" && <PeopleTab view={view} supervisors={props.supervisors} circles={props.circles} />}
      {tab === "integrity" && <IntegrityTab view={view} />}
      {tab === "publish" && <PublishTab view={view} isAuthorAccount={props.isAuthorAccount} flush={flush} doc={doc} />}
      {tab === "peer" && <PeerReviewTab view={view} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Write
// ---------------------------------------------------------------------------

function WriteTab({ view, doc, update, editable, flush }: { view: PaperView; doc: LocalDoc; update: (p: Partial<LocalDoc> | ((d: LocalDoc) => Partial<LocalDoc>)) => void; editable: boolean; flush: () => Promise<boolean> }) {
  const template = templateById(view.paperType);
  const [active, setActive] = useState<Editor | null>(null);
  const [, force] = useState(0);
  const [insert, setInsert] = useState<null | "cite" | "figure" | "equation" | "footnote">(null);
  const structure = useAction();

  // re-render the format bar as the selection moves
  useEffect(() => {
    if (!active) return;
    const tick = () => force((n) => n + 1);
    active.on("selectionUpdate", tick);
    active.on("transaction", tick);
    return () => {
      active.off("selectionUpdate", tick);
      active.off("transaction", tick);
    };
  }, [active]);

  const put = (text: string) => {
    if (!active || !active.isEditable) return;
    // Inline citations, figure references and inline equations read as words: keep a space before them.
    // Footnote markers ([^…]) attach to the word before, and placements ([[fig:…]]) stand on their own.
    const { from } = active.state.selection;
    const before = from > 1 ? active.state.doc.textBetween(from - 1, from, "\n", "\n") : "";
    const inline = /^(\[@|\[(fig|tab):|\$(?!\$))/.test(text);
    active.chain().focus().insertContent(inline && before && !/\s/.test(before) ? ` ${text}` : text).run();
    setInsert(null);
  };

  const abstractWords = countWords(doc.abstract);
  const changeStructure = async (op: Parameters<typeof changeSectionsAction>[1]) => {
    await flush();
    void structure.run(() => changeSectionsAction(view.id, op));
  };

  return (
    <div className="grid gap-5">
      {editable && (
        <div className="sticky top-2 z-10 rounded-xl border border-line/60 bg-bg-secondary/95 px-3 py-2 shadow-[0_2px_8px_rgba(15,23,42,0.06)] backdrop-blur">
          <FormatBar
            editor={active}
            extra={
              <>
                <span className="mx-1 h-5 w-px bg-line" />
                {(["cite", "footnote", "equation", "figure"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    disabled={!active}
                    onClick={() => setInsert(insert === k ? null : k)}
                    className={cn("inline-flex h-8 items-center rounded-md px-2.5 text-[12.5px] font-semibold text-primary hover:bg-primary-glow disabled:opacity-40", insert === k && "bg-primary-glow")}
                  >
                    {k === "cite" ? "Cite" : k === "footnote" ? "Footnote" : k === "equation" ? "Equation" : "Figure / table"}
                  </button>
                ))}
              </>
            }
          />
          {!active && <p className="px-1 pt-1 text-[11.5px] text-text-muted">Click into a section to format it or insert citations.</p>}
          {insert && active && <InsertPanel kind={insert} view={view} doc={doc} put={put} close={() => setInsert(null)} />}
        </div>
      )}

      {/* abstract and keywords */}
      <div className="rounded-xl border border-line/60 bg-bg-secondary p-5">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <label htmlFor="abstract" className="font-heading text-[15px] font-semibold text-text-main">
            Abstract
          </label>
          <span className={cn("text-[12px]", abstractWords > template.abstractMaxWords ? "text-danger" : "text-text-muted")}>
            {abstractWords} / {template.abstractMaxWords} words
          </span>
        </div>
        <textarea
          id="abstract"
          className={cn(formControl, "min-h-[120px] leading-relaxed")}
          value={doc.abstract}
          readOnly={!editable}
          placeholder="Write the abstract last: aim, method, main findings, conclusion."
          onChange={(e) => update({ abstract: e.target.value })}
        />
        <div className="mt-3">
          <label htmlFor="keywords" className={formLabel}>
            Keywords ({template.keywordsMin}–{template.keywordsMax}, separated by commas)
          </label>
          <KeywordsInput value={doc.keywords} editable={editable} onChange={(k) => update({ keywords: k })} />
        </div>
      </div>

      {doc.sections.map((s, i) => {
        const t = template.sections.find((x) => x.id === s.id);
        const words = sectionWords(s.html);
        const over = t?.maxWords !== undefined && words > t.maxWords;
        const under = t?.minWords !== undefined && words > 0 && words < t.minWords;
        return (
          <div key={s.id} className="rounded-xl border border-line/60 bg-bg-secondary p-5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span className="text-[12px] font-semibold text-text-muted">{i + 1}.</span>
                {editable ? (
                  <input
                    aria-label="Section heading"
                    className="min-w-0 flex-1 bg-transparent font-heading text-[15px] font-semibold text-text-main outline-none"
                    value={s.heading}
                    maxLength={120}
                    onChange={(e) => update((d) => ({ sections: d.sections.map((x) => (x.id === s.id ? { ...x, heading: e.target.value } : x)) }))}
                  />
                ) : (
                  <h3 className="font-heading text-[15px] font-semibold text-text-main">{s.heading}</h3>
                )}
                {t?.required && <Pill tone="muted">Required</Pill>}
              </div>
              <div className="flex items-center gap-1">
                <span className={cn("mr-2 text-[12px]", over ? "text-danger" : under ? "text-warning" : "text-text-muted")}>
                  {words} words{t?.minWords || t?.maxWords ? ` (${t.minWords ?? 0}–${t.maxWords ?? "∞"})` : ""}
                </span>
                {editable && (
                  <>
                    <button type="button" className="rounded px-1.5 text-[13px] text-text-muted hover:bg-bg-tertiary disabled:opacity-30" disabled={i === 0 || structure.pending} onClick={() => changeStructure({ kind: "move", id: s.id, dir: "up" })} aria-label="Move section up">
                      ↑
                    </button>
                    <button type="button" className="rounded px-1.5 text-[13px] text-text-muted hover:bg-bg-tertiary disabled:opacity-30" disabled={i === doc.sections.length - 1 || structure.pending} onClick={() => changeStructure({ kind: "move", id: s.id, dir: "down" })} aria-label="Move section down">
                      ↓
                    </button>
                    {!t && (
                      <button
                        type="button"
                        className="rounded px-1.5 text-[12px] text-danger hover:bg-bg-tertiary"
                        disabled={structure.pending}
                        onClick={() => {
                          if (window.confirm(`Delete the section "${s.heading}" and its text?`)) void changeStructure({ kind: "delete", id: s.id });
                        }}
                      >
                        Delete
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
            {t?.guidance && <p className="mb-2 text-[12.5px] leading-relaxed text-text-muted">{t.guidance}</p>}
            <SectionEditor
              html={s.html}
              editable={editable}
              placeholder={editable ? "Write this section…" : ""}
              onFocus={setActive}
              onChange={(html) => update((d) => ({ sections: d.sections.map((x) => (x.id === s.id ? { ...x, html } : x)) }))}
            />
          </div>
        );
      })}

      {editable && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={structure.pending}
            onClick={() => {
              const heading = window.prompt("Section heading, e.g. \"Appendix A: Survey questions\"");
              if (heading?.trim()) void changeStructure({ kind: "add", heading: heading.trim() });
            }}
          >
            + Add section or appendix
          </Button>
          <Alert error={structure.error} />
        </div>
      )}

      <TokenHelp />
    </div>
  );
}

function KeywordsInput({ value, editable, onChange }: { value: string[]; editable: boolean; onChange: (k: string[]) => void }) {
  const [text, setText] = useState(value.join(", "));
  return (
    <input
      id="keywords"
      className={formControl}
      value={text}
      readOnly={!editable}
      placeholder="e.g. urban heat, green roofs, Sydney"
      onChange={(e) => {
        setText(e.target.value);
        onChange(
          e.target.value
            .split(/[,;]/)
            .map((k) => k.trim())
            .filter(Boolean),
        );
      }}
    />
  );
}

function InsertPanel({ kind, view, doc, put, close }: { kind: "cite" | "figure" | "equation" | "footnote"; view: PaperView; doc: LocalDoc; put: (t: string) => void; close: () => void }) {
  const [q, setQ] = useState("");
  const [locator, setLocator] = useState("");
  const [display, setDisplay] = useState(false);
  const box = "mt-2 rounded-lg border border-line bg-bg-primary p-3";
  if (kind === "cite") {
    const refs = view.references.filter((r) => {
      const s = `${r.key} ${r.data.title} ${r.data.authors.map((a) => a.family ?? a.literal ?? "").join(" ")} ${r.data.year ?? ""}`.toLowerCase();
      return s.includes(q.toLowerCase());
    });
    return (
      <div className={box}>
        {view.references.length === 0 ? (
          <p className="text-[12.5px] text-text-muted">Add sources in the References tab first (by DOI, ISBN, URL, import or the literature finder).</p>
        ) : (
          <>
            <div className="mb-2 flex flex-wrap gap-2">
              <input autoFocus className={cn(formControl, "max-w-xs py-1.5")} placeholder="Search your references" value={q} onChange={(e) => setQ(e.target.value)} />
              <input className={cn(formControl, "max-w-[160px] py-1.5")} placeholder="Page (optional)" value={locator} onChange={(e) => setLocator(e.target.value)} />
            </div>
            <ul className="max-h-56 overflow-y-auto">
              {refs.map((r) => (
                <li key={r.id}>
                  <button type="button" className="w-full rounded-md px-2 py-1.5 text-left text-[12.5px] hover:bg-bg-tertiary" onClick={() => put(`[@${r.key}${locator.trim() ? `, ${locator.trim()}` : ""}]`)}>
                    <span className="font-mono text-[11.5px] text-primary">@{r.key}</span> <span className="text-text-main">{r.data.title}</span>
                    <span className="text-text-muted"> · {r.data.authors[0]?.family ?? r.data.authors[0]?.literal ?? ""} {r.data.year ?? ""}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-[11.5px] text-text-muted">To cite several at once, type them inside one bracket: [@smith2020; @lee2021].</p>
          </>
        )}
      </div>
    );
  }
  if (kind === "figure") {
    return (
      <div className={box}>
        {doc.figures.length === 0 ? (
          <p className="text-[12.5px] text-text-muted">Add figures and tables in the Figures &amp; tables tab first.</p>
        ) : (
          <ul className="grid gap-1">
            {doc.figures.map((f) => {
              const p = f.kind === "table" ? "tab" : "fig";
              return (
                <li key={f.id} className="flex flex-wrap items-center gap-2 text-[12.5px]">
                  <span className="font-mono text-[11.5px] text-primary">
                    {p}:{f.label}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-text-main">{f.caption || "(no caption)"}</span>
                  <button type="button" className={buttonClasses("secondary", "sm")} onClick={() => put(`[[${p}:${f.label}]]`)}>
                    Place here
                  </button>
                  <button type="button" className={buttonClasses("secondary", "sm")} onClick={() => put(`[${p}:${f.label}]`)}>
                    Refer to it
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }
  if (kind === "equation") {
    return (
      <div className={box}>
        <div className="flex flex-wrap items-center gap-2">
          <input autoFocus className={cn(formControl, "max-w-md flex-1 py-1.5 font-mono")} placeholder="LaTeX, e.g. \bar{x} = \frac{1}{n}\sum_{i=1}^{n} x_i" value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="flex items-center gap-1.5 text-[12.5px] text-text-main">
            <input type="checkbox" checked={display} onChange={(e) => setDisplay(e.target.checked)} /> Numbered, on its own line
          </label>
          <Button size="sm" disabled={!q.trim()} onClick={() => put(display ? `$$${q.trim()}$$` : `$${q.trim()}$`)}>
            Insert
          </Button>
        </div>
        {q.trim() && (
          <div className="paper mt-2 rounded-md bg-bg-secondary px-3 py-2" dangerouslySetInnerHTML={{ __html: renderPaper({ title: "", abstract: "", keywords: [], sections: [{ id: "x", heading: "", html: `<p>${(display ? `$$${q}$$` : `$${q}$`).replace(/</g, "&lt;")}</p>` }], figures: [], references: [], citationStyle: "apa" }).bodyHtml.replace(/<h2>.*?<\/h2>/, "") }} />
        )}
      </div>
    );
  }
  return (
    <div className={box}>
      <div className="flex flex-wrap items-center gap-2">
        <input autoFocus className={cn(formControl, "max-w-xl flex-1 py-1.5")} placeholder="The footnote's text" value={q} maxLength={1000} onChange={(e) => setQ(e.target.value)} />
        <Button size="sm" disabled={!q.trim() || q.includes("]")} onClick={() => put(`[^${q.trim()}]`)}>
          Insert
        </Button>
        <Button size="sm" variant="secondary" onClick={close}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function TokenHelp() {
  return (
    <details className="rounded-xl border border-line/60 bg-bg-secondary px-5 py-3 text-[12.5px] text-text-muted">
      <summary className="cursor-pointer font-semibold text-text-main">How citations, figures, footnotes and equations work</summary>
      <ul className="mt-2 grid gap-1 leading-relaxed">
        <li>
          <code>[@key]</code> cites a reference; <code>[@key, p. 12]</code> adds a page; <code>[@a; @b]</code> cites two. The reference list is built from what you cite, in your chosen style.
        </li>
        <li>
          <code>[[fig:label]]</code> places a figure (or <code>[[tab:label]]</code> a table) and numbers it; <code>[fig:label]</code> in a sentence becomes “Figure 2”.
        </li>
        <li>
          <code>[^note text]</code> adds a numbered footnote. <code>$x^2$</code> is an inline equation; <code>$$…$$</code> is a numbered equation on its own line.
        </li>
        <li>Open the Preview tab to see the finished paper.</li>
      </ul>
    </details>
  );
}

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

function PreviewTab({ view, doc }: { view: PaperView; doc: LocalDoc }) {
  const r = useMemo(() => renderPaper(docOfView({ ...view, ...doc }), { mathAs: "mathml" }), [view, doc]);
  const problems = [
    r.missingKeys.length ? `Cited but not in your references: ${r.missingKeys.map((k) => `@${k}`).join(", ")}` : null,
    r.unknownFigureRefs.length ? `Refers to figures that don't exist: ${r.unknownFigureRefs.join(", ")}` : null,
    r.uncitedKeys.length ? `${r.uncitedKeys.length} reference${r.uncitedKeys.length === 1 ? " is" : "s are"} in the list but never cited in the text.` : null,
  ].filter(Boolean);
  return (
    <div>
      {problems.length > 0 && (
        <div className="mb-4 rounded-lg border border-warning/40 bg-[rgba(217,119,6,0.08)] px-4 py-3 text-[13px] text-text-main">
          {problems.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      )}
      <article className="paper paper-preview">
        <h1>{doc.title || "Untitled paper"}</h1>
        {doc.abstract.trim() && (
          <section className="paper-abstract">
            <h2>Abstract</h2>
            {doc.abstract.split(/\n{2,}/).map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </section>
        )}
        {doc.keywords.length > 0 && (
          <p className="paper-keywords">
            <strong>Keywords:</strong> {doc.keywords.join("; ")}
          </p>
        )}
        <div dangerouslySetInnerHTML={{ __html: r.bodyHtml + r.referencesHtml + r.footnotesHtml }} />
      </article>
    </div>
  );
}
