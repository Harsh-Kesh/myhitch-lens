"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { isSuspended } from "@/lib/authGuards";
import { findMembership } from "@/lib/institutions";
import { roleCan } from "@/lib/institutionRules";
import { prisma } from "@/lib/prisma";
import { SOURCE_MAX_CHARS, TONE_MAX_WORDS } from "@/lib/research/access";
import { refundAiUse, takeAiUse } from "@/lib/research/allowance";
import { RESEARCH_TEMPLATE_PREFIX } from "@/lib/templateDocument";
import {
  AssistantError,
  abstractFeedback,
  buildOutline,
  explainMethod,
  plainSummary,
  refineTopic,
  suggestSearchTerms,
  summariseSource,
  toneSuggestions,
} from "@/lib/research/assistant";
import { savePortfolioSettings } from "@/lib/research/career";
import {
  addCircleMember,
  answerMentorRequest,
  createCircle,
  createEvent,
  deleteEvent,
  enterChallenge,
  leaveCircle,
  rateReview,
  requestMentor,
  setMentorOffer,
  sharePaperWithCircle,
  submitPeerReview,
} from "@/lib/research/community";
import { runHealthReport } from "@/lib/research/healthRun";
import { doiFromUrl, LITERATURE_SOURCES, lookupDoi, lookupIsbn, normalizeIsbn, searchLiterature, type LiteratureResult, type LiteratureSource } from "@/lib/research/literature";
import {
  addComment,
  addMember,
  addReference,
  changeSections,
  createPaper,
  deleteComment,
  deletePaper,
  deleteReference,
  importReferences,
  loadPaper,
  paperFor,
  parseSections,
  removeMember,
  requestSupervisorReview,
  restoreVersion,
  saveAiStatement,
  savePaperContent,
  savePaperSettings,
  saveVersion,
  setAward,
  setCommentStatus,
  setDueDate,
  supervisorDecision,
  updateReference,
  versionSnapshot,
  type R,
  type ReportView,
} from "@/lib/research/papers";
import { docOfView, metaOfView, paperDocumentHtml } from "@/lib/research/document";
import { checkArticleAgainstPaper } from "@/lib/research/publishCheck";
import { countWords, htmlToText } from "@/lib/research/render";
import { answerSupervision, cancelSupervision, endSupervision, requestSupervision, setSupervisorProfile } from "@/lib/research/supervision";
import { templateById } from "@/lib/research/templates";

/**
 * The Research Studio's actions. Each checks the signed-in account and its role on the paper (lib/research/papers.ts);
 * AI tools also take one use from the monthly allowance and are logged for the AI use declaration.
 */

export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function me(): Promise<string> {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) throw new Error("Not signed in.");
  if (await isSuspended(id)) throw new Error("This account is suspended.");
  return id;
}

function wrap<T>(r: R<T>, paths: string[] = []): ActionResult<T> {
  if (r.ok) for (const p of paths) revalidatePath(p);
  return r as ActionResult<T>;
}

const paperPath = (id: string) => `/research/${id}`;

// ---------------------------------------------------------------------------
// Papers
// ---------------------------------------------------------------------------

export async function createPaperAction(templateId: string, title: string): Promise<ActionResult<{ id: string }>> {
  return wrap(await createPaper(await me(), { templateId, title }), ["/research"]);
}

export async function savePaperAction(paperId: string, patch: { title?: string; abstract?: string; keywords?: string[]; sections?: { id: string; heading?: string; html: string }[]; figures?: unknown[] }): Promise<ActionResult<{ updatedAt: string }>> {
  return wrap(await savePaperContent(await me(), paperId, patch));
}

export async function changeSectionsAction(paperId: string, op: { kind: "add"; heading: string; after?: string } | { kind: "delete"; id: string } | { kind: "move"; id: string; dir: "up" | "down" }): Promise<ActionResult> {
  return wrap(await changeSections(await me(), paperId, op), [paperPath(paperId)]);
}

export async function savePaperSettingsAction(paperId: string, input: { citationStyle?: string; license?: string; embargoUntil?: string | null }): Promise<ActionResult> {
  return wrap(await savePaperSettings(await me(), paperId, input), [paperPath(paperId)]);
}

export async function deletePaperAction(paperId: string): Promise<ActionResult> {
  return wrap(await deletePaper(await me(), paperId), ["/research"]);
}

// ---------------------------------------------------------------------------
// References and the literature finder
// ---------------------------------------------------------------------------

export async function addReferenceAction(paperId: string, data: unknown, key?: string): Promise<ActionResult<{ key: string }>> {
  return wrap(await addReference(await me(), paperId, data, key), [paperPath(paperId)]);
}

/** Add a source from its DOI, read from Crossref (so the details are real). */
export async function addReferenceByDoiAction(paperId: string, doi: string): Promise<ActionResult<{ key: string; retracted: boolean }>> {
  const userId = await me();
  const access = await paperFor(userId, paperId, "edit");
  if (!access.ok) return access;
  const found = await lookupDoi(doi);
  if (found.status === "not_found") return { ok: false, error: "That DOI isn't registered with Crossref. Check it, or add the reference by hand." };
  if (found.status === "error" || !found.data) return { ok: false, error: "Crossref didn't answer. Try again in a moment." };
  const added = await addReference(userId, paperId, found.data);
  if (!added.ok) return added;
  await prisma.paperReference.updateMany({ where: { paperId, key: added.key }, data: { doiStatus: "found", retracted: found.retracted, checkedAt: new Date() } });
  revalidatePath(paperPath(paperId));
  return { ok: true, key: added.key, retracted: found.retracted };
}

/** Add a book from its ISBN, read from Open Library. */
export async function addReferenceByIsbnAction(paperId: string, isbn: string): Promise<ActionResult<{ key: string }>> {
  const userId = await me();
  const access = await paperFor(userId, paperId, "edit");
  if (!access.ok) return access;
  if (!normalizeIsbn(isbn)) return { ok: false, error: "That isn't a valid ISBN-10 or ISBN-13. Check the digits." };
  const found = await lookupIsbn(isbn);
  if (found.status === "not_found") return { ok: false, error: "Open Library has no record of that ISBN. Add the book by hand." };
  if (found.status === "error" || !found.data) return { ok: false, error: "Open Library didn't answer. Try again in a moment." };
  return wrap(await addReference(userId, paperId, found.data), [paperPath(paperId)]);
}

/**
 * Add a source from a link. A link that carries a DOI is looked up in Crossref; any other page becomes a web reference
 * for the student to complete (the server doesn't fetch arbitrary pages).
 */
export async function addReferenceByUrlAction(paperId: string, url: string, title: string): Promise<ActionResult<{ key: string; viaDoi: boolean }>> {
  const u = String(url ?? "").trim();
  if (!/^https?:\/\/[^\s]+$/i.test(u) || u.length > 1000) return { ok: false, error: "Paste a full link starting with https://" };
  const doi = doiFromUrl(u);
  if (doi) {
    const r = await addReferenceByDoiAction(paperId, doi);
    if (r.ok) return { ok: true, key: r.key, viaDoi: true };
    if (!/isn't registered/.test(r.error)) return r;
  }
  if (!String(title ?? "").trim()) return { ok: false, error: "This link has no DOI. Give the page's title and we'll add it as a web source you can complete." };
  const r = await addReference(await me(), paperId, { type: "web", authors: [], title: String(title).trim(), url: u, accessed: new Date().toISOString().slice(0, 10) });
  if (r.ok) revalidatePath(paperPath(paperId));
  return r.ok ? { ok: true, key: r.key, viaDoi: false } : r;
}

export async function updateReferenceAction(paperId: string, refId: string, data: unknown): Promise<ActionResult> {
  return wrap(await updateReference(await me(), paperId, refId, data), [paperPath(paperId)]);
}

export async function deleteReferenceAction(paperId: string, refId: string): Promise<ActionResult> {
  return wrap(await deleteReference(await me(), paperId, refId), [paperPath(paperId)]);
}

export async function importReferencesAction(paperId: string, text: string): Promise<ActionResult<{ added: number; skipped: number; format: string }>> {
  return wrap(await importReferences(await me(), paperId, text), [paperPath(paperId)]);
}

export async function searchLiteratureAction(input: { query: string; source: string; yearFrom?: number; openAccessOnly?: boolean }): Promise<ActionResult<{ results: LiteratureResult[] }>> {
  await me();
  const source: LiteratureSource = (LITERATURE_SOURCES as readonly string[]).includes(input.source) ? (input.source as LiteratureSource) : "openalex";
  const r = await searchLiterature({ query: String(input.query ?? ""), source, yearFrom: Number(input.yearFrom) || undefined, openAccessOnly: input.openAccessOnly === true });
  return r.ok ? { ok: true, results: r.results } : r;
}

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

export async function saveVersionAction(paperId: string, label: string): Promise<ActionResult<{ number: number }>> {
  return wrap(await saveVersion(await me(), paperId, label), [paperPath(paperId)]);
}

export async function restoreVersionAction(paperId: string, versionId: string): Promise<ActionResult<{ number: number }>> {
  return wrap(await restoreVersion(await me(), paperId, versionId), [paperPath(paperId)]);
}

export async function versionSnapshotAction(paperId: string, versionId: string) {
  const snap = await versionSnapshot(await me(), paperId, versionId);
  if (!snap) return { ok: false as const, error: "Version not found." };
  const s = snap.snapshot as { title?: string; abstract?: string; sections?: unknown };
  return {
    ok: true as const,
    number: snap.number,
    label: snap.label,
    createdAt: snap.createdAt,
    title: s.title ?? "",
    abstract: s.abstract ?? "",
    sections: parseSections((s.sections ?? []) as never).map((x) => ({ heading: x.heading, text: htmlToText(x.html) })),
  };
}

// ---------------------------------------------------------------------------
// People, comments and supervision
// ---------------------------------------------------------------------------

/** Adds a co-author by email, or a supervisor picked from the institution's staff list by id. */
export async function addMemberAction(paperId: string, who: { email?: string; userId?: string }, role: string): Promise<ActionResult<{ name: string }>> {
  return wrap(await addMember(await me(), paperId, { email: who?.email, userId: who?.userId, role }), [paperPath(paperId)]);
}

export async function removeMemberAction(paperId: string, userId: string): Promise<ActionResult> {
  return wrap(await removeMember(await me(), paperId, userId), [paperPath(paperId), "/research"]);
}

export async function addCommentAction(paperId: string, input: { sectionId?: string | null; quote?: string; suggestion?: string; body?: string; parentId?: string }): Promise<ActionResult> {
  return wrap(await addComment(await me(), paperId, input), [paperPath(paperId)]);
}

export async function setCommentStatusAction(paperId: string, commentId: string, status: "resolved" | "accepted" | "declined" | "open"): Promise<ActionResult> {
  return wrap(await setCommentStatus(await me(), paperId, commentId, status), [paperPath(paperId)]);
}

export async function deleteCommentAction(paperId: string, commentId: string): Promise<ActionResult> {
  return wrap(await deleteComment(await me(), paperId, commentId), [paperPath(paperId)]);
}

export async function requestReviewAction(paperId: string): Promise<ActionResult> {
  return wrap(await requestSupervisorReview(await me(), paperId), [paperPath(paperId), "/research"]);
}

export async function supervisorDecisionAction(paperId: string, decision: "approve" | "return", note: string): Promise<ActionResult> {
  return wrap(await supervisorDecision(await me(), paperId, { decision, note }), [paperPath(paperId), "/research/supervising"]);
}

export async function setDueDateAction(paperId: string, due: string | null): Promise<ActionResult> {
  return wrap(await setDueDate(await me(), paperId, due), [paperPath(paperId), "/research/supervising"]);
}

export async function saveAiStatementAction(paperId: string, statement: string): Promise<ActionResult> {
  return wrap(await saveAiStatement(await me(), paperId, statement), [paperPath(paperId)]);
}

export async function setAwardAction(paperId: string, award: string): Promise<ActionResult> {
  return wrap(await setAward(await me(), paperId, award), ["/institution/students", paperPath(paperId)]);
}

// ---------------------------------------------------------------------------
// Health report
// ---------------------------------------------------------------------------

export async function runHealthReportAction(paperId: string): Promise<ActionResult<{ report: ReportView }>> {
  return wrap(await runHealthReport(await me(), paperId), [paperPath(paperId)]);
}

// ---------------------------------------------------------------------------
// AI assistant
// ---------------------------------------------------------------------------

/** Check the paper (when given), take one use, run the tool; a failed call gives the use back. */
async function assist<T>(feature: string, paperId: string | null, run: () => Promise<T>): Promise<ActionResult<{ result: T; remaining: number }>> {
  const userId = await me();
  if (paperId) {
    const access = await paperFor(userId, paperId, "run_ai");
    if (!access.ok) return access;
  }
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "The AI assistant isn't set up on this server yet." };
  const take = await takeAiUse(userId, feature, paperId);
  if (!take.ok) return take;
  try {
    const result = await run();
    return { ok: true, result, remaining: take.remaining };
  } catch (err) {
    await refundAiUse(userId, feature);
    if (err instanceof AssistantError) return { ok: false, error: err.message };
    console.error(`[research assistant] ${feature} failed`, err);
    return { ok: false, error: "The assistant couldn't answer right now. Please try again." };
  }
}

async function paperText(paperId: string) {
  const p = await prisma.researchPaper.findUnique({ where: { id: paperId }, select: { title: true, abstract: true, sections: true, paperType: true } });
  if (!p) return null;
  const sections = parseSections(p.sections);
  return { title: p.title, abstract: p.abstract, template: templateById(p.paperType), text: sections.map((s) => `${s.heading}\n${htmlToText(s.html)}`).join("\n\n") };
}

export async function topicAction(paperId: string | null, input: { idea: string; field: string; level: string }) {
  if (!String(input.idea ?? "").trim()) return { ok: false as const, error: "Describe your idea first." };
  return assist("topic", paperId, () => refineTopic({ idea: String(input.idea), field: String(input.field ?? ""), level: String(input.level ?? "") }));
}

export async function outlineAction(paperId: string, input: { question: string; notes: string }) {
  if (!String(input.question ?? "").trim()) return { ok: false as const, error: "Write your research question first." };
  return assist("outline", paperId, async () => {
    const p = await paperText(paperId);
    const template = p?.template ?? templateById("imrad");
    return buildOutline({ question: String(input.question), notes: String(input.notes ?? ""), templateName: template.name, sectionHeadings: template.sections.map((s) => s.heading) });
  });
}

export async function searchTermsAction(paperId: string | null, question: string) {
  if (String(question ?? "").trim().length < 10) return { ok: false as const, error: "Write your question in a sentence first." };
  return assist("search_terms", paperId, () => suggestSearchTerms(String(question)));
}

export async function summariseTextAction(paperId: string | null, text: string, myQuestion: string) {
  const t = String(text ?? "");
  if (t.trim().length < 200) return { ok: false as const, error: "Paste the source's text (at least a few paragraphs), or upload its PDF." };
  if (t.length > SOURCE_MAX_CHARS) return { ok: false as const, error: "That text is too long. Paste the main sections, or upload the PDF." };
  return assist("summarise", paperId, () => summariseSource({ text: t, myQuestion: String(myQuestion ?? "") }));
}

export async function explainAction(paperId: string | null, input: { topic: string; context: string }) {
  if (!String(input.topic ?? "").trim()) return { ok: false as const, error: "Name the method or test." };
  return assist("explain", paperId, () => explainMethod({ topic: String(input.topic), context: String(input.context ?? "") }));
}

export async function toneAction(paperId: string, passage: string) {
  const p = String(passage ?? "").trim();
  const words = countWords(p);
  if (words < 10) return { ok: false as const, error: "Select or paste a passage of at least a sentence or two." };
  if (words > TONE_MAX_WORDS) return { ok: false as const, error: `Tone suggestions work on passages of up to ${TONE_MAX_WORDS} words, so you stay in charge of your writing. Select a shorter passage.` };
  return assist("tone", paperId, () => toneSuggestions(p));
}

export async function abstractAction(paperId: string) {
  return assist("abstract", paperId, async () => {
    const p = await paperText(paperId);
    if (!p || countWords(p.text) < 100) throw new AssistantError("Write more of the paper first: the abstract is checked against it.");
    return abstractFeedback({ abstract: p.abstract, paperText: p.text, maxWords: p.template.abstractMaxWords });
  });
}

export async function plainSummaryAction(paperId: string) {
  return assist("plain", paperId, async () => {
    const p = await paperText(paperId);
    if (!p || countWords(p.text) < 200) throw new AssistantError("Write more of the paper first.");
    return plainSummary({ title: p.title, abstract: p.abstract, paperText: p.text });
  });
}

// ---------------------------------------------------------------------------
// Publishing
// ---------------------------------------------------------------------------

/**
 * Send the paper to Lens publishing: it becomes (or updates) an article draft, which the author then submits through
 * the usual flow (category, tags, their institution, Lens's checks). The browser converts the finished paper to the
 * article editor's format; this checks every rule first, and that the converted article is the paper as stored here
 * (so a supervised paper publishes exactly what the supervisor approved).
 */
export async function sendToPublishingAction(paperId: string, contentJson: string): Promise<ActionResult<{ articleId: string }>> {
  const userId = await me();
  const access = await paperFor(userId, paperId, "publish");
  if (!access.ok) return access;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (user?.role !== "author") return { ok: false, error: "Publishing on Lens needs an author account. You can still export the paper as PDF or Word." };
  const p = await prisma.researchPaper.findUnique({
    where: { id: paperId },
    select: { title: true, abstract: true, paperType: true, license: true, status: true, aiDeclaredAt: true, embargoUntil: true, articleId: true, article: { select: { id: true, status: true } }, members: { where: { role: { in: ["supervisor", "co_supervisor"] } }, select: { id: true } } },
  });
  if (!p) return { ok: false, error: "Paper not found." };
  if (!p.title.trim()) return { ok: false, error: "Give the paper a title first." };
  if (!p.aiDeclaredAt) return { ok: false, error: "Complete the AI use declaration first (AI declaration tab)." };
  if (p.embargoUntil && p.embargoUntil.getTime() > Date.now()) return { ok: false, error: `This paper is under embargo until ${p.embargoUntil.toISOString().slice(0, 10)}.` };
  if (p.members.length && p.status !== "approved" && p.status !== "sent") return { ok: false, error: "Your supervisor needs to approve the paper first." };
  if (typeof contentJson !== "string" || contentJson.length > 3_000_000) return { ok: false, error: "The paper is too large to publish as one article." };
  const view = await loadPaper(userId, paperId);
  if (!view) return { ok: false, error: "Paper not found." };
  // Same rendering as the Publish tab uses in the browser.
  const storedHtml = paperDocumentHtml(docOfView(view), metaOfView(view), { titlePage: false, mathAs: "text", headingLevel: 2 });
  const check = checkArticleAgainstPaper(contentJson, storedHtml);
  if (!check.ok) {
    return {
      ok: false,
      error: check.reason === "unreadable" ? "The paper couldn't be converted. Please try again." : "The paper changed while it was being sent (perhaps in another tab). Reload the page and send it again.",
    };
  }

  const template = templateById(p.paperType);
  // A paper keeps its Research Studio section template, not a NexBoard article template. It is recorded as
  // "research_<paper type>" with no version, so NexBoard can tell Research Studio papers apart (contract 13zz11).
  const fields = { title: p.title, summary: p.abstract.slice(0, 300), content: contentJson, contentType: template.contentType, license: p.license, template: `${RESEARCH_TEMPLATE_PREFIX}${p.paperType}`, templateVersion: null };
  let articleId: string;
  if (p.article && (p.article.status === "draft" || p.article.status === "changes_requested")) {
    // Only while the author can still edit it: the update is conditional, so it can't overwrite one just submitted.
    const updated = await prisma.article.updateMany({ where: { id: p.article.id, status: p.article.status }, data: fields });
    if (updated.count === 0) return { ok: false, error: "The article was submitted meanwhile. Reload the page." };
    articleId = p.article.id;
  } else if (p.article && p.article.status !== "rejected" && p.article.status !== "archived") {
    // Already submitted, in review, scheduled or published: sending again would make a second copy of the paper.
    return {
      ok: false,
      error: p.article.status === "published" ? "This paper is already published on Lens." : "This paper is already with Lens publishing. You can change it again if the editors send it back.",
    };
  } else {
    // First time, or the earlier article was rejected or archived: a new article.
    const category = await prisma.category.findFirst({ select: { id: true } });
    if (!category) return { ok: false, error: "Publishing isn't set up yet (no categories)." };
    const article = await prisma.article.create({
      data: { ...fields, slug: `draft-${Date.now().toString(36)}`, status: "draft", lane: "public", format: "magazine", authorId: userId, categoryId: category.id },
      select: { id: true },
    });
    // Link it only if no other send (a double click, another tab) linked one first; otherwise drop this copy.
    const linked = await prisma.researchPaper.updateMany({ where: { id: paperId, articleId: p.articleId }, data: { articleId: article.id } });
    if (linked.count === 0) {
      await prisma.article.delete({ where: { id: article.id } }).catch(() => undefined);
      return { ok: false, error: "This paper was just sent from somewhere else. Reload the page." };
    }
    articleId = article.id;
  }
  await prisma.researchPaper.update({ where: { id: paperId }, data: { articleId, status: "sent" } });
  await saveVersion(userId, paperId, "Sent to publishing");
  revalidatePath(paperPath(paperId));
  return { ok: true, articleId };
}

// ---------------------------------------------------------------------------
// Community and career
// ---------------------------------------------------------------------------

export async function createCircleAction(name: string): Promise<ActionResult<{ id: string }>> {
  return wrap(await createCircle(await me(), name), ["/research/circles"]);
}

export async function addCircleMemberAction(circleId: string, email: string): Promise<ActionResult<{ name: string }>> {
  return wrap(await addCircleMember(await me(), circleId, email), ["/research/circles"]);
}

export async function leaveCircleAction(circleId: string): Promise<ActionResult> {
  return wrap(await leaveCircle(await me(), circleId), ["/research/circles"]);
}

export async function sharePaperWithCircleAction(paperId: string, circleId: string | null): Promise<ActionResult> {
  return wrap(await sharePaperWithCircle(await me(), paperId, circleId), [paperPath(paperId), "/research/circles"]);
}

export async function submitPeerReviewAction(paperId: string, input: { scores: Record<string, number>; strengths: string; improvements: string }): Promise<ActionResult> {
  return wrap(await submitPeerReview(await me(), paperId, input), [paperPath(paperId), "/research/circles"]);
}

export async function rateReviewAction(paperId: string, reviewId: string, helpful: boolean): Promise<ActionResult> {
  return wrap(await rateReview(await me(), paperId, reviewId, helpful), [paperPath(paperId)]);
}

export async function createEventAction(input: { kind: string; title: string; description: string; url: string; startsAt: string; endsAt: string; global?: boolean }): Promise<ActionResult<{ id: string }>> {
  return wrap(await createEvent(await me(), input), ["/research/events", "/institution/students"]);
}

export async function deleteEventAction(eventId: string): Promise<ActionResult> {
  return wrap(await deleteEvent(await me(), eventId), ["/research/events", "/institution/students"]);
}

export async function enterChallengeAction(eventId: string, paperId: string | null): Promise<ActionResult> {
  return wrap(await enterChallenge(await me(), eventId, paperId), ["/research/events"]);
}

export async function setMentorOfferAction(mentor: boolean, topics: string[]): Promise<ActionResult> {
  return wrap(await setMentorOffer(await me(), { mentor, topics }), ["/research/mentors"]);
}

export async function requestMentorAction(mentorId: string, message: string): Promise<ActionResult> {
  return wrap(await requestMentor(await me(), mentorId, message), ["/research/mentors"]);
}

export async function answerMentorRequestAction(requestId: string, accept: boolean): Promise<ActionResult> {
  return wrap(await answerMentorRequest(await me(), requestId, accept), ["/research/mentors"]);
}

// ---------------------------------------------------------------------------
// Supervision (lib/research/supervision.ts); the chat itself goes through /api/research/supervision
// ---------------------------------------------------------------------------

const SUPERVISION_PATHS = ["/research/supervisors", "/research/supervising"];

export async function requestSupervisionAction(input: { lecturerId: string; paperId: string; topic: string; message: string }): Promise<ActionResult<{ id: string }>> {
  return wrap(await requestSupervision(await me(), input), SUPERVISION_PATHS);
}

export async function answerSupervisionAction(requestId: string, accept: boolean, note?: string): Promise<ActionResult> {
  return wrap(await answerSupervision(await me(), requestId, accept, note ?? ""), [...SUPERVISION_PATHS, `/research/supervision/${requestId}`]);
}

export async function cancelSupervisionAction(requestId: string): Promise<ActionResult> {
  return wrap(await cancelSupervision(await me(), requestId), SUPERVISION_PATHS);
}

export async function endSupervisionAction(requestId: string): Promise<ActionResult> {
  return wrap(await endSupervision(await me(), requestId), [...SUPERVISION_PATHS, `/research/supervision/${requestId}`]);
}

export async function setSupervisorProfileAction(acceptingStudents: boolean, researchAreas: string[]): Promise<ActionResult> {
  return wrap(await setSupervisorProfile(await me(), { acceptingStudents, researchAreas }), SUPERVISION_PATHS);
}

export async function savePortfolioAction(input: { portfolioPublic: boolean; education: string }): Promise<ActionResult> {
  return wrap(await savePortfolioSettings(await me(), input), ["/research/career"]);
}

/** Institution Console: the monthly AI allowance per student (owners and admins). */
export async function setStudentAllowanceAction(allowance: number): Promise<ActionResult> {
  const userId = await me();
  const m = await findMembership(userId);
  if (!m || !roleCan(m.role, "manage_rules")) return { ok: false, error: "Only the institution's owner and admins change the allowance." };
  const n = Math.floor(Number(allowance));
  if (!Number.isFinite(n) || n < 0 || n > 1000) return { ok: false, error: "Enter a number from 0 to 1,000." };
  await prisma.institution.update({ where: { id: m.institution.id }, data: { studentAiAllowance: n } });
  revalidatePath("/institution/students");
  return { ok: true };
}
