"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { Button } from "@/components/ui/Button";
import { formControl, formLabel } from "@/components/ui/Form";
import type { Editor } from "@tiptap/react";

import { RichEditor, ArticlePreviewModal, replaceTextInEditor } from "@/components/ui/RichEditor";
import { insertHeading, insertPullQuote, isPulledQuote } from "@/lib/editorLayout";
import type { LayoutHints, PageBreakdown } from "@/lib/layoutHints";
import type { SeoMetadata } from "@/lib/seoMetadata";
import { ViewHeader } from "@/components/ui/ViewHeader";
import { cn } from "@/lib/cn";
import { LICENSE_OPTIONS } from "@/lib/licenses";

import type { ArticleDestination, ArticleFormat } from "@/generated/prisma/browser";
import { ARTICLE_LANGUAGES } from "@/lib/articleTemplates";
import type { PickerTemplate, TemplateView } from "@/lib/templateDocument";
import { StandalonePreviewModal } from "../article/StandalonePreviewModal";

import { LegalReviewModal } from "./LegalReviewModal";
import { ImportDocumentModal, type ImportApply } from "./ImportDocumentModal";
import type { WritingCheckResult } from "@/lib/writingCheck";
import type { TagSuggestionResult } from "@/lib/tagSuggestions";
import type { ChecklistItem } from "@/lib/preSubmitCheck";
import { feeLabel, smallestTierFor, TIER_LABEL, tierEntitlements, type PublishTier } from "@/lib/publishPackages";

import {
  createDraft,
  listPickerTemplates,
  saveDraft,
  submitForReview,
  listTags,
  loadDraft,
  getMyProfileSummary,
  checkArticleWriting,
  suggestArticleTitleAndExcerpt,
  suggestArticleTags,
  suggestArticleSeo,
  suggestMediaText,
  rewriteSelectedText,
  getLayoutHints,
  runPreSubmitChecklist,
  listCategories,
  measureArticle,
  type MyPlanSummary,
} from "./actions";

const CONTENT_TYPES = [
  { value: "Blog", label: "Blog Post" },
  { value: "News", label: "News" },
  { value: "Report", label: "Report / Industry Whitepaper" },
  { value: "Research Paper", label: "Research Paper" },
];

type LayoutResult = { hints: LayoutHints; pages: PageBreakdown; maxPages: number };

const MAX_TAGS = 5;
const MAX_EXCERPT = 200; // keep in sync with MAX_EXCERPT_CHARS in lib/titleExcerpt.ts
// Keep in sync with lib/seoMetadata.ts
const SEO_TITLE_MAX = 60;
const SEO_DESCRIPTION_MAX = 155;

type SaveStatus = "idle" | "saving" | "saved" | "error";

/**
 * The article editor. `/submit` starts a magazine article (the original flow); `/submit/standalone` starts a
 * standalone article (Independent Article Exchange) from a template. Opening an existing draft uses the draft's
 * own format, whichever route opened it.
 */
export function SubmitEditor({ startFormat = "magazine" }: { startFormat?: ArticleFormat }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get("draft");

  // Standalone articles: their template, the category the author picks and the article's language.
  const [format, setFormat] = useState<ArticleFormat>(startFormat);
  const [template, setTemplate] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState("");
  const [language, setLanguage] = useState("en");
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [templateView, setTemplateView] = useState<TemplateView | null>(null);
  const [startingTemplate, setStartingTemplate] = useState<string | null>(null);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const standalone = format === "standalone";

  const [articleId, setArticleId] = useState<string | null>(editId);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState<string>("");
  const [contentType, setContentType] = useState("Blog");
  const [license, setLicense] = useState("all_rights_reserved");
  const [destination, setDestination] = useState<ArticleDestination>("main_app");
  const [rightsAttested, setRightsAttested] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [draftLoading, setDraftLoading] = useState(!!editId);
  const [showPreview, setShowPreview] = useState(false);
  // Import a document written elsewhere: the modal, a file dropped on the page, and the page-wide drop overlay
  const [showImport, setShowImport] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [draggingFile, setDraggingFile] = useState(false);

  // Revision feedback state
  const [revisionNotes, setRevisionNotes] = useState<string[]>([]);
  const [draftStatus, setDraftStatus] = useState<string>("draft");

  // Tag picker state
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [availableTags, setAvailableTags] = useState<string[]>([]);
  const [showSubmitPanel, setShowSubmitPanel] = useState(false);
  const [isSubmitting, startSubmit] = useTransition();
  // Legal and compliance popup, shown when the author clicks Submit
  const [showLegal, setShowLegal] = useState(false);
  const [legalOpening, setLegalOpening] = useState(false);

  // AI writing check state
  const [showWritingCheck, setShowWritingCheck] = useState(false);
  // Layout hints (pull quotes, headings, page breaks)
  const [showLayout, setShowLayout] = useState(false);
  const [layoutRunning, setLayoutRunning] = useState(false);
  const [layoutError, setLayoutError] = useState<string | null>(null);
  const [layout, setLayout] = useState<LayoutResult | null>(null);
  // Outcome of each Insert button, keyed "q0", "h1", ...
  const [layoutApplied, setLayoutApplied] = useState<Record<string, "done" | "exists" | "missing">>({});
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [checkResult, setCheckResult] = useState<WritingCheckResult | null>(null);
  // Per-suggestion outcome of the Replace button, keyed by its index in the result.
  const [replaceState, setReplaceState] = useState<Record<number, "replaced" | "missing">>({});
  // Excerpt shown on article cards, plus the AI's title/excerpt suggestions for it.
  const [excerpt, setExcerpt] = useState("");
  const [suggesting, setSuggesting] = useState(false);
  const [suggestError, setSuggestError] = useState<string | null>(null);
  const [titleOptions, setTitleOptions] = useState<string[]>([]);
  const [excerptSuggestion, setExcerptSuggestion] = useState("");
  // Pre-submit checklist
  const [checklistRunning, setChecklistRunning] = useState(false);
  const [checklistError, setChecklistError] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<ChecklistItem[] | null>(null);
  // Search metadata (SEO) fields, and the AI's suggestion for them
  const [seoTitle, setSeoTitle] = useState("");
  const [seoDescription, setSeoDescription] = useState("");
  const [seoKeywords, setSeoKeywords] = useState("");
  const [seoSuggesting, setSeoSuggesting] = useState(false);
  const [seoError, setSeoError] = useState<string | null>(null);
  const [seoSuggestion, setSeoSuggestion] = useState<SeoMetadata | null>(null);
  const [tagSuggesting, setTagSuggesting] = useState(false);
  const [tagSuggestError, setTagSuggestError] = useState<string | null>(null);
  const [tagSuggestion, setTagSuggestion] = useState<TagSuggestionResult | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const handleEditorReady = useCallback((editor: Editor | null) => {
    editorRef.current = editor;
  }, []);
  // Latest title, read at click time so the editor doesn't re-render on every keystroke.
  const titleRef = useRef(title);
  useEffect(() => {
    titleRef.current = title;
  }, [title]);
  const handleRewriteText = useCallback(
    (text: string, action: string, instruction?: string) => rewriteSelectedText(text, action, instruction),
    [],
  );
  const handleSuggestMediaText = useCallback(
    async (src: string) => {
      const res = await suggestMediaText(src, titleRef.current);
      return "error" in res ? res : res.result;
    },
    [],
  );

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSaveRef = useRef<{ title?: string; content?: string }>({});
  const initialLoadRef = useRef(false);

  // Escape closes the submit / writing-check panel, matching the app's other modals/panels.
  useEffect(() => {
    if (!showSubmitPanel && !showWritingCheck && !showLayout) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (showLegal) return; // the legal popup handles its own Escape and leaves this panel open
      setShowSubmitPanel(false);
      setShowWritingCheck(false);
      setShowLayout(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [showSubmitPanel, showWritingCheck, showLayout, showLegal]);

  function openImport(file: File | null = null) {
    setImportFile(file);
    setShowImport(true);
  }

  // A file dragged anywhere onto the page opens the import dialog (capture phase, so the editor never sees it).
  useEffect(() => {
    if (showImport || draftLoading) return;
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    function onEnter(e: DragEvent) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setDraggingFile(true);
    }
    function onOver(e: DragEvent) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    }
    function onLeave(e: DragEvent) {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDraggingFile(false);
    }
    function onDrop(e: DragEvent) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      depth = 0;
      setDraggingFile(false);
      const file = e.dataTransfer?.files?.[0];
      if (file) openImport(file);
    }
    window.addEventListener("dragenter", onEnter, true);
    window.addEventListener("dragover", onOver, true);
    window.addEventListener("dragleave", onLeave, true);
    window.addEventListener("drop", onDrop, true);
    return () => {
      window.removeEventListener("dragenter", onEnter, true);
      window.removeEventListener("dragover", onOver, true);
      window.removeEventListener("dragleave", onLeave, true);
      window.removeEventListener("drop", onDrop, true);
      setDraggingFile(false);
    };
  }, [showImport, draftLoading]);

  // Load available tags
  useEffect(() => {
    listTags().then(setAvailableTags);
  }, []);

  // Real author name + verified status, for an accurate preview.
  const [profile, setProfile] = useState<MyPlanSummary>({
    name: "Author",
    verified: false,
    canSponsor: false,
    canEmbedMedia: false,
    allowance: { limit: null, used: 0, allowed: true },
    academic: null,
    packages: null,
  });
  useEffect(() => {
    getMyProfileSummary().then(setProfile);
  }, []);

  // Lens Academic: publish through the author's institution (on by default when they belong to an active one).
  const [throughInstitutionChoice, setThroughInstitution] = useState<boolean | null>(null);
  const [academicDept, setAcademicDept] = useState("");
  const throughInstitution = !!profile.academic?.open && (profile.academic.required || (throughInstitutionChoice ?? true));
  useEffect(() => {
    if (standalone) listCategories().then(setCategories);
  }, [standalone]);

  // A first submission uses up one of the plan's monthly submissions; a resubmission after
  // "changes requested" does not, so only block brand-new ones.
  // With packages (pay per publication) each package has its own monthly cap, checked on the package itself.
  const outOfSubmissions = !profile.packages && !profile.allowance.allowed && draftStatus !== "changes_requested";

  // Pay per publication: the package for this article. Opening the submit panel suggests the cheapest one that fits.
  const [tier, setTier] = useState<PublishTier | null>(null);
  const [measure, setMeasure] = useState<{ pages: number; hasMedia: boolean } | null>(null);
  useEffect(() => {
    if (!showSubmitPanel || !profile.packages || standalone) return;
    let live = true;
    measureArticle(content)
      .then((m) => {
        if (!live) return;
        setMeasure(m);
        setTier((t) => t ?? smallestTierFor(profile.packages ?? [], m.pages, m.hasMedia) ?? profile.packages?.find((o) => !o.unavailable)?.tier ?? null);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
    // measured once per opening of the panel, on the draft as it is then
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showSubmitPanel, profile.packages, standalone]);
  const needsTier = !!profile.packages && !tier;

  // Load existing draft if editing — block editor render until loaded
  useEffect(() => {
    if (!editId || initialLoadRef.current) return;
    initialLoadRef.current = true;
    loadDraft(editId).then((draft) => {
      if (draft) {
        setTitle(draft.title);
        setContent(draft.content);
        setContentType(draft.contentType);
        setSelectedTags(draft.tags);
        if (draft.seo) {
          setSeoTitle(draft.seo.title);
          setSeoDescription(draft.seo.description);
          setSeoKeywords(draft.seo.keywords.join(", "));
        }
        if (draft.license) setLicense(draft.license);
        if (draft.destination) setDestination(draft.destination);
        if (draft.status === "changes_requested") setThroughInstitution(draft.throughInstitution);
        if (draft.departmentId) setAcademicDept(draft.departmentId);
        setFormat(draft.format);
        setTemplate(draft.template);
        setTemplateView(draft.templateView);
        setLanguage(draft.language || "en");
        // A new draft holds a placeholder category until the author chooses one on submit; an article
        // sent back for changes keeps the category it was submitted under.
        if (draft.format === "standalone" && draft.status === "changes_requested") setCategoryId(draft.categoryId);
        setDraftStatus(draft.status);
        if (draft.revisionNotes && draft.revisionNotes.length > 0) {
          setRevisionNotes(draft.revisionNotes);
        }
      }
      setDraftLoading(false);
    });
  }, [editId]);

  // Create draft on first content change
  const ensureDraft = useCallback(async () => {
    if (articleId) return articleId;
    const result = await createDraft(format === "standalone" ? { format, template } : undefined);
    if ("error" in result) return null;
    setArticleId(result.id);
    // Put the draft in the address so a refresh reopens it instead of a blank page. The load-draft effect
    // must not run for it: the editor already holds this content.
    initialLoadRef.current = true;
    window.history.replaceState(null, "", `?draft=${result.id}`);
    return result.id;
  }, [articleId, format, template]);

  // Auto-save. A save that fails (the server refused it, or the request itself failed) shows "Save failed", keeps the
  // changes and tries again a few times; leaving the page with unsaved changes asks first.
  const ensureDraftRef = useRef(ensureDraft);
  useEffect(() => {
    ensureDraftRef.current = ensureDraft;
  }, [ensureDraft]);
  const saveRetriesRef = useRef(0);

  const flushAutoSave = useCallback(async function flush(): Promise<void> {
    saveTimerRef.current = null;
    const pending = pendingSaveRef.current;
    if (!Object.keys(pending).length) return;
    pendingSaveRef.current = {};
    setSaveStatus("saving");
    let ok = false;
    try {
      const id = await ensureDraftRef.current();
      if (id) ok = !(await saveDraft({ articleId: id, ...pending }))?.error;
    } catch {
      ok = false;
    }
    if (ok) {
      saveRetriesRef.current = 0;
      setSaveStatus("saved");
      return;
    }
    pendingSaveRef.current = { ...pending, ...pendingSaveRef.current };
    setSaveStatus("error");
    if (!saveTimerRef.current && saveRetriesRef.current < 5) {
      saveRetriesRef.current++;
      saveTimerRef.current = setTimeout(() => void flush(), 10_000 * saveRetriesRef.current);
    }
  }, []);

  const scheduleAutoSave = useCallback(
    (field: "title" | "content", value: string) => {
      // Changes made together (an import sets both the title and the text) are saved together.
      pendingSaveRef.current[field] = value;
      saveRetriesRef.current = 0;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => void flushAutoSave(), 2000);
    },
    [flushAutoSave],
  );

  useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (!Object.keys(pendingSaveRef.current).length) return;
      event.preventDefault();
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  function handleTitleChange(value: string) {
    setTitle(value);
    scheduleAutoSave("title", value);
  }

  function handleContentUpdate(json: string) {
    setContent(json);
    scheduleAutoSave("content", json);
  }

  // Put an imported document into the editor. The editor's own update handler then autosaves it, and Ctrl+Z undoes it.
  function handleImportApply({ html, title: documentTitle, mode }: ImportApply) {
    const editor = editorRef.current;
    if (!editor) return;
    if (mode === "replace") editor.commands.setContent(html, { emitUpdate: true });
    else editor.chain().focus("end").insertContent(html).run();
    if (documentTitle && !title.trim()) handleTitleChange(documentTitle);
    setShowImport(false);
    setImportFile(null);
  }

  // Tag management
  function addTag(name: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (selectedTags.length >= MAX_TAGS) return;
    if (selectedTags.some((t) => t.toLowerCase() === trimmed.toLowerCase())) return;
    setSelectedTags((prev) => [...prev, trimmed]);
    setTagInput("");
  }

  function removeTag(name: string) {
    setSelectedTags((prev) => prev.filter((t) => t !== name));
  }

  const filteredSuggestions = tagInput.trim()
    ? availableTags
        .filter(
          (t) =>
            t.toLowerCase().includes(tagInput.toLowerCase()) &&
            !selectedTags.some((s) => s.toLowerCase() === t.toLowerCase()),
        )
        .slice(0, 6)
    : [];

  // AI grammar & clarity check — suggestions only, nothing is changed in the article.
  async function handleCheckWriting() {
    setShowWritingCheck(true);
    setChecking(true);
    setCheckError(null);
    setCheckResult(null);
    setReplaceState({});
    try {
      const res = await checkArticleWriting(content);
      if ("error" in res) setCheckError(res.error);
      else setCheckResult(res.result);
    } catch {
      setCheckError("Writing check failed. Please try again.");
    } finally {
      setChecking(false);
    }
  }

  // AI title options + excerpt. Nothing is applied until the author clicks a title or "Use this".
  async function handleSuggestTitleExcerpt() {
    setSuggesting(true);
    setSuggestError(null);
    try {
      const res = await suggestArticleTitleAndExcerpt(content, title);
      if ("error" in res) {
        setSuggestError(res.error);
      } else {
        setTitleOptions(res.result.titles);
        setExcerptSuggestion(res.result.excerpt);
      }
    } catch {
      setSuggestError("Suggestions failed. Please try again.");
    } finally {
      setSuggesting(false);
    }
  }

  // Layout hints: pull quotes, section headings, structure notes and page breaks. Nothing is applied until Insert.
  async function handleLayoutHints() {
    setShowLayout(true);
    setLayoutRunning(true);
    setLayoutError(null);
    setLayout(null);
    setLayoutApplied({});
    try {
      const res = await getLayoutHints(content, title);
      if ("error" in res) setLayoutError(res.error);
      else setLayout(res);
    } catch {
      setLayoutError("Layout hints failed. Please try again.");
    } finally {
      setLayoutRunning(false);
    }
  }

  function applyLayout(key: string, insert: (editor: Editor) => boolean, alreadyThere?: (editor: Editor) => boolean) {
    const editor = editorRef.current;
    const outcome = !editor ? "missing" : alreadyThere?.(editor) ? "exists" : insert(editor) ? "done" : "missing";
    setLayoutApplied((prev) => ({ ...prev, [key]: outcome }));
  }

  // Pre-submit checklist: rule checks + AI content review. Advisory; the Submit button still decides.
  async function handleRunChecklist() {
    setChecklistRunning(true);
    setChecklistError(null);
    try {
      const res = await runPreSubmitChecklist({
        articleId,
        title,
        content,
        excerpt,
        tagCount: selectedTags.length,
        rightsAttested,
        ...(standalone ? { categoryId } : {}),
        ...(tier ? { tier } : {}),
      });
      if ("error" in res) setChecklistError(res.error);
      else setChecklist(res.items);
    } catch {
      setChecklistError("The check failed. Please try again.");
    } finally {
      setChecklistRunning(false);
    }
  }

  // AI search title, description and keywords. Nothing is applied until the author clicks "Use these".
  async function handleSuggestSeo() {
    setSeoSuggesting(true);
    setSeoError(null);
    try {
      const res = await suggestArticleSeo(content, title, excerpt);
      if ("error" in res) setSeoError(res.error);
      else setSeoSuggestion(res.result);
    } catch {
      setSeoError("Suggestions failed. Please try again.");
    } finally {
      setSeoSuggesting(false);
    }
  }

  function useSeoSuggestion() {
    if (!seoSuggestion) return;
    setSeoTitle(seoSuggestion.title);
    setSeoDescription(seoSuggestion.description);
    setSeoKeywords(seoSuggestion.keywords.join(", "));
  }

  // AI tag + content-type ideas. Nothing is applied until the author clicks Add / Use.
  async function handleSuggestTags() {
    setTagSuggesting(true);
    setTagSuggestError(null);
    try {
      const res = await suggestArticleTags(content, title);
      if ("error" in res) setTagSuggestError(res.error);
      else setTagSuggestion(res.result);
    } catch {
      setTagSuggestError("Suggestions failed. Please try again.");
    } finally {
      setTagSuggesting(false);
    }
  }

  function addAllSuggestedTags() {
    if (!tagSuggestion) return;
    setSelectedTags((prev) => {
      const next = [...prev];
      for (const { name } of tagSuggestion.tags) {
        if (next.length >= MAX_TAGS) break;
        if (!next.some((t) => t.toLowerCase() === name.toLowerCase())) next.push(name);
      }
      return next;
    });
  }

  // Apply one suggestion to the article. The editor's own update handler then autosaves it.
  function handleReplace(index: number, original: string, suggestion: string) {
    const editor = editorRef.current;
    const done = editor ? replaceTextInEditor(editor, original, suggestion) : false;
    setReplaceState((prev) => ({ ...prev, [index]: done ? "replaced" : "missing" }));
  }

  // Clicking Submit first saves the draft, then opens the legal and compliance popup. The article is only
  // really submitted from that popup, once the terms are accepted.
  async function openLegalReview() {
    setLegalOpening(true);
    try {
      const id = await ensureDraft();
      if (!id) {
        alert("Couldn't save your draft. Please try again.");
        return;
      }
      // The check reviews the saved copy, so save the latest title and text first.
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      const saved = await saveDraft({ articleId: id, title, content });
      if (saved?.error) {
        alert(saved.error);
        return;
      }
      pendingSaveRef.current = {};
      setSaveStatus("saved");
      setShowLegal(true);
    } finally {
      setLegalOpening(false);
    }
  }

  // Submit for review (called from the legal popup with the author's acceptance)
  function handleSubmit(legal: { termsAccepted: true; termsVersion: string }) {
    if (!articleId) return;
    startSubmit(async () => {
      const result = await submitForReview({
        articleId,
        contentType,
        tagNames: selectedTags,
        license,
        rightsAttested,
        destination,
        ...(standalone ? { categoryId, language } : {}),
        summary: excerpt,
        seo: {
          title: seoTitle,
          description: seoDescription,
          keywords: seoKeywords.split(",").map((k) => k.trim()).filter(Boolean),
        },
        legal,
        ...(profile.packages && tier ? { tier } : {}),
        academic: throughInstitution ? { departmentId: academicDept || profile.academic?.departmentId || null } : null,
      });
      if (result?.error) {
        alert(result.error);
      }
    });
  }

  // Standalone: picking a template creates the draft with the template's blocks, then opens the editor on it.
  async function startFromTemplate(id: string) {
    setStartingTemplate(id);
    setTemplateError(null);
    try {
      const result = await createDraft({ format: "standalone", template: id });
      if ("error" in result) {
        setTemplateError(result.error);
        return;
      }
      initialLoadRef.current = true;
      setTemplate(result.template);
      setTemplateView(result.templateView);
      setContent(result.content);
      setContentType(result.contentType);
      setArticleId(result.id);
      window.history.replaceState(null, "", `?draft=${result.id}`);
    } catch {
      setTemplateError("Couldn't start your article. Please try again.");
    } finally {
      setStartingTemplate(null);
    }
  }

  const saveLabel: Record<SaveStatus, string> = {
    idle: "",
    saving: "Saving...",
    saved: "Draft saved",
    error: "Save failed",
  };

  // Word count from content JSON
  let wordCount = 0;
  try {
    if (content) {
      const text = extractTextFromJson(JSON.parse(content));
      wordCount = text.trim().split(/\s+/).filter(Boolean).length;
    }
  } catch {
    // ignore parse errors
  }
  // ~200 words/min. Show "< 1 min" below a minute so the estimate visibly
  // reacts to short content instead of sitting on a flat "1 min read".
  const readingLabel =
    wordCount === 0
      ? "0 min read"
      : wordCount < 200
        ? "< 1 min read"
        : `${Math.round(wordCount / 200)} min read`;

  return (
    <>
      <ViewHeader
        title={standalone ? "Write Standalone Article" : "Write Article"}
        subtitle={
          standalone
            ? "An article on its own page: same checks and editorial review, never placed in the magazine."
            : "Focus on your writing. Your draft saves automatically."
        }
        actions={
          // standalone: nothing to preview or submit until a template is chosen
          standalone && !editId && !articleId ? undefined : (
          // flex-1 keeps the buttons beside the title; if they don't fit they wrap among themselves, right-aligned
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-3 max-[640px]:justify-start">
            {saveStatus !== "idle" && (
              <span
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-semibold",
                  saveStatus === "saving" && "bg-warning/10 text-warning",
                  saveStatus === "saved" && "bg-success/10 text-success",
                  saveStatus === "error" && "bg-danger/10 text-danger",
                )}
              >
                {saveLabel[saveStatus]}
              </span>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowPreview(true)}
              disabled={!title.trim() && wordCount === 0}
            >
              Preview
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleCheckWriting}
              disabled={checking || wordCount === 0}
            >
              {checking ? "Checking..." : "Check Writing"}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleLayoutHints}
              disabled={layoutRunning || wordCount === 0}
            >
              {layoutRunning ? "Reviewing..." : "Layout Hints"}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => router.push("/author-dashboard")}
            >
              Back to Dashboard
            </Button>
            <Button size="sm" onClick={() => setShowSubmitPanel(true)}>
              {draftStatus === "changes_requested" ? "Resubmit for Review" : "Submit for Review"}
            </Button>
          </div>
          )
        }
      />

      {/* Revision feedback banner */}
      {draftStatus === "changes_requested" && revisionNotes.length > 0 && (
        <div className="mb-4 rounded-lg border border-warning/40 bg-warning/5 p-4">
          <div className="mb-2 flex items-center gap-2">
            <svg className="size-4 text-warning" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
            <span className="text-sm font-bold text-warning">Revision Requested by Editor</span>
          </div>
          {revisionNotes.map((note, i) => (
            <div key={i} className="mt-2 rounded border border-line bg-bg-primary p-3 text-[13px] text-text-main">
              {note}
            </div>
          ))}
          <p className="mt-2 text-[11px] text-text-muted">
            Make the requested changes above, then click &quot;Resubmit for Review&quot; when ready.
          </p>
        </div>
      )}

      {/* Standalone: choose a template before the editor opens (an existing draft goes straight to the editor) */}
      {standalone && !editId && !articleId ? (
        <TemplatePicker starting={startingTemplate} error={templateError} onPick={startFromTemplate} />
      ) : (
      <>
      {/* Title input */}
      <input
        type="text"
        value={title}
        onChange={(e) => handleTitleChange(e.target.value)}
        placeholder="Article title..."
        className="mb-4 w-full border-none bg-transparent font-heading text-3xl font-bold text-text-main outline-none placeholder:text-text-muted/40"
      />

      {/* Import strip: always shown so the editor never jumps; dropping a file anywhere on the page works too */}
      {!draftLoading && (
        <button
          type="button"
          onClick={() => openImport()}
          className="mb-3 flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-line px-4 py-2 text-[12px] text-text-muted transition-colors hover:border-primary/60 hover:bg-surface-hover hover:text-text-main"
        >
          <svg className="size-4 text-primary" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
            <polyline points="17 8 12 3 7 8" />
            <line x1="12" y1="3" x2="12" y2="15" />
          </svg>
          Already written it elsewhere? <span className="font-semibold text-primary">Import a document</span> or drop a file anywhere on this page.
        </button>
      )}

      {/* Editor — deferred until draft loads so Tiptap gets the saved content */}
      {draftLoading ? (
        <div className="flex min-h-[60vh] items-center justify-center rounded-xl border border-line bg-bg-secondary text-sm text-text-muted">
          Loading draft...
        </div>
      ) : (
        <RichEditor
          allowRichMedia={profile.canEmbedMedia}
          key={articleId || "new"}
          content={content || undefined}
          onUpdate={handleContentUpdate}
          onEditorReady={handleEditorReady}
          onSuggestMediaText={handleSuggestMediaText}
          onRewriteText={handleRewriteText}
          placeholder="Start writing your article... Use the toolbar above for formatting."
        />
      )}

      {/* Stats bar */}
      <div className="mt-3 flex items-center gap-6 text-xs text-text-muted">
        <span>{wordCount} words</span>
        <span>{readingLabel}</span>
      </div>

      </>
      )}

      {showImport && (
        <ImportDocumentModal
          key={importFile ? `${importFile.name}-${importFile.size}-${importFile.lastModified}` : "choose"}
          initialFile={importFile}
          hasContent={wordCount > 0}
          titleEmpty={!title.trim()}
          onApply={handleImportApply}
          onClose={() => {
            setShowImport(false);
            setImportFile(null);
          }}
        />
      )}

      {draggingFile && (
        <div className="pointer-events-none fixed inset-3 z-[70] flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-primary/10 backdrop-blur-[1px]">
          <p className="rounded-lg bg-bg-secondary px-5 py-3 text-sm font-semibold text-text-main shadow-card">Drop your document to import it</p>
        </div>
      )}

      {/* Preview modal: a standalone article previews as its own page, a magazine article as its magazine page */}
      {showPreview && standalone && (
        <StandalonePreviewModal
          title={title}
          content={content}
          excerpt={excerpt}
          author={profile.name}
          authorVerified={profile.verified}
          category={categories.find((c) => c.id === categoryId)?.name ?? "Choose a category"}
          templateView={templateView}
          language={language}
          wordCount={wordCount}
          onClose={() => setShowPreview(false)}
        />
      )}
      {showPreview && !standalone && (
        <ArticlePreviewModal
          title={title}
          content={content}
          author={profile.name}
          category={contentType}
          articleId={articleId ?? undefined}
          onClose={() => setShowPreview(false)}
        />
      )}

      {/* Layout hints panel (overlay) */}
      {showLayout && (
        <>
          <div className="fixed inset-0 z-40 bg-black/40" onClick={() => setShowLayout(false)} />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Layout hints"
            className="fixed inset-y-0 right-0 z-50 flex w-[min(460px,92vw)] flex-col overflow-y-auto border-l border-line bg-bg-secondary p-6 shadow-card"
          >
            <div className="mb-1 flex items-center justify-between">
              <h3 className="font-heading text-lg font-bold text-text-main">Layout hints</h3>
              <button
                type="button"
                onClick={() => setShowLayout(false)}
                className="cursor-pointer text-xl leading-none text-text-muted hover:text-text-main"
                aria-label="Close layout hints"
              >
                &times;
              </button>
            </div>
            <p className="mb-5 text-[11px] text-text-muted">
              Pull quotes, section headings and page breaks for your article. Nothing is added until you click Insert.
            </p>

            {layoutRunning && (
              <div className="rounded-lg border border-line bg-bg-primary p-4 text-sm text-text-muted">Reviewing your layout...</div>
            )}
            {layoutError && !layoutRunning && (
              <div className="rounded-lg border border-danger/40 bg-danger/5 p-4 text-sm text-danger">{layoutError}</div>
            )}

            {layout && !layoutRunning && (
              <div className="flex flex-col gap-5">
                {/* Page layout */}
                <section>
                  <h4 className="mb-1.5 text-xs font-bold text-text-main">Magazine pages</h4>
                  <div className="rounded-lg border border-line bg-bg-primary p-3">
                    <p
                      className={cn(
                        "text-[12.5px] font-semibold",
                        layout.pages.length > layout.maxPages ? "text-danger" : "text-text-main",
                      )}
                    >
                      Runs {layout.pages.length} page{layout.pages.length === 1 ? "" : "s"}. Your plan allows up to {layout.maxPages}.
                    </p>
                    {layout.pages.length > layout.maxPages && (
                      <p className="mt-1 text-[11px] text-danger">
                        It&apos;s too long to submit on your plan. Shorten it, or upgrade your plan.
                      </p>
                    )}
                    <ul className="mt-2 flex flex-col gap-1.5">
                      {layout.pages.map((p) => (
                        <li key={p.number} className="text-[11.5px] text-text-muted">
                          <span className="font-semibold text-text-main">Page {p.number}</span> &middot; {p.words} words &middot;{" "}
                          {p.fillPercent}% full
                          {p.number > layout.maxPages && <span className="font-semibold text-danger"> &middot; over your limit</span>}
                          <br />
                          <span className="italic">ends &ldquo;&hellip;{p.endsWith}&rdquo;</span>
                        </li>
                      ))}
                    </ul>
                    {layout.pages.length > 1 && layout.pages[layout.pages.length - 1].fillPercent < 20 && (
                      <p className="mt-2 text-[11px] text-warning">
                        The last page is only {layout.pages[layout.pages.length - 1].fillPercent}% full. Trimming a few lines would
                        save a page.
                      </p>
                    )}
                  </div>
                </section>

                {/* Pull quotes */}
                <section>
                  <h4 className="mb-1.5 text-xs font-bold text-text-main">Pull quotes</h4>
                  {layout.hints.pullQuotes.length === 0 ? (
                    <p className="rounded-lg border border-line bg-bg-primary p-3 text-[12px] text-text-muted">
                      Nothing stood out as a good pull quote yet.
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-2.5">
                      {layout.hints.pullQuotes.map((quote, i) => (
                        <li key={quote} className="rounded-lg border border-line bg-bg-primary p-3">
                          <p className="border-l-2 border-primary pl-2.5 text-[12.5px] text-text-main italic">&ldquo;{quote}&rdquo;</p>
                          <div className="mt-2 flex items-center gap-4">
                            {layoutApplied[`q${i}`] === "done" || layoutApplied[`q${i}`] === "exists" ? (
                              <span className="text-[11px] font-semibold text-success">
                                {layoutApplied[`q${i}`] === "exists" ? "Already in your article" : "Inserted"} &#10003;
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  applyLayout(`q${i}`, (ed) => insertPullQuote(ed, quote), (ed) => isPulledQuote(ed, quote))
                                }
                                className="cursor-pointer text-[11px] font-semibold text-primary hover:underline"
                              >
                                Insert as quote
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => navigator.clipboard?.writeText(quote)}
                              className="cursor-pointer text-[11px] font-semibold text-primary hover:underline"
                            >
                              Copy
                            </button>
                          </div>
                          {layoutApplied[`q${i}`] === "missing" && (
                            <p className="mt-1.5 text-[11px] text-warning">
                              Couldn&apos;t insert this &mdash; the paragraph it came from may have been edited.
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* Headings */}
                <section>
                  <h4 className="mb-1.5 text-xs font-bold text-text-main">Section headings</h4>
                  {layout.hints.headings.length === 0 ? (
                    <p className="rounded-lg border border-line bg-bg-primary p-3 text-[12px] text-text-muted">
                      No headings needed. The article reads as one piece, or it&apos;s short.
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-2.5">
                      {layout.hints.headings.map((h, i) => (
                        <li key={h.before} className="rounded-lg border border-line bg-bg-primary p-3">
                          <p className="text-[13px] font-bold text-text-main">{h.heading}</p>
                          <p className="mt-0.5 text-[11px] text-text-muted">
                            above &ldquo;{h.before}&hellip;&rdquo;
                          </p>
                          <div className="mt-2">
                            {layoutApplied[`h${i}`] === "done" ? (
                              <span className="text-[11px] font-semibold text-success">Inserted &#10003;</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => applyLayout(`h${i}`, (ed) => insertHeading(ed, h.before, h.heading))}
                                className="cursor-pointer text-[11px] font-semibold text-primary hover:underline"
                              >
                                Insert heading
                              </button>
                            )}
                          </div>
                          {layoutApplied[`h${i}`] === "missing" && (
                            <p className="mt-1.5 text-[11px] text-warning">
                              Couldn&apos;t find that paragraph &mdash; it may have been edited.
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* Structure notes */}
                {layout.hints.notes.length > 0 && (
                  <section>
                    <h4 className="mb-1.5 text-xs font-bold text-text-main">Structure notes</h4>
                    <ul className="flex flex-col gap-2">
                      {layout.hints.notes.map((note) => (
                        <li key={note} className="rounded-lg border border-line bg-bg-primary p-3 text-[12px] text-text-main">
                          {note}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>
            )}

            <div className="mt-auto flex gap-3 pt-6">
              <Button variant="secondary" className="flex-1" onClick={() => setShowLayout(false)}>
                Close
              </Button>
              <Button className="flex-1" onClick={handleLayoutHints} disabled={layoutRunning}>
                Check again
              </Button>
            </div>
          </div>
        </>
      )}

      {/* AI writing check panel (overlay) */}
      {showWritingCheck && (
        <>
          <div className="fixed inset-0 z-40 bg-black/40" onClick={() => setShowWritingCheck(false)} />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Writing check"
            className="fixed inset-y-0 right-0 z-50 flex w-[min(460px,92vw)] flex-col overflow-y-auto border-l border-line bg-bg-secondary p-6 shadow-card"
          >
            <div className="mb-1 flex items-center justify-between">
              <h3 className="font-heading text-lg font-bold text-text-main">Writing check</h3>
              <button
                type="button"
                onClick={() => setShowWritingCheck(false)}
                className="cursor-pointer text-xl leading-none text-text-muted hover:text-text-main"
                aria-label="Close writing check"
              >
                &times;
              </button>
            </div>
            <p className="mb-5 text-[11px] text-text-muted">
              AI suggestions for grammar, spelling, punctuation and clarity. Nothing is changed in your article &mdash; you
              decide what to edit.
            </p>

            {checking && (
              <div className="rounded-lg border border-line bg-bg-primary p-4 text-sm text-text-muted">
                Reading your article...
              </div>
            )}

            {checkError && !checking && (
              <div className="rounded-lg border border-danger/40 bg-danger/5 p-4 text-sm text-danger">{checkError}</div>
            )}

            {checkResult && !checking && (
              <>
                {checkResult.summary && (
                  <div className="mb-4 rounded-lg border border-line bg-bg-primary p-4 text-[13px] text-text-main">
                    {checkResult.summary}
                  </div>
                )}
                {checkResult.truncated && (
                  <p className="mb-3 text-[11px] text-warning">
                    Your article is very long, so only the first part was checked.
                  </p>
                )}
                {checkResult.issues.length === 0 ? (
                  <div className="rounded-lg border border-success/40 bg-success/5 p-4 text-sm text-success">
                    No problems found.
                  </div>
                ) : (
                  <>
                    <p className="mb-2 text-xs font-semibold text-text-muted">
                      {checkResult.issues.length} suggestion{checkResult.issues.length === 1 ? "" : "s"}
                    </p>
                    <ul className="flex flex-col gap-3">
                      {checkResult.issues.map((issue, i) => (
                        <li key={i} className="rounded-lg border border-line bg-bg-primary p-3">
                          <span className="mb-2 inline-block rounded-full bg-primary-glow px-2 py-0.5 text-[10px] font-bold tracking-wide text-primary uppercase">
                            {issue.type}
                          </span>
                          <p className="text-[12.5px] text-text-muted line-through">{issue.original}</p>
                          <p className="mt-1 text-[12.5px] font-semibold text-text-main">{issue.suggestion}</p>
                          <p className="mt-1.5 text-[11px] text-text-muted">{issue.reason}</p>
                          <div className="mt-2 flex items-center gap-4">
                            {replaceState[i] === "replaced" ? (
                              <span className="text-[11px] font-semibold text-success">Replaced &#10003;</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleReplace(i, issue.original, issue.suggestion)}
                                className="cursor-pointer text-[11px] font-semibold text-primary hover:underline"
                              >
                                Replace
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => navigator.clipboard?.writeText(issue.suggestion)}
                              className="cursor-pointer text-[11px] font-semibold text-primary hover:underline"
                            >
                              Copy suggestion
                            </button>
                          </div>
                          {replaceState[i] === "missing" && (
                            <p className="mt-1.5 text-[11px] text-warning">
                              Couldn&apos;t find this text &mdash; it may have been edited already.
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            )}

            <div className="mt-auto flex gap-3 pt-6">
              <Button variant="secondary" className="flex-1" onClick={() => setShowWritingCheck(false)}>
                Close
              </Button>
              <Button className="flex-1" onClick={handleCheckWriting} disabled={checking}>
                Check again
              </Button>
            </div>
          </div>
        </>
      )}

      {/* Legal and compliance popup: opens from the Submit button; the article is only submitted from here */}
      {showLegal && articleId && (
        <LegalReviewModal
          articleId={articleId}
          destination={destination}
          submitting={isSubmitting}
          onCancel={() => setShowLegal(false)}
          onConfirm={handleSubmit}
        />
      )}

      {/* Submit panel (overlay) */}
      {showSubmitPanel && (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/40"
            onClick={() => setShowSubmitPanel(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={draftStatus === "changes_requested" ? "Resubmit for Editorial Review" : "Submit for Editorial Review"}
            className="fixed inset-y-0 right-0 z-50 flex w-[min(420px,90vw)] flex-col overflow-y-auto border-l border-line bg-bg-secondary p-6 shadow-card"
          >
            <h3 className="mb-6 font-heading text-lg font-bold text-text-main">
              {draftStatus === "changes_requested" ? "Resubmit for Editorial Review" : "Submit for Editorial Review"}
            </h3>

            {/* Title & excerpt */}
            <div className="mb-5">
              <div className="mb-1.5 flex items-center justify-between">
                <label className={formLabel}>Excerpt</label>
                <button
                  type="button"
                  onClick={handleSuggestTitleExcerpt}
                  disabled={suggesting || wordCount === 0}
                  className="cursor-pointer text-[11px] font-semibold text-primary hover:underline disabled:cursor-default disabled:opacity-50 disabled:no-underline"
                >
                  {suggesting ? "Thinking..." : "Suggest title & excerpt with AI"}
                </button>
              </div>
              <textarea
                className={cn(formControl, "min-h-[72px] resize-y")}
                value={excerpt}
                maxLength={MAX_EXCERPT}
                onChange={(e) => setExcerpt(e.target.value)}
                placeholder="A one or two sentence teaser shown on article cards. Leave blank to use the start of your article."
              />
              <p className="mt-1 text-right text-[11px] text-text-muted">
                {excerpt.length}/{MAX_EXCERPT}
              </p>

              {suggestError && !suggesting && <p className="mt-1 text-[12px] text-danger">{suggestError}</p>}

              {excerptSuggestion && (
                <div className="mt-2 rounded-lg border border-line bg-bg-primary p-3">
                  <p className="text-[10px] font-bold tracking-wide text-primary uppercase">AI excerpt suggestion</p>
                  <p className="mt-1 text-[12.5px] text-text-main">{excerptSuggestion}</p>
                  <button
                    type="button"
                    onClick={() => setExcerpt(excerptSuggestion)}
                    className="mt-2 cursor-pointer text-[11px] font-semibold text-primary hover:underline"
                  >
                    Use this
                  </button>
                </div>
              )}

              {titleOptions.length > 0 && (
                <div className="mt-2 rounded-lg border border-line bg-bg-primary p-3">
                  <p className="text-[10px] font-bold tracking-wide text-primary uppercase">AI title options</p>
                  <ul className="mt-1.5 flex flex-col gap-1.5">
                    {titleOptions.map((option) => (
                      <li key={option}>
                        <button
                          type="button"
                          onClick={() => handleTitleChange(option)}
                          className={cn(
                            "w-full cursor-pointer rounded-md border px-2.5 py-1.5 text-left text-[12.5px] text-text-main hover:bg-surface-hover",
                            option === title ? "border-primary bg-primary-glow" : "border-line",
                          )}
                        >
                          {option}
                          {option === title && <span className="ml-2 text-[11px] font-semibold text-primary">Current title</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1.5 text-[11px] text-text-muted">Click a title to use it. You can still edit it above the editor.</p>
                </div>
              )}
            </div>

            {/* Search metadata (SEO) */}
            <div className="mb-5">
              <div className="mb-1.5 flex items-center justify-between">
                <label className={formLabel}>Search &amp; sharing (optional)</label>
                <button
                  type="button"
                  onClick={handleSuggestSeo}
                  disabled={seoSuggesting || wordCount === 0}
                  className="cursor-pointer text-[11px] font-semibold text-primary hover:underline disabled:cursor-default disabled:opacity-50 disabled:no-underline"
                >
                  {seoSuggesting ? "Thinking..." : "Suggest with AI"}
                </button>
              </div>
              <input
                type="text"
                className={formControl}
                value={seoTitle}
                maxLength={SEO_TITLE_MAX}
                onChange={(e) => setSeoTitle(e.target.value)}
                placeholder="Search title (defaults to your article title)"
              />
              <p className="mt-1 mb-2 text-right text-[11px] text-text-muted">
                {seoTitle.length}/{SEO_TITLE_MAX}
              </p>
              <textarea
                className={cn(formControl, "min-h-[64px] resize-y")}
                value={seoDescription}
                maxLength={SEO_DESCRIPTION_MAX}
                onChange={(e) => setSeoDescription(e.target.value)}
                placeholder="Description shown in search results and link previews"
              />
              <p className="mt-1 mb-2 text-right text-[11px] text-text-muted">
                {seoDescription.length}/{SEO_DESCRIPTION_MAX}
              </p>
              <input
                type="text"
                className={formControl}
                value={seoKeywords}
                onChange={(e) => setSeoKeywords(e.target.value)}
                placeholder="Keywords, separated by commas"
              />

              {seoError && !seoSuggesting && <p className="mt-1.5 text-[12px] text-danger">{seoError}</p>}

              {seoSuggestion && (
                <div className="mt-2 rounded-lg border border-line bg-bg-primary p-3">
                  <p className="text-[10px] font-bold tracking-wide text-primary uppercase">AI suggestion</p>
                  <p className="mt-1.5 text-[12.5px] font-semibold text-text-main">{seoSuggestion.title}</p>
                  <p className="mt-1 text-[12px] text-text-main">{seoSuggestion.description}</p>
                  <p className="mt-1 text-[11px] text-text-muted">{seoSuggestion.keywords.join(", ")}</p>
                  <button
                    type="button"
                    onClick={useSeoSuggestion}
                    className="mt-2 cursor-pointer text-[11px] font-semibold text-primary hover:underline"
                  >
                    Use these
                  </button>
                </div>
              )}
              <p className="mt-1.5 text-[11px] text-text-muted">
                Used for the page title and description when your article is shared or listed. Leave blank to use your title and excerpt.
              </p>
            </div>

            {/* Standalone: the author files the article under a category and states its language */}
            {standalone && (
              <>
                <div className="mb-5">
                  <label htmlFor="standalone-category" className={formLabel}>
                    Category <span className="text-danger">*</span>
                  </label>
                  <select
                    id="standalone-category"
                    className={formControl}
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                  >
                    <option value="">Choose a category…</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1.5 text-[11px] text-text-muted">Readers find your article under this category.</p>
                </div>
                <div className="mb-5">
                  <label htmlFor="standalone-language" className={formLabel}>
                    Language
                  </label>
                  <select
                    id="standalone-language"
                    className={formControl}
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                  >
                    {ARTICLE_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {/* Content type */}
            <div className="mb-5">
              <label className={formLabel}>Content Type</label>
              <select
                className={formControl}
                value={contentType}
                onChange={(e) => setContentType(e.target.value)}
              >
                {CONTENT_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Tags */}
            <div className="mb-5">
              <div className="mb-1.5 flex items-center justify-between">
                <label className={formLabel}>
                  Tags ({selectedTags.length}/{MAX_TAGS})
                </label>
                <button
                  type="button"
                  onClick={handleSuggestTags}
                  disabled={tagSuggesting || wordCount === 0}
                  className="cursor-pointer text-[11px] font-semibold text-primary hover:underline disabled:cursor-default disabled:opacity-50 disabled:no-underline"
                >
                  {tagSuggesting ? "Thinking..." : "Suggest tags with AI"}
                </button>
              </div>
              <div className="mb-2 flex flex-wrap gap-2">
                {selectedTags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1.5 rounded-full bg-primary-glow px-3 py-1 text-xs font-semibold text-primary"
                  >
                    {tag}
                    <button
                      type="button"
                      onClick={() => removeTag(tag)}
                      className="cursor-pointer text-primary/60 hover:text-primary"
                    >
                      &times;
                    </button>
                  </span>
                ))}
              </div>
              {selectedTags.length < MAX_TAGS && (
                <div className="relative">
                  <input
                    type="text"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addTag(tagInput);
                      }
                    }}
                    placeholder="Type a tag and press Enter..."
                    className={formControl}
                  />
                  {filteredSuggestions.length > 0 && (
                    <div className="absolute top-full right-0 left-0 z-10 mt-1 overflow-hidden rounded-lg border border-line bg-bg-primary shadow-card">
                      {filteredSuggestions.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => addTag(tag)}
                          className="block w-full cursor-pointer px-3 py-2 text-left text-sm text-text-main hover:bg-surface-hover"
                        >
                          {tag}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <p className="mt-1.5 text-[11px] text-text-muted">
                {standalone
                  ? "Tags help readers and businesses find your article."
                  : "Tags help categorise your article. The system assigns the best-fit category automatically."}
              </p>

              {tagSuggestError && !tagSuggesting && <p className="mt-1.5 text-[12px] text-danger">{tagSuggestError}</p>}

              {tagSuggestion && (
                <div className="mt-2 rounded-lg border border-line bg-bg-primary p-3">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-bold tracking-wide text-primary uppercase">AI tag suggestions</p>
                    <button
                      type="button"
                      onClick={addAllSuggestedTags}
                      disabled={selectedTags.length >= MAX_TAGS}
                      className="cursor-pointer text-[11px] font-semibold text-primary hover:underline disabled:cursor-default disabled:opacity-50 disabled:no-underline"
                    >
                      Add all
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {tagSuggestion.tags.map(({ name, existing }) => {
                      const added = selectedTags.some((t) => t.toLowerCase() === name.toLowerCase());
                      return (
                        <button
                          key={name}
                          type="button"
                          onClick={() => addTag(name)}
                          disabled={added || selectedTags.length >= MAX_TAGS}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold",
                            added
                              ? "border-success/40 bg-success/10 text-success"
                              : "cursor-pointer border-line bg-bg-secondary text-text-main hover:bg-surface-hover disabled:cursor-default disabled:opacity-50",
                          )}
                        >
                          {added ? "✓" : "+"} {name}
                          {!existing && <span className="text-[10px] font-normal text-text-muted">new</span>}
                        </button>
                      );
                    })}
                  </div>
                  {tagSuggestion.contentType !== contentType && (
                    <p className="mt-2 text-[11px] text-text-muted">
                      Suggested content type: <strong className="text-text-main">{tagSuggestion.contentType}</strong>{" "}
                      <button
                        type="button"
                        onClick={() => setContentType(tagSuggestion.contentType)}
                        className="cursor-pointer font-semibold text-primary hover:underline"
                      >
                        Use this
                      </button>
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Licence */}
            <div className="mb-5">
              <label className={formLabel}>Content licence</label>
              <select className={formControl} value={license} onChange={(e) => setLicense(e.target.value)}>
                {LICENSE_OPTIONS.map((o) => (
                  <option key={o.code} value={o.code}>{o.label}</option>
                ))}
              </select>
              <p className="mt-1.5 text-[11px] text-text-muted">
                Shown publicly on your article and recorded in its content credential.
              </p>
            </div>

            {/* Pay per publication: the package for this article */}
            {profile.packages && (
              <div className="mb-5">
                <label className={formLabel}>Publishing package</label>
                <div className="flex flex-col gap-2">
                  {profile.packages.map((o) => {
                    const ent = tierEntitlements(o.tier);
                    const tooLong = !standalone && measure !== null && measure.pages > ent.maxPagesPerArticle;
                    const noMedia = measure?.hasMedia === true && !ent.videoEmbeds;
                    return (
                      <label
                        key={o.tier}
                        className={cn(
                          "flex items-start gap-2 rounded-lg border p-3",
                          o.unavailable ? "cursor-not-allowed opacity-60" : "cursor-pointer",
                          tier === o.tier ? "border-primary bg-primary-glow" : "border-line bg-bg-primary",
                        )}
                      >
                        <input
                          type="radio"
                          name="publishTier"
                          checked={tier === o.tier}
                          disabled={!!o.unavailable}
                          onChange={() => setTier(o.tier)}
                          className="mt-0.5 size-4 accent-primary"
                        />
                        <span className="flex-1 text-[12.5px] text-text-main">
                          <span className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="font-semibold">{TIER_LABEL[o.tier]}</span>
                            <span className="text-[12px] font-semibold text-primary">{feeLabel(o)}</span>
                          </span>
                          <span className="mt-0.5 block text-[11px] text-text-muted">
                            Magazine pages {ent.magazineRange.from}–{ent.magazineRange.to} · up to {ent.maxPagesPerArticle} pages per article
                            {ent.videoEmbeds ? " · video and audio" : ""}
                            {o.cap !== null ? ` · ${o.used} of ${o.cap} used this month` : ""}
                          </span>
                          {o.unavailable && <span className="mt-0.5 block text-[11px] text-danger">{o.unavailable}</span>}
                          {!o.unavailable && (tooLong || noMedia) && (
                            <span className="mt-0.5 block text-[11px] text-warning">
                              {tooLong ? `Your article runs to ${measure?.pages} pages.` : "Your article has video or audio, which this package doesn't include."}
                            </span>
                          )}
                        </span>
                      </label>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[11px] text-text-muted">
                  You pay only after MYHitch approves the article; paying publishes it. Nothing is charged if it isn&apos;t approved.
                </p>
              </div>
            )}

            {/* Destination */}
            <div className="mb-5">
              <label className={formLabel}>Where should this go once approved?</label>
              <div className="flex flex-col gap-2">
                <label
                  className={cn(
                    "flex cursor-pointer items-start gap-2 rounded-lg border p-3",
                    destination === "main_app" ? "border-primary bg-primary-glow" : "border-line bg-bg-primary",
                  )}
                >
                  <input
                    type="radio"
                    name="destination"
                    checked={destination === "main_app"}
                    onChange={() => setDestination("main_app")}
                    className="mt-0.5 size-4 accent-primary"
                  />
                  <span className="text-[12.5px] text-text-main">
                    MYHitch Main App
                    <span className="mt-0.5 block text-[11px] text-text-muted">
                      Publish normally once approved — for your own marketing and reach.
                    </span>
                  </span>
                </label>
                {profile.canSponsor && (
                  <label
                    className={cn(
                      "flex cursor-pointer items-start gap-2 rounded-lg border p-3",
                      destination === "exchange_hub" ? "border-primary bg-primary-glow" : "border-line bg-bg-primary",
                    )}
                  >
                    <input
                      type="radio"
                      name="destination"
                      checked={destination === "exchange_hub"}
                      onChange={() => setDestination("exchange_hub")}
                      className="mt-0.5 size-4 accent-primary"
                    />
                    <span className="text-[12.5px] text-text-main">
                      Exchange Hub
                      <span className="mt-0.5 block text-[11px] text-text-muted">
                        Hold for a sponsor before publishing — submit the opportunity from Exchange Hub after this is approved.
                      </span>
                    </span>
                  </label>
                )}
              </div>
              <p className="mt-1.5 text-[11px] text-text-muted">
                {profile.canSponsor
                  ? "Your editor sees this choice — you can still switch to the Exchange Hub later from an unpublished article."
                  : "Sponsored articles through the Exchange Hub aren't included in your plan."}
              </p>
            </div>

            {/* Lens Academic: publish through the author's institution */}
            {profile.academic && (
              <div className="mb-5">
                <label className={formLabel}>Lens Academic</label>
                {profile.academic.open ? (
                  <>
                    <label
                      className={cn(
                        "flex cursor-pointer items-start gap-2 rounded-lg border p-3",
                        throughInstitution ? "border-primary bg-primary-glow" : "border-line bg-bg-primary",
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={throughInstitution}
                        disabled={profile.academic.required}
                        onChange={(e) => setThroughInstitution(e.target.checked)}
                        className="mt-0.5 size-4 accent-primary"
                      />
                      <span className="text-[12.5px] text-text-main">
                        Publish through {profile.academic.institutionName}
                        <span className="mt-0.5 block text-[11px] text-text-muted">
                          {profile.academic.needsReview
                            ? "A department editor at your institution approves it first, then it goes through Lens's checks."
                            : "It carries your institution's name and goes to the Lens Academic feed."}
                          {profile.academic.required && " As a student, you publish through your university."}
                        </span>
                      </span>
                    </label>
                    {throughInstitution && profile.academic.departments.length > 0 && (
                      <select
                        aria-label="Department"
                        className={cn(formControl, "mt-2")}
                        value={academicDept || profile.academic.departmentId || ""}
                        onChange={(e) => setAcademicDept(e.target.value)}
                      >
                        <option value="">No department</option>
                        {profile.academic.departments.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </>
                ) : (
                  <p className="text-[11px] text-text-muted">
                    {profile.academic.required
                      ? `${profile.academic.institutionName} isn't accepting submissions on Lens Academic right now. Students publish through their university, so submitting has to wait until it reopens.`
                      : `${profile.academic.institutionName} isn't accepting submissions on Lens Academic right now, so this article is submitted as your own.`}
                  </p>
                )}
              </div>
            )}

            {/* Rights attestation */}
            <div className="mb-6 rounded-lg border border-warning/30 bg-warning/5 p-4">
              <label className="flex cursor-pointer items-start gap-2">
                <input
                  type="checkbox"
                  checked={rightsAttested}
                  onChange={(e) => setRightsAttested(e.target.checked)}
                  className="mt-0.5 size-4 accent-primary"
                />
                <span className="text-[12px] text-text-main">
                  I own — or am licensed for — all text and media in this article, and it doesn’t infringe anyone’s copyright.
                  <span className="mt-1 block text-[11px] text-text-muted">
                    Uploaded media must carry no third-party logos or watermarks. On publication a signed content credential is minted; false claims can lead to takedown.
                  </span>
                </span>
              </label>
            </div>

            {/* Pre-submit checklist */}
            <div className="mb-6 rounded-lg border border-line bg-bg-primary p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-text-main">Pre-submit check</span>
                <button
                  type="button"
                  onClick={handleRunChecklist}
                  disabled={checklistRunning}
                  className="cursor-pointer text-[11px] font-semibold text-primary hover:underline disabled:cursor-default disabled:opacity-60 disabled:no-underline"
                >
                  {checklistRunning ? "Checking..." : checklist ? "Run again" : "Run check"}
                </button>
              </div>
              {!checklist && !checklistError && !checklistRunning && (
                <p className="mt-1.5 text-[11px] text-text-muted">
                  Checks your article against the submission rules and your plan, and reviews the content before editors see it.
                </p>
              )}
              {checklistError && !checklistRunning && <p className="mt-2 text-[12px] text-danger">{checklistError}</p>}
              {checklist && !checklistRunning && (
                <>
                  <p className="mt-1.5 text-[11px] text-text-muted">
                    {checklist.filter((i) => i.status === "fail").length} to fix &middot;{" "}
                    {checklist.filter((i) => i.status === "warn").length} to review &middot;{" "}
                    {checklist.filter((i) => i.status === "pass").length} passed
                  </p>
                  <ul className="mt-2 flex flex-col gap-2">
                    {[...checklist]
                      .sort((a, b) => ({ fail: 0, warn: 1, pass: 2 })[a.status] - ({ fail: 0, warn: 1, pass: 2 })[b.status])
                      .map((item) => (
                        <li key={item.id} className="flex gap-2 text-[12.5px]">
                          <span
                            aria-hidden
                            className={cn(
                              "mt-px w-4 shrink-0 text-center font-bold",
                              item.status === "pass" && "text-success",
                              item.status === "warn" && "text-warning",
                              item.status === "fail" && "text-danger",
                            )}
                          >
                            {item.status === "pass" ? "✓" : item.status === "warn" ? "!" : "✕"}
                          </span>
                          <div className="min-w-0">
                            <p className="text-text-main">
                              <span className="sr-only">{item.status === "pass" ? "Passed: " : item.status === "warn" ? "Review: " : "Fix: "}</span>
                              {item.label}
                            </p>
                            {item.detail && <p className="text-[11px] text-text-muted">{item.detail}</p>}
                            {item.notes && (
                              <ul className="mt-1 flex flex-col gap-1">
                                {item.notes.map((note, i) => (
                                  <li key={i} className="rounded border border-line bg-bg-secondary px-2 py-1 text-[11px] text-text-muted">
                                    {note}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </li>
                      ))}
                  </ul>
                </>
              )}
            </div>

            {/* Summary */}
            <div className="mb-6 rounded-lg border border-line bg-bg-primary p-4">
              <div className="flex justify-between text-xs text-text-muted">
                <span>Title</span>
                <span className={cn("font-medium", title.trim() ? "text-success" : "text-danger")}>
                  {title.trim() ? "Set" : "Missing"}
                </span>
              </div>
              <div className="mt-2 flex justify-between text-xs text-text-muted">
                <span>Content</span>
                <span className={cn("font-medium", wordCount >= 20 ? "text-success" : "text-danger")}>
                  {wordCount} words
                </span>
              </div>
              <div className="mt-2 flex justify-between text-xs text-text-muted">
                <span>Tags</span>
                <span className={cn("font-medium", selectedTags.length > 0 ? "text-success" : "text-danger")}>
                  {selectedTags.length} selected
                </span>
              </div>
            </div>

            <div className="mt-auto flex gap-3">
              {outOfSubmissions && (
                <p className="mb-3 w-full text-[12.5px] text-danger">
                  You&apos;ve used all {profile.allowance.limit} article submissions your plan includes this month. They reset on
                  the 1st; upgrade your package in My Profile to submit more now.
                </p>
              )}
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => setShowSubmitPanel(false)}
              >
                Cancel
              </Button>
              <Button
                className="flex-1"
                onClick={openLegalReview}
                disabled={isSubmitting || legalOpening || outOfSubmissions || needsTier || !title.trim() || selectedTags.length === 0 || !rightsAttested}
              >
                {isSubmitting ? "Submitting..." : legalOpening ? "Saving..." : draftStatus === "changes_requested" ? "Resubmit" : "Submit"}
              </Button>
            </div>
          </div>
        </>
      )}
    </>
  );
}

/**
 * Standalone: the templates MYHitch NexBoard has signed off, served by Lens (contract 13zz11), each at its newest
 * version. Each pre-fills the editor with its blocks.
 */
function TemplatePicker({
  starting,
  error,
  onPick,
}: {
  starting: string | null;
  error: string | null;
  onPick: (id: string) => void;
}) {
  const [templates, setTemplates] = useState<PickerTemplate[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    let live = true;
    listPickerTemplates()
      .then((r) => live && setTemplates(r.templates))
      .catch(() => live && setLoadError(true));
    return () => {
      live = false;
    };
  }, []);

  return (
    <section aria-labelledby="template-picker" className="rounded-xl border border-line bg-bg-secondary p-6 max-[640px]:p-4">
      <h2 id="template-picker" className="font-heading text-lg font-bold text-text-main">
        Choose a template
      </h2>
      <p className="mt-1 text-[13px] text-text-muted">
        A template only gives you a starting structure. You can change every block once you start writing.
      </p>
      {loadError ? (
        <p className="mt-5 text-[13px] text-danger">Couldn&apos;t load the templates. Refresh the page to try again.</p>
      ) : templates === null ? (
        <p className="mt-5 text-[13px] text-text-muted">Loading templates…</p>
      ) : templates.length === 0 ? (
        <p className="mt-5 text-[13px] text-text-muted">No templates are available yet.</p>
      ) : (
      <div className="mt-5 grid grid-cols-3 gap-4 max-[900px]:grid-cols-1">
        {templates.map((t) => (
          <button
            key={t.id}
            type="button"
            disabled={starting !== null}
            onClick={() => onPick(t.id)}
            className={cn(
              "flex cursor-pointer flex-col rounded-xl border border-line bg-bg-primary p-5 text-left transition-colors hover:border-primary hover:bg-primary-glow disabled:cursor-default disabled:opacity-60",
              starting === t.id && "border-primary bg-primary-glow",
            )}
          >
            <span className="font-heading text-[15px] font-bold text-text-main">{t.name}</span>
            <span className="mt-1 text-[12.5px] text-text-muted">{t.description}</span>
            <span className="mt-4 flex flex-wrap gap-1.5">
              {t.chips.map((b, i) => (
                <span key={`${i}-${b}`} className="rounded-full border border-line px-2 py-0.5 text-[10.5px] font-semibold text-text-muted">
                  {b}
                </span>
              ))}
            </span>
            <span className="mt-4 text-[12.5px] font-semibold text-primary">
              {starting === t.id ? "Starting…" : "Use this template ›"}
            </span>
          </button>
        ))}
      </div>
      )}
      {error && <p className="mt-4 text-[13px] text-danger">{error}</p>}
    </section>
  );
}

function extractTextFromJson(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const n = node as Record<string, unknown>;
  if (n.type === "text" && typeof n.text === "string") return n.text;
  if (Array.isArray(n.content)) {
    return n.content.map(extractTextFromJson).join(" ");
  }
  return "";
}
