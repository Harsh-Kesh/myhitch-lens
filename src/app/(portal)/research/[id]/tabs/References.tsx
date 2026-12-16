"use client";

import { useMemo, useState } from "react";

import { Button, buttonClasses } from "@/components/ui/Button";
import { formControl, formLabel } from "@/components/ui/Form";
import { cn } from "@/lib/cn";
import { buildBibliography, CITATION_STYLES, REF_TYPE_LABELS, REF_TYPES, STYLE_LABELS, type Person, type RefData, type RefType } from "@/lib/research/citations";
import type { LiteratureResult } from "@/lib/research/literature";
import type { PaperView, ReferenceView } from "@/lib/research/papers";
import { citedKeysInOrder } from "@/lib/research/render";
import type { PaperSection } from "@/lib/research/templates";

import {
  addReferenceAction,
  addReferenceByDoiAction,
  addReferenceByIsbnAction,
  addReferenceByUrlAction,
  deleteReferenceAction,
  importReferencesAction,
  savePaperSettingsAction,
  searchLiteratureAction,
  searchTermsAction,
  updateReferenceAction,
} from "../../actions";
import { Alert, Muted, Panel, Pill, useAction } from "../../ui";

const personsToText = (ps: Person[] = []) => ps.map((p) => (p.literal ? p.literal : [p.family, p.given].filter(Boolean).join(", "))).join("; ");
const textToPersons = (t: string): Person[] =>
  t
    .split(";")
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => {
      if (x.startsWith("{") && x.endsWith("}")) return { literal: x.slice(1, -1) };
      const [family, given] = x.split(",").map((y) => y.trim());
      return given ? { family, given } : { literal: family };
    });

export function ReferencesTab({ view, editable, canSettings, sections }: { view: PaperView; editable: boolean; canSettings: boolean; sections: PaperSection[] }) {
  const cited = useMemo(() => citedKeysInOrder(sections), [sections]);
  const bib = useMemo(() => buildBibliography(view.references.map((r) => ({ key: r.key, data: r.data })), view.citationStyle, cited), [view.references, view.citationStyle, cited]);
  const htmlByKey = new Map(bib.entries.map((e) => [e.key, e.html]));
  const ordered = bib.entries.map((e) => view.references.find((r) => r.key === e.key)!).filter(Boolean);
  const style = useAction();
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <div className="grid gap-5">
      {editable && <AddSources view={view} />}
      {editable && <LiteratureFinder paperId={view.id} />}

      <Panel
        title={`Reference list (${view.references.length})`}
        actions={
          <div className="flex items-center gap-2">
            <label htmlFor="cite-style" className="text-[12px] font-semibold text-text-muted">
              Style
            </label>
            <select
              id="cite-style"
              className={cn(formControl, "w-auto py-1.5")}
              value={view.citationStyle}
              disabled={!canSettings || style.pending}
              onChange={(e) => void style.run(() => savePaperSettingsAction(view.id, { citationStyle: e.target.value }))}
            >
              {CITATION_STYLES.map((s) => (
                <option key={s} value={s}>
                  {STYLE_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
        }
      >
        <Alert error={style.error} />
        {ordered.length === 0 ? (
          <Muted>No references yet. Add them above, then cite them in the text with the Cite button.</Muted>
        ) : (
          <ol className="grid gap-2">
            {ordered.map((r) => (
              <li key={r.id} className="rounded-lg border border-line/70 px-3 py-2.5">
                {editing === r.id ? (
                  <RefForm
                    initial={r.data}
                    submitLabel="Save"
                    onCancel={() => setEditing(null)}
                    onSubmit={(data) => updateReferenceAction(view.id, r.id, data)}
                    onDone={() => setEditing(null)}
                  />
                ) : (
                  <RefRow r={r} html={htmlByKey.get(r.key) ?? ""} cited={cited.includes(r.key)} editable={editable} paperId={view.id} onEdit={() => setEditing(r.id)} />
                )}
              </li>
            ))}
          </ol>
        )}
      </Panel>
    </div>
  );
}

function RefRow({ r, html, cited, editable, paperId, onEdit }: { r: ReferenceView; html: string; cited: boolean; editable: boolean; paperId: string; onEdit: () => void }) {
  const del = useAction();
  return (
    <div>
      <div className="paper text-[13.5px] leading-relaxed" dangerouslySetInnerHTML={{ __html: html }} />
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11.5px]">
        <span className="font-mono text-primary">@{r.key}</span>
        <Pill tone="muted">{REF_TYPE_LABELS[r.data.type]}</Pill>
        {cited ? <Pill tone="good">Cited</Pill> : <Pill tone="warn">Not cited yet</Pill>}
        {r.retracted && <Pill tone="bad">Retracted</Pill>}
        {r.doiStatus === "found" && !r.retracted && <Pill tone="good">DOI checked</Pill>}
        {r.doiStatus === "not_found" && <Pill tone="bad">DOI not found</Pill>}
        {editable && (
          <span className="ml-auto flex gap-1">
            <button type="button" className="rounded px-2 py-0.5 font-semibold text-primary hover:bg-primary-glow" onClick={onEdit}>
              Edit
            </button>
            <button
              type="button"
              className="rounded px-2 py-0.5 font-semibold text-danger hover:bg-bg-tertiary"
              disabled={del.pending}
              onClick={() => {
                if (window.confirm(cited ? "This reference is cited in your text. Delete it anyway?" : "Delete this reference?")) void del.run(() => deleteReferenceAction(paperId, r.id));
              }}
            >
              Delete
            </button>
          </span>
        )}
      </div>
      <Alert error={del.error} />
    </div>
  );
}

function AddSources({ view }: { view: PaperView }) {
  const [mode, setMode] = useState<"doi" | "isbn" | "url" | "manual" | "import">("doi");
  const [value, setValue] = useState("");
  const [title, setTitle] = useState("");
  const act = useAction();
  const modes = [
    ["doi", "DOI"],
    ["isbn", "ISBN"],
    ["url", "Web link"],
    ["manual", "By hand"],
    ["import", "Import BibTeX / RIS / Zotero"],
  ] as const;

  const submit = () => {
    if (mode === "doi") void act.run(() => addReferenceByDoiAction(view.id, value), { done: "Added from Crossref.", onOk: (r) => (setValue(""), r.retracted && window.alert("Warning: Crossref records this paper as retracted. Don't rely on it.")) });
    if (mode === "isbn") void act.run(() => addReferenceByIsbnAction(view.id, value), { done: "Added from Open Library.", onOk: () => setValue("") });
    if (mode === "url") void act.run(() => addReferenceByUrlAction(view.id, value, title), { onOk: (r) => (setValue(""), setTitle(""), act.setNotice(r.viaDoi ? "The link had a DOI: added from Crossref." : "Added as a web page. Edit it to add the author and date.")) });
  };

  return (
    <Panel title="Add sources">
      <div className="mb-3 flex flex-wrap gap-1">
        {modes.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setMode(id);
              act.setError(null);
              act.setNotice(null);
            }}
            className={cn("rounded-lg px-3 py-1.5 text-[12.5px] font-semibold", mode === id ? "bg-primary-glow text-primary" : "text-text-muted hover:bg-bg-tertiary")}
          >
            {label}
          </button>
        ))}
      </div>
      {(mode === "doi" || mode === "isbn" || mode === "url") && (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <input
            className={cn(formControl, "max-w-md flex-1")}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={mode === "doi" ? "10.1038/s41586-020-2649-2 or https://doi.org/…" : mode === "isbn" ? "978-0-19-953556-9" : "https://…"}
          />
          {mode === "url" && <input className={cn(formControl, "max-w-xs")} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Page title (if the link has no DOI)" />}
          <Button type="submit" disabled={act.pending || !value.trim()}>
            {act.pending ? "Looking up…" : "Add"}
          </Button>
        </form>
      )}
      {mode === "manual" && <RefForm submitLabel="Add reference" onSubmit={(data) => addReferenceAction(view.id, data)} onDone={() => act.setNotice("Reference added.")} />}
      {mode === "import" && <ImportForm paperId={view.id} />}
      {mode === "doi" && <Muted className="mt-2">Details come from Crossref, the DOI registry, so they are real and complete. Retracted papers are flagged.</Muted>}
      <Alert error={act.error} notice={act.notice} />
    </Panel>
  );
}

function ImportForm({ paperId }: { paperId: string }) {
  const [text, setText] = useState("");
  const act = useAction();
  return (
    <div>
      <Muted className="mb-2">
        From Zotero, Mendeley or EndNote: export the collection as BibTeX (.bib), RIS (.ris) or CSL JSON, then choose the file or paste its text. Duplicates (same DOI) are skipped.
      </Muted>
      <input
        type="file"
        accept=".bib,.ris,.json,.txt"
        className="mb-2 block text-[13px]"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          if (f.size > 2_000_000) {
            act.setError("That file is over 2 MB. Export a smaller collection.");
            return;
          }
          setText(await f.text());
        }}
      />
      <textarea className={cn(formControl, "min-h-[120px] font-mono text-[12px]")} value={text} onChange={(e) => setText(e.target.value)} placeholder="@article{smith2020, …}" />
      <Button
        className="mt-2"
        disabled={act.pending || !text.trim()}
        onClick={() =>
          void act.run(() => importReferencesAction(paperId, text), {
            onOk: (r) => {
              setText("");
              act.setNotice(`Imported ${r.added} reference${r.added === 1 ? "" : "s"} from ${r.format.toUpperCase()}${r.skipped ? ` (${r.skipped} skipped as duplicates or unreadable)` : ""}.`);
            },
          })
        }
      >
        {act.pending ? "Importing…" : "Import"}
      </Button>
      <Alert error={act.error} notice={act.notice} />
    </div>
  );
}

function RefForm({ initial, submitLabel, onSubmit, onDone, onCancel }: { initial?: RefData; submitLabel: string; onSubmit: (d: RefData) => Promise<{ ok: true } | { ok: false; error: string }>; onDone: () => void; onCancel?: () => void }) {
  const [d, setD] = useState<RefData>(initial ?? { type: "article", authors: [], title: "" });
  const [authors, setAuthors] = useState(personsToText(initial?.authors));
  const [editors, setEditors] = useState(personsToText(initial?.editors));
  const act = useAction();
  const set = (k: keyof RefData) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setD({ ...d, [k]: e.target.value || undefined });
  const field = (k: keyof RefData, label: string, placeholder = "", wide = false) => (
    <div className={wide ? "col-span-2 max-[640px]:col-span-1" : ""}>
      <label className={formLabel}>{label}</label>
      <input className={cn(formControl, "py-1.5")} value={(d[k] as string | undefined) ?? ""} placeholder={placeholder} onChange={set(k)} />
    </div>
  );
  const t = d.type;
  return (
    <form
      className="grid grid-cols-2 gap-3 max-[640px]:grid-cols-1"
      onSubmit={(e) => {
        e.preventDefault();
        const data: RefData = { ...d, title: d.title ?? "", authors: textToPersons(authors), ...(editors.trim() ? { editors: textToPersons(editors) } : {}) };
        void act.run(() => onSubmit(data), {
          onOk: () => {
            if (!initial) {
              setD({ type: d.type, authors: [], title: "" });
              setAuthors("");
              setEditors("");
            }
            onDone();
          },
        });
      }}
    >
      <div>
        <label className={formLabel}>Type</label>
        <select className={cn(formControl, "py-1.5")} value={t} onChange={(e) => setD({ ...d, type: e.target.value as RefType })}>
          {REF_TYPES.map((x) => (
            <option key={x} value={x}>
              {REF_TYPE_LABELS[x]}
            </option>
          ))}
        </select>
      </div>
      {field("year", "Year", "2024")}
      <div className="col-span-2 max-[640px]:col-span-1">
        <label className={formLabel}>Authors (Family, Given; …; an organisation in braces: {"{World Health Organization}"})</label>
        <input className={cn(formControl, "py-1.5")} value={authors} onChange={(e) => setAuthors(e.target.value)} placeholder="Smith, Jane A.; Lee, Kim" />
      </div>
      {field("title", "Title", "", true)}
      {(t === "article" || t === "chapter" || t === "conference" || t === "web") && field("container", t === "article" ? "Journal" : t === "web" ? "Website" : t === "chapter" ? "Book title" : "Proceedings / conference", "", true)}
      {t === "chapter" && (
        <div className="col-span-2 max-[640px]:col-span-1">
          <label className={formLabel}>Editors</label>
          <input className={cn(formControl, "py-1.5")} value={editors} onChange={(e) => setEditors(e.target.value)} placeholder="Brown, Alex" />
        </div>
      )}
      {t === "article" && field("volume", "Volume")}
      {t === "article" && field("issue", "Issue")}
      {(t === "article" || t === "chapter" || t === "conference") && field("pages", "Pages", "12–34")}
      {(t === "book" || t === "chapter" || t === "report" || t === "thesis" || t === "conference") && field("publisher", t === "thesis" ? "University" : "Publisher")}
      {(t === "book" || t === "chapter") && field("edition", "Edition", "3")}
      {t === "thesis" && field("genre", "Thesis type", "PhD thesis")}
      {(t === "book" || t === "chapter") && field("isbn", "ISBN")}
      {field("doi", "DOI", "10.…")}
      {field("url", "URL", "https://…")}
      {t === "web" && field("accessed", "Accessed (YYYY-MM-DD)", new Date().toISOString().slice(0, 10))}
      <div className="col-span-2 flex flex-wrap items-center gap-2 max-[640px]:col-span-1">
        <Button type="submit" size="sm" disabled={act.pending}>
          {act.pending ? "Saving…" : submitLabel}
        </Button>
        {onCancel && (
          <Button size="sm" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Alert error={act.error} />
      </div>
    </form>
  );
}

function LiteratureFinder({ paperId }: { paperId: string }) {
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("openalex");
  const [yearFrom, setYearFrom] = useState("");
  const [oa, setOa] = useState(false);
  const [results, setResults] = useState<LiteratureResult[] | null>(null);
  const [added, setAdded] = useState<Set<number>>(new Set());
  const [terms, setTerms] = useState<{ queries: string[]; concepts: string[] } | null>(null);
  const search = useAction();
  const add = useAction();
  const ai = useAction();

  const run = (q = query) =>
    void search.run(() => searchLiteratureAction({ query: q, source, yearFrom: Number(yearFrom) || undefined, openAccessOnly: oa }), {
      refresh: false,
      onOk: (r) => {
        setResults(r.results);
        setAdded(new Set());
      },
    });

  return (
    <Panel title="Literature finder">
      <Muted className="mb-3">Searches real scholarly indexes (OpenAlex, Crossref, Semantic Scholar). Every result is a published record; nothing here is written by AI. Read a source before you cite it.</Muted>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <input className={cn(formControl, "min-w-[220px] flex-1")} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="e.g. green roofs urban heat island" />
        <select className={cn(formControl, "w-auto")} value={source} onChange={(e) => setSource(e.target.value)} aria-label="Index">
          <option value="openalex">OpenAlex</option>
          <option value="crossref">Crossref</option>
          <option value="semantic_scholar">Semantic Scholar</option>
        </select>
        <input className={cn(formControl, "w-[110px]")} value={yearFrom} onChange={(e) => setYearFrom(e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="From year" aria-label="From year" />
        {source !== "crossref" && (
          <label className="flex items-center gap-1.5 text-[12.5px] text-text-main">
            <input type="checkbox" checked={oa} onChange={(e) => setOa(e.target.checked)} /> Free full text only
          </label>
        )}
        <Button type="submit" disabled={search.pending || query.trim().length < 3}>
          {search.pending ? "Searching…" : "Search"}
        </Button>
        <Button
          variant="secondary"
          disabled={ai.pending || query.trim().length < 10}
          onClick={() => void ai.run(() => searchTermsAction(paperId, query), { refresh: false, onOk: (r) => setTerms(r.result) })}
          title="Uses one AI use: turns your question into search terms"
        >
          {ai.pending ? "Thinking…" : "Suggest search terms (AI)"}
        </Button>
      </form>
      <Alert error={search.error || ai.error || add.error} notice={add.notice} />
      {terms && (
        <div className="mt-3 rounded-lg bg-bg-primary p-3 text-[12.5px]">
          <p className="mb-1 font-semibold text-text-main">Try these searches:</p>
          <div className="flex flex-wrap gap-1.5">
            {terms.queries.map((q) => (
              <button
                key={q}
                type="button"
                className="rounded-full bg-primary-glow px-2.5 py-1 font-semibold text-primary"
                onClick={() => {
                  setQuery(q);
                  run(q);
                }}
              >
                {q}
              </button>
            ))}
          </div>
          {terms.concepts.length > 0 && <p className="mt-2 text-text-muted">Also search for: {terms.concepts.join(" · ")}</p>}
        </div>
      )}
      {results && (
        <ul className="mt-4 grid gap-2">
          {results.length === 0 && <Muted>No results. Try different words or another index.</Muted>}
          {results.map((r, i) => (
            <li key={i} className="rounded-lg border border-line/70 px-3 py-2.5">
              <p className="text-[13.5px] font-semibold text-text-main">{r.data.title}</p>
              <p className="text-[12px] text-text-muted">
                {r.data.authors
                  .slice(0, 4)
                  .map((a) => a.family ?? a.literal)
                  .join(", ")}
                {r.data.authors.length > 4 ? " et al." : ""} · {r.data.year ?? "n.d."}
                {r.data.container ? ` · ${r.data.container}` : ""}
                {r.citedBy !== null ? ` · cited by ${r.citedBy}` : ""}
              </p>
              {r.abstract && (
                <details className="mt-1 text-[12.5px] text-text-muted">
                  <summary className="cursor-pointer">Abstract</summary>
                  <p className="mt-1 leading-relaxed">{r.abstract}</p>
                </details>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  disabled={add.pending || added.has(i)}
                  onClick={() => void add.run(() => addReferenceAction(paperId, r.data), { done: "Added to your references.", onOk: () => setAdded(new Set(added).add(i)) })}
                >
                  {added.has(i) ? "Added" : "Add to references"}
                </Button>
                {r.landingUrl && /^https?:\/\//i.test(r.landingUrl) && (
                  <a className={buttonClasses("secondary", "sm")} href={r.landingUrl} target="_blank" rel="noopener noreferrer">
                    Open
                  </a>
                )}
                {r.openAccessUrl && /^https?:\/\//i.test(r.openAccessUrl) && (
                  <a className={buttonClasses("secondary", "sm")} href={r.openAccessUrl} target="_blank" rel="noopener noreferrer">
                    Free full text
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
