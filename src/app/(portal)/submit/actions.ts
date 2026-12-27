"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { after } from "next/server";

import { auth } from "@/auth";
import { startReview } from "@/lib/articleReview";
import { academicChoiceFor, checkQuotaAlerts, notifyInstitutionReviewers, planAcademicSubmission, type AcademicChoice } from "@/lib/academicSubmission";
import { prisma } from "@/lib/prisma";
import { slugify } from "@/lib/slug";
import { deriveCategoryFromTags } from "@/lib/articleCategory";
import { isLicenseCode } from "@/lib/licenses";
import { isSuspended } from "@/lib/authGuards";
import { articleHasVideoOrAudio } from "@/lib/articleMedia";
import { getEntitlements, getSubmissionAllowance, upgradeMessage } from "@/lib/entitlements";
import { packageOptionsFor, payPerArticleOn } from "@/lib/publicationOrders";
import { choosePackage, lockedFee, TIER_LABEL, tierEntitlements, type PackageOption } from "@/lib/publishPackages";
import { studentMembership } from "@/lib/research/studentDashboard";
import { pagesNeeded } from "@/lib/magazinePagination";
import { isEligibleToSubmit } from "@/lib/verification";
import { aiErrorMessage, takeAiSlot } from "@/lib/aiClient";
import {
  articleJsonToText,
  checkWriting,
  MIN_CHECK_WORDS,
  type WritingCheckResult,
} from "@/lib/writingCheck";
import { MAX_EXCERPT_CHARS, suggestTitleAndExcerpt, type TitleExcerptResult } from "@/lib/titleExcerpt";
import { suggestTags, type TagSuggestionResult } from "@/lib/tagSuggestions";
import { categoryNames } from "@/lib/categoryRules";
import { suggestImageText, type ImageTextResult } from "@/lib/imageText";
import { isRewriteAction, MAX_INSTRUCTION_CHARS, MAX_REWRITE_CHARS, MIN_INSTRUCTION_CHARS, rewriteText } from "@/lib/rewrite";
import { pageBreakdown, suggestLayout, type LayoutHints, type PageBreakdown } from "@/lib/layoutHints";
import { cleanSeo, suggestSeo, type SeoMetadata } from "@/lib/seoMetadata";
import { authorTermsNow, recordAcceptances } from "@/lib/legalDocs";
import { legalContentHash, reviewLegal } from "@/lib/legalReview";
import { blockingIssues, type LegalReview } from "@/lib/legalReviewTypes";
import {
  countImagesMissingAlt,
  countWords,
  findPlaceholders,
  reviewContent,
  type ChecklistItem,
} from "@/lib/preSubmitCheck";
import { isLanguageCode } from "@/lib/articleTemplates";
import { documentContent, leftoverPlaceholders, missingRequiredHeadings, requiredHeadings, templateViewOf, type PickerTemplate, type TemplateView } from "@/lib/templateDocument";
import { pickableTemplate, pickerList, templateDocument, templatesFromNexboard } from "@/lib/templates";
import type { ArticleDestination, ArticleFormat, Prisma } from "@/generated/prisma/client";

export type ActionResult = { error: string } | undefined;

const MAX_TAGS = 5;

function requireAuthorSession() {
  return auth().then((session) => {
    if (!session?.user) throw new Error("Not signed in");
    // Editor/admin accounts are staff, not contributors — they don't author
    // from these accounts, so authoring stays author-only, matching the
    // route-level rule in auth.config.ts.
    if (session.user.role !== "author") {
      throw new Error("Only authors can submit articles.");
    }
    return session;
  });
}

async function checkNotSuspended(userId: string): Promise<{ error: string } | undefined> {
  if (await isSuspended(userId)) {
    return { error: "Your account is suspended following repeated copyright violations. Contact support to appeal." };
  }
  return undefined;
}

/** The templates a writer can start a standalone article from right now (contract 13zz11: served, not bundled). */
export async function listPickerTemplates(): Promise<{ templates: PickerTemplate[]; fromNexboard: boolean }> {
  await requireAuthorSession();
  return { templates: await pickerList(), fromNexboard: templatesFromNexboard() };
}

export type CreatedDraft = {
  id: string;
  /** The starting content: the template's blocks, or the editor's own text when it sent some. */
  content: string;
  contentType: string;
  template: string | null;
  templateVersion: number | null;
  templateView: TemplateView | null;
};

/**
 * Create a new draft and return it. With no options it is a blank magazine article (the original flow).
 * A standalone article (Independent Article Exchange) may start from a live template, at its newest version,
 * whose blocks become the draft's content; `content` is the editor's current text when the author typed before saving.
 * The article keeps that template version for good.
 */
export async function createDraft(options?: {
  format?: ArticleFormat;
  template?: string | null;
  content?: string;
}): Promise<CreatedDraft | { error: string }> {
  const session = await requireAuthorSession();
  const suspendedError = await checkNotSuspended(session.user.id);
  if (suspendedError) return suspendedError;
  const slug = `draft-${Date.now().toString(36)}`;

  const format: ArticleFormat = options?.format === "standalone" ? "standalone" : "magazine";
  const picked = format === "standalone" && options?.template ? await pickableTemplate(options.template) : null;
  if (format === "standalone" && options?.template && !picked) return { error: "That template is not available any more. Pick another one." };
  if (options?.content !== undefined && articleHasVideoOrAudio(options.content) && !payPerArticleOn() && !(await getEntitlements(session.user.id)).videoEmbeds) {
    return { error: upgradeMessage("Video and audio embedding isn't included in your plan. Remove the video or audio clips to keep saving.") };
  }
  const content = options?.content ?? (picked ? documentContent(picked) : "{}");
  const contentType = picked?.contentType ?? "Blog";

  const article = await prisma.article.create({
    data: {
      slug,
      title: "",
      summary: "",
      content,
      contentType,
      status: "draft",
      lane: "public",
      format,
      template: picked?.id ?? null,
      templateVersion: picked?.version ?? null,
      authorId: session.user.id,
      categoryId: (await prisma.category.findFirst())!.id,
    },
  });

  return {
    id: article.id,
    content,
    contentType,
    template: picked?.id ?? null,
    templateVersion: picked?.version ?? null,
    templateView: picked ? templateViewOf(picked) : null,
  };
}

/** Categories an author can file a standalone article under, for the category picker. */
export async function listCategories(): Promise<{ id: string; name: string }[]> {
  await requireAuthorSession();
  return prisma.category.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
}

/** Longest title, stored article body (the editor's JSON, so markup counts), and tag name a draft may have. */
const MAX_TITLE_CHARS = 300;
const MAX_CONTENT_CHARS = 1_500_000;
const MAX_TAG_CHARS = 40;

/** Auto-save draft content. Called on debounced editor changes. */
export async function saveDraft(input: {
  articleId: string;
  title?: string;
  content?: string;
}): Promise<ActionResult> {
  const session = await requireAuthorSession();
  if (input.title !== undefined && (typeof input.title !== "string" || input.title.length > MAX_TITLE_CHARS)) {
    return { error: `Titles can be up to ${MAX_TITLE_CHARS} characters.` };
  }
  if (input.content !== undefined && (typeof input.content !== "string" || input.content.length > MAX_CONTENT_CHARS)) {
    return { error: "This article is too long to save. Split it up or remove some images and embeds." };
  }

  const article = await prisma.article.findUnique({
    where: { id: input.articleId },
    select: {
      authorId: true,
      status: true,
      title: true,
      content: true,
      researchPaper: { select: { members: { where: { role: { in: ["supervisor", "co_supervisor"] } }, select: { id: true }, take: 1 } } },
    },
  });
  if (!article) return { error: "Article not found." };
  if (article.authorId !== session.user.id) return { error: "Not your article." };
  if (article.status !== "draft" && article.status !== "changes_requested") {
    return { error: "Article is not editable." };
  }
  // A supervised paper publishes exactly what the supervisor approved: its text changes only in the Research Studio
  // (which asks for approval again) and comes here by sending the paper again.
  // (Saving the same text again, as the Submit button does first, is fine.)
  const changesText =
    (input.title !== undefined && input.title !== article.title) || (input.content !== undefined && input.content !== article.content);
  if (changesText && article.researchPaper?.members.length) {
    return { error: "This article comes from a supervised Research Studio paper. Change it in the Research Studio and send it again." };
  }

  const data: Record<string, unknown> = {};
  if (input.title !== undefined) {
    data.title = input.title;
    data.summary = input.title.slice(0, 140);
    data.slug = `${slugify(input.title || "untitled")}-${Date.now().toString(36)}`;
  }
  if (input.content !== undefined) {
    // Video and audio embeds belong to Creator and above. Refuse to store them for a plan
    // without them, however they got into the editor (toolbar, paste, an older draft). With pay per publication the
    // package is chosen at submission, so a draft may hold them and submitting checks the package.
    if (articleHasVideoOrAudio(input.content) && !payPerArticleOn() && !(await getEntitlements(session.user.id)).videoEmbeds) {
      return { error: upgradeMessage("Video and audio embedding isn't included in your plan. Remove the video or audio clips to keep saving.") };
    }
    data.content = input.content;
  }

  if (Object.keys(data).length > 0) {
    await prisma.article.update({ where: { id: input.articleId }, data });
  }

  return undefined;
}

/** Submit a draft for editorial review with tags and content type. */
export async function submitForReview(input: {
  articleId: string;
  contentType: string;
  tagNames: string[];
  license: string;
  rightsAttested: boolean;
  destination: ArticleDestination;
  /** Standalone articles only: the category the author chose (magazine articles take theirs from their tags). */
  categoryId?: string;
  /** Standalone articles only: the article's language code (lib/articleTemplates.ts). */
  language?: string;
  /** Author-written (or AI-suggested, then edited) excerpt. Blank falls back to the start of the article. */
  summary?: string;
  /** Optional search title / description / keywords, stored with the article. */
  seo?: { title?: string; description?: string; keywords?: string[] };
  /** The author's acceptance of the Author Content Terms, after the legal and compliance check. */
  legal?: { termsAccepted: boolean; termsVersion: string };
  /** Lens Academic: publish through the author's institution, into this department. Leave out for a normal article. */
  academic?: { departmentId: string | null } | null;
  /** Pay per publication: the package the author picked (lib/publishPackages.ts PUBLISH_TIERS). */
  tier?: string;
}): Promise<ActionResult> {
  const session = await requireAuthorSession();
  const suspendedError = await checkNotSuspended(session.user.id);
  if (suspendedError) return suspendedError;

  const { eligible, missing } = await isEligibleToSubmit(session.user.id);
  if (!eligible) {
    return { error: `Get verified before submitting — complete your profile: ${missing.join(", ")}.` };
  }

  if (!Array.isArray(input.tagNames) || input.tagNames.length === 0) return { error: "Select at least one tag." };
  if (input.tagNames.length > MAX_TAGS) return { error: `Maximum ${MAX_TAGS} tags.` };
  // Tag names go into the shared Tag table, so each one is checked before anything is created.
  const tagNames = [...new Set(input.tagNames.map((n) => (typeof n === "string" ? n.replace(/\s+/g, " ").trim() : "")))];
  if (tagNames.some((n) => !n || n.length > MAX_TAG_CHARS)) return { error: `Each tag must be 1 to ${MAX_TAG_CHARS} characters.` };
  if (!input.rightsAttested) {
    return { error: "You must confirm you own or are licensed for all content and media." };
  }
  if (!isLicenseCode(input.license)) return { error: "Choose a valid content licence." };
  if (input.destination !== "main_app" && input.destination !== "exchange_hub") {
    return { error: "Choose where this article should go once approved." };
  }

  const article = await prisma.article.findUnique({
    where: { id: input.articleId },
    select: { authorId: true, status: true, title: true, content: true, submittedAt: true, aiScores: true, format: true, template: true, templateVersion: true, publishTier: true, publishFeeCents: true },
  });
  if (!article) return { error: "Article not found." };
  if (article.authorId !== session.user.id) return { error: "Not your article." };
  if (article.status !== "draft" && article.status !== "changes_requested") {
    return { error: "Article cannot be submitted in its current state." };
  }
  if (!article.title.trim()) return { error: "Please add a title before submitting." };

  // A standalone article is filed under the category its author chose, in the language they chose.
  const standalone = article.format === "standalone";
  let chosenCategoryId: string | null = null;
  if (standalone) {
    const category = input.categoryId
      ? await prisma.category.findUnique({ where: { id: input.categoryId }, select: { id: true } })
      : null;
    if (!category) return { error: "Choose a category for your article." };
    chosenCategoryId = category.id;
    if (!isLanguageCode(input.language)) return { error: "Choose the language your article is written in." };
  }

  // Plan limits. Sponsored articles go through the Exchange Hub; and a first
  // submission counts against the monthly allowance (a resubmission after
  // "changes requested" does not count again).
  // Pay per publication: the package the author picked decides this one article's limits and what publishing it costs
  // once approved. A university's students submit on the university's terms instead (below).
  const student = await studentMembership(session.user.id);
  let chosen: PackageOption | null = null;
  if (payPerArticleOn() && !student) {
    const options = await packageOptionsFor(session.user.id);
    // a resubmission after "changes requested" is the same submission, so the monthly cap doesn't stop it
    const pick = choosePackage(article.submittedAt === null ? options : options.map((o) => ({ ...o, unavailable: null })), input.tier);
    if (!pick.ok) return { error: pick.error };
    chosen = pick.option;
  }
  const entitlements = chosen ? tierEntitlements(chosen.tier) : await getEntitlements(session.user.id);
  if (!entitlements.videoEmbeds && articleHasVideoOrAudio(article.content)) {
    return {
      error: chosen
        ? `This article has a video or audio clip, which the ${TIER_LABEL[chosen.tier]} package doesn't include. Choose Creator or Professional, or remove the clip.`
        : upgradeMessage("This article has an embedded video or audio clip, which isn't included in your plan. Remove it to submit."),
    };
  }
  if (input.destination === "exchange_hub" && !entitlements.sponsoredArticles) {
    return { error: upgradeMessage("Sponsored articles through the Exchange Hub aren't included in your plan.") };
  }
  // A university's students submit on the university's allowance (checked with its plan below), not a personal plan's.
  if (!chosen && article.submittedAt === null && !student) {
    const allowance = await getSubmissionAllowance(session.user.id);
    if (!allowance.allowed) {
      return {
        error: upgradeMessage(`You've used all ${allowance.limit} article submissions your plan includes this month.`),
      };
    }
  }

  let contentText = "";
  try {
    const parsed = JSON.parse(article.content);
    contentText = extractText(parsed);
  } catch {
    contentText = article.content;
  }
  if (contentText.trim().length < 50) {
    return { error: "Article body is too short. Write at least a few sentences." };
  }
  const words = contentText.trim().split(/\s+/).length;

  // A template article keeps every required section and loses every placeholder before it is submitted (contract 13zz11).
  // The pre-submit checklist shows the same checks; this is the gate.
  if (standalone && article.template) {
    const templateDoc = await templateDocument(article.template, article.templateVersion);
    const gone = templateDoc ? missingRequiredHeadings(requiredHeadings(templateDoc), article.content) : [];
    if (gone.length) {
      return { error: `${templateDoc!.name} needs ${gone.map((h) => `“${h}”`).join(", ")} as a heading. Add it back, then submit.` };
    }
    const left = leftoverPlaceholders(contentText);
    if (left.length) {
      return { error: `Replace the template's placeholder text before submitting: ${left.slice(0, 3).join(", ")}${left.length > 3 ? " and more" : ""}.` };
    }
  }

  // Each plan gives an approved article a fixed number of magazine pages (Free: 2). A standalone article
  // never goes into the magazine, so it has no page limit.
  const pages = pagesNeeded(contentText);
  if (!standalone && pages > entitlements.maxPagesPerArticle) {
    if (chosen) {
      return {
        error: `This article runs to ${pages} magazine pages, but the ${TIER_LABEL[chosen.tier]} package allows up to ${entitlements.maxPagesPerArticle}. Choose a bigger package (Professional: up to 3 pages) or shorten it.`,
      };
    }
    return {
      error: upgradeMessage(
        `This article runs to ${pages} magazine pages, but your plan includes up to ${entitlements.maxPagesPerArticle} per article. Shorten it to submit.`,
      ),
    };
  }

  // Legal and compliance gate. The server only trusts the review it saved itself (runLegalReview), and only
  // if the article, title and destination are unchanged since then.
  if (
    !input.legal ||
    input.legal.termsAccepted !== true ||
    input.legal.termsVersion !== (await authorTermsNow()).token
  ) {
    return { error: "Please review and accept the Author Content Terms before submitting." };
  }
  const storedReview = storedLegalReview(article.aiScores);
  const reviewedHash = legalContentHash(article.title, input.destination, articleJsonToText(article.content) || article.content);
  if (!storedReview || storedReview.contentHash !== reviewedHash) {
    return { error: "Your article changed since the legal check ran. Run the check again, then submit." };
  }
  // Any issue in the legal report stops the submission until the author has fixed it and the check comes back clear.
  if (storedReview.available && blockingIssues(storedReview.checks).length > 0) {
    return {
      error:
        "Your article has legal or compliance issues to fix before it can be submitted. Edit it, then click Submit again to re-run the check.",
    };
  }

  // Lens Academic: through the author's institution (its rules, its department, its monthly allowance) or not at all.
  const academicPlan = await planAcademicSubmission(
    session.user.id,
    article,
    input.academic ? { departmentId: typeof input.academic.departmentId === "string" ? input.academic.departmentId.slice(0, 100) : null } : null,
  );
  if ("error" in academicPlan) return { error: academicPlan.error };

  const tagIds: string[] = [];
  for (const name of tagNames) {
    const tag = await prisma.tag.upsert({
      where: { name },
      update: {},
      create: { name },
    });
    tagIds.push(tag.id);
  }

  const bestCategory = chosenCategoryId ?? (await deriveCategoryFromTags(tagNames));
  const customSummary = (input.summary ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_EXCERPT_CHARS);
  // Search metadata lives in the article's aiScores JSON (no schema change). Keep an earlier value when
  // the author didn't touch it on a resubmission.
  const submittedSeo = input.seo ? cleanSeo(input.seo) : null;
  const seo =
    submittedSeo && (submittedSeo.title || submittedSeo.description || submittedSeo.keywords.length > 0)
      ? submittedSeo
      : storedSeo(article.aiScores);

  await prisma.article.update({
    where: { id: input.articleId },
    data: {
      // a university's own review comes first when its rules ask for it; Lens's checks start once it approves
      status: academicPlan.institutionReview ? "institution_review" : "in_review",
      ...academicPlan.data,
      submittedAt: article.submittedAt ?? new Date(),
      ...(chosen ? { publishTier: chosen.tier, publishFeeCents: lockedFee(chosen, article) } : {}),
      contentType: input.contentType,
      categoryId: bestCategory,
      license: input.license,
      rightsAttested: true,
      destination: input.destination,
      ...(standalone ? { language: input.language } : {}),
      summary: customSummary || `${contentText.slice(0, 140)}${contentText.length > 140 ? "…" : ""}`,
      tags: {
        deleteMany: {},
        create: tagIds.map((tagId) => ({ tagId })),
      },
      aiScores: {
        readTimeMin: Math.max(1, Math.ceil(words / 150)),
        // No quality numbers here: the editor board shows the real originality review (ArticleReview) or says
        // it hasn't run. (It used to store a random "AI score" and a fixed "0.4% plagiarism" at this point.)
        ...(seo ? { seo } : {}),
        // What was checked and what the author agreed to, kept with the article for editors and for the record.
        legalReview: storedReview,
        legalAcceptance: {
          termsVersion: input.legal.termsVersion,
          acceptedAt: new Date().toISOString(),
        },
      } as unknown as Prisma.InputJsonObject,
    },
  });

  // The same acceptance, kept for good in LegalAcceptance (NexBoard counts it when the terms are NexBoard's).
  await recordAcceptances(session.user.id, [(await authorTermsNow()).accept], "submission");

  // The originality review (Copyleaks) runs after the response, so submitting isn't held up by it. An article waiting
  // for its university's review is checked once the university approves it.
  after(async () => {
    if (academicPlan.institutionReview) await notifyInstitutionReviewers(input.articleId);
    else await startReview(input.articleId);
    if (academicPlan.institutionId) await checkQuotaAlerts(academicPlan.institutionId);
  });

  revalidatePath("/editorial");
  revalidatePath("/author-dashboard");
  revalidatePath("/institution", "layout");
  redirect("/author-dashboard");
}

/** The current user's display name + verified status, for the live preview. */
export interface MyPlanSummary {
  name: string;
  verified: boolean;
  /** The plan includes sponsored articles, so "Exchange Hub" is a valid destination. */
  canSponsor: boolean;
  /** The plan includes video and audio embedding in articles. */
  canEmbedMedia: boolean;
  /** Monthly submissions: limit is null when unlimited. */
  allowance: { limit: number | null; used: number; allowed: boolean };
  /** Lens Academic: the author's institution, when they can publish through one. */
  academic: AcademicChoice | null;
  /** Pay per publication: the packages the author can choose for this article; null when packages are off (or a student). */
  packages: PackageOption[] | null;
}

export async function getMyProfileSummary(): Promise<MyPlanSummary> {
  const session = await requireAuthorSession();
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { displayName: true, isVerified: true },
  });
  const [entitlements, allowance, student] = await Promise.all([
    getEntitlements(session.user.id),
    getSubmissionAllowance(session.user.id),
    studentMembership(session.user.id),
  ]);
  const packages = payPerArticleOn() && !student ? await packageOptionsFor(session.user.id) : null;
  return {
    name: user?.displayName ?? session.user.name ?? "Author",
    verified: user?.isVerified ?? false,
    canSponsor: entitlements.sponsoredArticles,
    // with packages, media may go in any draft: submitting checks that the chosen package includes it
    canEmbedMedia: packages ? true : entitlements.videoEmbeds,
    // Students submit on their university's allowance, so their personal plan's limit doesn't apply.
    allowance: student ? { limit: null, used: allowance.used, allowed: true } : { limit: allowance.limit, used: allowance.used, allowed: allowance.allowed },
    academic: await academicChoiceFor(session.user.id).catch(() => null),
    packages,
  };
}

/** Fetch all available tags for the tag picker. */
export async function listTags(): Promise<string[]> {
  const tags = await prisma.tag.findMany({ orderBy: { name: "asc" } });
  return tags.map((t) => t.name);
}

/** Load a draft for editing. */
export async function loadDraft(articleId: string) {
  const session = await requireAuthorSession();
  const article = await prisma.article.findUnique({
    where: { id: articleId },
    select: {
      id: true,
      title: true,
      content: true,
      contentType: true,
      status: true,
      license: true,
      destination: true,
      format: true,
      template: true,
      templateVersion: true,
      language: true,
      categoryId: true,
      authorId: true,
      aiScores: true,
      institutionId: true,
      departmentId: true,
      tags: { include: { tag: true } },
      revisions: {
        orderBy: { createdAt: "desc" },
        select: { note: true, createdAt: true },
      },
    },
  });
  if (!article) return null;
  if (article.authorId !== session.user.id) return null;
  if (article.status !== "draft" && article.status !== "changes_requested") return null;
  const templateDoc = article.template ? await templateDocument(article.template, article.templateVersion) : null;
  return {
    id: article.id,
    title: article.title,
    content: article.content,
    contentType: article.contentType,
    status: article.status,
    license: article.license,
    destination: article.destination,
    format: article.format,
    template: article.template,
    templateVersion: article.template ? (article.templateVersion ?? 1) : null,
    templateView: templateDoc ? templateViewOf(templateDoc) : null,
    language: article.language,
    categoryId: article.categoryId,
    tags: article.tags.map((t) => t.tag.name),
    seo: storedSeo(article.aiScores),
    /** Lens Academic: whether it was last submitted through the author's institution, and to which department. */
    throughInstitution: article.institutionId !== null,
    departmentId: article.departmentId,
    revisionNotes: article.revisions
      .filter((r) => r.note)
      .map((r) => r.note as string),
  };
}

/** Permanently delete a draft (or a draft sent back for changes). */
export async function deleteDraft(articleId: string): Promise<ActionResult> {
  const session = await requireAuthorSession();

  const article = await prisma.article.findUnique({
    where: { id: articleId },
    select: { authorId: true, status: true },
  });
  if (!article) return { error: "Draft not found." };
  if (article.authorId !== session.user.id) return { error: "Not your draft." };
  if (article.status !== "draft" && article.status !== "changes_requested") {
    return { error: "Only drafts can be deleted." };
  }

  await prisma.article.delete({ where: { id: articleId } });

  revalidatePath("/author-dashboard");
  return undefined;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** The legal review saved with an article, if it has the expected shape. */
function storedLegalReview(aiScores: unknown): LegalReview | null {
  if (!aiScores || typeof aiScores !== "object" || !("legalReview" in aiScores)) return null;
  const r = (aiScores as { legalReview: unknown }).legalReview as Partial<LegalReview> | null;
  if (!r || typeof r.contentHash !== "string" || !Array.isArray(r.checks) || typeof r.available !== "boolean") return null;
  return r as LegalReview;
}

/** The search metadata saved in an article's aiScores blob, if any. */
function storedSeo(aiScores: unknown): SeoMetadata | null {
  if (!aiScores || typeof aiScores !== "object" || !("seo" in aiScores)) return null;
  const seo = cleanSeo((aiScores as { seo: Record<string, unknown> }).seo ?? {});
  return seo.title || seo.description || seo.keywords.length > 0 ? seo : null;
}

function extractText(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const n = node as Record<string, unknown>;
  if (n.type === "text" && typeof n.text === "string") return n.text;
  if (Array.isArray(n.content)) {
    return n.content.map(extractText).join(" ");
  }
  return "";
}

/** AI grammar & clarity check of the draft currently in the editor. Suggestions only; nothing is saved. */
export async function checkArticleWriting(
  content: string,
): Promise<{ error: string } | { result: WritingCheckResult }> {
  const session = await requireAuthorSession();
  const suspendedError = await checkNotSuspended(session.user.id);
  if (suspendedError) return suspendedError;

  const text = articleJsonToText(content);
  if (text.split(/\s+/).filter(Boolean).length < MIN_CHECK_WORDS) {
    return { error: `Write at least ${MIN_CHECK_WORDS} words before running a writing check.` };
  }

  const slot = await takeAiSlot(session.user.id, "writing-check");
  if (!slot.ok) return { error: slot.error };

  try {
    return { result: await checkWriting(text) };
  } catch (err) {
    console.error("[checkArticleWriting]", err);
    return { error: aiErrorMessage(err, "Writing check failed. Please try again.") };
  }
}

/**
 * Pre-submit checklist for the draft as it is right now: the same rules
 * `submitForReview` enforces (so the author learns about them first), a few
 * quality checks, and one AI content review. Advisory; nothing is saved.
 */
export async function runPreSubmitChecklist(input: {
  articleId: string | null;
  title: string;
  content: string;
  excerpt: string;
  tagCount: number;
  rightsAttested: boolean;
  /** Standalone articles: the category chosen in the submit panel. */
  categoryId?: string;
  /** Pay per publication: the package picked in the submit panel. */
  tier?: string;
}): Promise<{ error: string } | { items: ChecklistItem[] }> {
  const session = await requireAuthorSession();
  const suspendedError = await checkNotSuspended(session.user.id);
  if (suspendedError) return suspendedError;
  const userId = session.user.id;

  const title = input.title.trim();
  const text = articleJsonToText(input.content);
  const words = countWords(text);
  const items: ChecklistItem[] = [];

  // Title
  if (!title) items.push({ id: "title", status: "fail", label: "Add a title" });
  else if (title.length < 10 || title.length > 100)
    items.push({
      id: "title",
      status: "warn",
      label: "Title length",
      detail: `Your title is ${title.length} characters. Between 10 and 100 reads best on cards.`,
    });
  else items.push({ id: "title", status: "pass", label: "Title is set" });

  // Body
  if (text.length < 50) items.push({ id: "body", status: "fail", label: "Article body is too short", detail: "Write at least a few sentences." });
  else if (words < 100)
    items.push({ id: "body", status: "warn", label: "Short article", detail: `${words} words. Most published articles are longer than 100.` });
  else items.push({ id: "body", status: "pass", label: `Article body (${words} words)` });

  // Leftover placeholder text
  const placeholders = findPlaceholders(`${title}\n${text}`);
  items.push(
    placeholders.length
      ? { id: "placeholders", status: "fail", label: "Leftover placeholder text", detail: `Found ${placeholders.join(", ")}. Replace or remove it.` }
      : { id: "placeholders", status: "pass", label: "No leftover placeholder text" },
  );

  // Tags, excerpt, rights
  items.push(
    input.tagCount > 0
      ? { id: "tags", status: "pass", label: `Tags selected (${input.tagCount})` }
      : { id: "tags", status: "fail", label: "Select at least one tag" },
  );
  items.push(
    input.excerpt.trim()
      ? { id: "excerpt", status: "pass", label: "Excerpt written" }
      : {
          id: "excerpt",
          status: "warn",
          label: "No excerpt",
          detail: "Cards will show the first words of your article instead. Write one, or use the AI suggestion.",
        },
  );
  items.push(
    input.rightsAttested
      ? { id: "rights", status: "pass", label: "Rights confirmation ticked" }
      : { id: "rights", status: "fail", label: "Confirm you own or are licensed for all content", detail: "Tick the box in the panel below." },
  );

  // Images
  const images = countImagesMissingAlt(input.content);
  if (images.total > 0) {
    items.push(
      images.missing > 0
        ? {
            id: "alt",
            status: "warn",
            label: `Alt text missing on ${images.missing} of ${images.total} image${images.total === 1 ? "" : "s"}`,
            detail: "Select the image, click ✎, and add alt text (the AI can suggest it).",
          }
        : { id: "alt", status: "pass", label: `All ${images.total} image${images.total === 1 ? " has" : "s have"} alt text` },
    );
  }

  // Account + plan rules (same checks submitForReview applies)
  const { eligible, missing } = await isEligibleToSubmit(userId);
  items.push(
    eligible
      ? { id: "verified", status: "pass", label: "Profile is verified for submitting" }
      : { id: "verified", status: "fail", label: "Get verified before submitting", detail: `Complete your profile: ${missing.join(", ")}.` },
  );

  // Pay per publication: the chosen package sets this article's limits (students publish through their university).
  const student = Boolean(await studentMembership(userId));
  const packages = payPerArticleOn() && !student ? await packageOptionsFor(userId) : null;
  const picked = packages ? choosePackage(packages, input.tier) : null;
  if (picked && !picked.ok) items.push({ id: "package", status: "fail", label: "Choose a publishing package", detail: picked.error });
  const limitOf = picked?.ok ? `the ${TIER_LABEL[picked.option.tier]} package` : "your plan";
  const entitlements = picked?.ok ? tierEntitlements(picked.option.tier) : await getEntitlements(userId);
  const saved = input.articleId
    ? await prisma.article.findFirst({ where: { id: input.articleId, authorId: userId }, select: { format: true, template: true, templateVersion: true } })
    : null;
  if (saved?.format === "standalone") {
    // A standalone article has its own page and never enters the magazine: no page limit, but a category.
    items.push({ id: "pages", status: "pass", label: "Standalone article: no magazine page limit" });
    // The template's required blocks: their headings must still be in the body (contract 13zz11).
    const templateDoc = saved.template ? await templateDocument(saved.template, saved.templateVersion) : null;
    const required = templateDoc ? requiredHeadings(templateDoc) : [];
    if (required.length) {
      const gone = missingRequiredHeadings(required, input.content);
      items.push(
        gone.length
          ? {
              id: "template-sections",
              status: "fail",
              label: `Missing template section${gone.length === 1 ? "" : "s"}`,
              detail: `${templateDoc!.name} needs ${gone.map((h) => `“${h}”`).join(", ")} as a heading. Add it back.`,
            }
          : { id: "template-sections", status: "pass", label: `All ${templateDoc!.name} sections are present` },
      );
    }
    const category = input.categoryId
      ? await prisma.category.findUnique({ where: { id: input.categoryId }, select: { name: true } })
      : null;
    items.push(
      category
        ? { id: "category", status: "pass", label: `Category: ${category.name}` }
        : { id: "category", status: "fail", label: "Choose a category", detail: "Pick the category your article belongs to in the panel below." },
    );
  } else {
    const pages = pagesNeeded(text);
    items.push(
      pages > entitlements.maxPagesPerArticle
        ? {
            id: "pages",
            status: "fail",
            label: `Too long for ${limitOf}`,
            detail: `Runs to ${pages} magazine pages; ${limitOf} includes up to ${entitlements.maxPagesPerArticle}. Shorten it${packages ? " or choose a bigger package" : " or upgrade"}.`,
          }
        : { id: "pages", status: "pass", label: `Fits ${limitOf} (${pages} of ${entitlements.maxPagesPerArticle} magazine pages)` },
    );
  }
  if (articleHasVideoOrAudio(input.content) && !entitlements.videoEmbeds) {
    items.push({
      id: "media",
      status: "fail",
      label: `Video or audio isn't in ${limitOf}`,
      detail: packages ? "Choose Creator or Professional, or remove the video or audio clips." : "Remove the video or audio clips, or upgrade, to submit.",
    });
  }

  let alreadySubmitted = false;
  if (input.articleId) {
    const article = await prisma.article.findUnique({
      where: { id: input.articleId },
      select: { authorId: true, submittedAt: true },
    });
    alreadySubmitted = Boolean(article && article.authorId === userId && article.submittedAt !== null);
  }
  if (!alreadySubmitted && !student && !packages) {
    const allowance = await getSubmissionAllowance(userId);
    if (!allowance.allowed) {
      items.push({
        id: "allowance",
        status: "fail",
        label: "Monthly submissions used up",
        detail: `Your plan includes ${allowance.limit} per month. They reset on the 1st.`,
      });
    }
  }

  // AI content review
  if (words < 20) {
    items.push({ id: "ai-review", status: "warn", label: "AI content review skipped", detail: "Write at least 20 words first." });
  } else {
    const slot = await takeAiSlot(userId, "presubmit-review");
    if (!slot.ok) {
      items.push({ id: "ai-review", status: "warn", label: "AI content review skipped", detail: slot.error });
    } else {
      try {
        const concerns = await reviewContent(text, title);
        items.push(
          concerns.length === 0
            ? { id: "ai-review", status: "pass", label: "AI content review: no concerns found" }
            : {
                id: "ai-review",
                status: "warn",
                label: `AI content review: ${concerns.length} thing${concerns.length === 1 ? "" : "s"} to check`,
                detail: "An editor will review your article too. Fix anything that is a genuine problem.",
                notes: concerns.map((c) => `${c.category}${c.quote ? ` — “${c.quote}”` : ""}: ${c.reason}`),
              },
        );
      } catch (err) {
        console.error("[runPreSubmitChecklist] AI review failed", err);
        items.push({ id: "ai-review", status: "warn", label: "AI content review couldn't run", detail: "Try again in a moment." });
      }
    }
  }

  return { items };
}

/**
 * The legal and compliance check shown before an article is submitted. It reviews the SAVED draft (the page
 * saves first), and stores its result with the article, so what the submit gate and the editors see is this
 * server-side result and never something the browser sent.
 */
export async function runLegalReview(input: {
  articleId: string;
  destination: ArticleDestination;
}): Promise<{ error: string } | { review: LegalReview; termsVersion: string; terms: { title: string | null; html: string } | null }> {
  const session = await requireAuthorSession();
  const suspendedError = await checkNotSuspended(session.user.id);
  if (suspendedError) return suspendedError;

  if (input.destination !== "main_app" && input.destination !== "exchange_hub") {
    return { error: "Choose where this article should go once approved." };
  }

  const article = await prisma.article.findUnique({
    where: { id: String(input.articleId) },
    select: { authorId: true, status: true, title: true, content: true, aiScores: true },
  });
  if (!article || article.authorId !== session.user.id) return { error: "Article not found." };
  if (article.status !== "draft" && article.status !== "changes_requested") {
    return { error: "This article can't be submitted in its current state." };
  }
  if (!article.title.trim()) return { error: "Please add a title before submitting." };

  const text = articleJsonToText(article.content) || article.content;
  if (text.split(/\s+/).filter(Boolean).length < MIN_CHECK_WORDS) {
    return { error: `Write at least ${MIN_CHECK_WORDS} words before submitting.` };
  }

  const slot = await takeAiSlot(session.user.id, "legal");
  if (!slot.ok) return { error: slot.error };

  const author = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { displayName: true },
  });
  const review = await reviewLegal({
    title: article.title,
    text,
    destination: input.destination,
    authorName: author?.displayName ?? "Author",
  });

  const base =
    article.aiScores && typeof article.aiScores === "object" && !Array.isArray(article.aiScores)
      ? (article.aiScores as Record<string, unknown>)
      : {};
  await prisma.article.update({
    where: { id: input.articleId },
    data: { aiScores: { ...base, legalReview: review } as unknown as Prisma.InputJsonObject },
  });

  const terms = await authorTermsNow();
  return { review, termsVersion: terms.token, terms: terms.html ? { title: terms.title, html: terms.html } : null };
}

/** AI search title, description and keywords for the draft in the editor. Suggestions only; nothing is saved. */
export async function suggestArticleSeo(
  content: string,
  title: string,
  excerpt: string,
): Promise<{ error: string } | { result: SeoMetadata }> {
  const session = await requireAuthorSession();
  const suspendedError = await checkNotSuspended(session.user.id);
  if (suspendedError) return suspendedError;

  const text = articleJsonToText(content);
  if (text.split(/\s+/).filter(Boolean).length < MIN_CHECK_WORDS) {
    return { error: `Write at least ${MIN_CHECK_WORDS} words before asking for search metadata.` };
  }

  const slot = await takeAiSlot(session.user.id, "seo");
  if (!slot.ok) return { error: slot.error };

  try {
    return { result: await suggestSeo(text, title.slice(0, 300), excerpt.slice(0, 400)) };
  } catch (err) {
    console.error("[suggestArticleSeo]", err);
    return { error: aiErrorMessage(err, "Suggestions failed. Please try again.") };
  }
}

/**
 * Layout hints for the draft in the editor: pull quotes, section headings and
 * structure notes from the AI, plus where the magazine's page breaks fall and
 * how that compares with the plan's page limit. Suggestions only; nothing is saved.
 */
export async function getLayoutHints(
  content: string,
  title: string,
): Promise<{ error: string } | { hints: LayoutHints; pages: PageBreakdown; maxPages: number }> {
  const session = await requireAuthorSession();
  const suspendedError = await checkNotSuspended(session.user.id);
  if (suspendedError) return suspendedError;

  // The page readout counts everything the magazine page prints, quotes included; the AI reviews
  // the article without its pull quotes, so it doesn't flag them as repeated text.
  const text = articleJsonToText(content);
  const reviewText = articleJsonToText(content, { skipBlockquotes: true });
  const words = reviewText.split(/\s+/).filter(Boolean).length;
  if (words < MIN_CHECK_WORDS) {
    return { error: `Write at least ${MIN_CHECK_WORDS} words before asking for layout hints.` };
  }

  const slot = await takeAiSlot(session.user.id, "layout");
  if (!slot.ok) return { error: slot.error };

  try {
    const [hints, entitlements] = await Promise.all([
      suggestLayout(reviewText, title.slice(0, 300), words),
      getEntitlements(session.user.id),
    ]);
    return { hints, pages: pageBreakdown(text), maxPages: entitlements.maxPagesPerArticle };
  } catch (err) {
    console.error("[getLayoutHints]", err);
    return { error: aiErrorMessage(err, "Layout hints failed. Please try again.") };
  }
}

/** AI rewrite of the passage selected in the editor. Returns the proposal only; the author applies it. */
export async function rewriteSelectedText(
  text: string,
  action: string,
  instruction?: string,
): Promise<{ error: string } | { text: string }> {
  const session = await requireAuthorSession();
  const suspendedError = await checkNotSuspended(session.user.id);
  if (suspendedError) return suspendedError;

  if (!isRewriteAction(action)) return { error: "Choose a rewrite option." };
  const wanted = String(instruction ?? "").replace(/\s+/g, " ").trim();
  if (action === "custom" && wanted.length < MIN_INSTRUCTION_CHARS) {
    return { error: "Type what you want the AI to change, in a few words." };
  }
  if (wanted.length > MAX_INSTRUCTION_CHARS) {
    return { error: `Keep your instruction under ${MAX_INSTRUCTION_CHARS} characters.` };
  }
  const passage = String(text ?? "").trim();
  if (passage.split(/\s+/).filter(Boolean).length < 3) return { error: "Select a few more words to rewrite." };
  if (passage.length > MAX_REWRITE_CHARS) {
    return { error: `That selection is too long to rewrite at once. Select up to about ${Math.round(MAX_REWRITE_CHARS / 6)} words.` };
  }

  // Rewriting is iterative (try, tweak, try again), so allow a quicker cadence than the other tools.
  const slot = await takeAiSlot(session.user.id, "rewrite", { dailyLimit: 100, cooldownMs: 1_500 });
  if (!slot.ok) return { error: slot.error };

  try {
    return { text: await rewriteText(passage, action, wanted) };
  } catch (err) {
    console.error("[rewriteSelectedText]", err);
    return { error: aiErrorMessage(err, "Rewrite failed. Please try again.") };
  }
}

/** AI alt text + caption for an image uploaded into the article. Suggestions only; nothing is saved. */
export async function suggestMediaText(
  src: string,
  articleTitle: string,
): Promise<{ error: string } | { result: ImageTextResult }> {
  const session = await requireAuthorSession();
  const suspendedError = await checkNotSuspended(session.user.id);
  if (suspendedError) return suspendedError;

  const slot = await takeAiSlot(session.user.id, "image-text");
  if (!slot.ok) return { error: slot.error };

  try {
    return { result: await suggestImageText(String(src), articleTitle.slice(0, 300)) };
  } catch (err) {
    console.error("[suggestMediaText]", err);
    return { error: aiErrorMessage(err, "Suggestions failed. Please try again.") };
  }
}

/** AI tag + content-type suggestions for the draft in the editor. Suggestions only; nothing is saved. */
export async function suggestArticleTags(
  content: string,
  title: string,
): Promise<{ error: string } | { result: TagSuggestionResult }> {
  const session = await requireAuthorSession();
  const suspendedError = await checkNotSuspended(session.user.id);
  if (suspendedError) return suspendedError;

  const text = articleJsonToText(content);
  if (text.split(/\s+/).filter(Boolean).length < MIN_CHECK_WORDS) {
    return { error: `Write at least ${MIN_CHECK_WORDS} words before asking for tag ideas.` };
  }

  const slot = await takeAiSlot(session.user.id, "tags");
  if (!slot.ok) return { error: slot.error };

  try {
    return { result: await suggestTags(text, title.slice(0, 300), await listTags(), await categoryNames()) };
  } catch (err) {
    console.error("[suggestArticleTags]", err);
    return { error: aiErrorMessage(err, "Suggestions failed. Please try again.") };
  }
}

/** AI title options + an excerpt for the draft in the editor. Suggestions only; nothing is saved. */
export async function suggestArticleTitleAndExcerpt(
  content: string,
  currentTitle: string,
): Promise<{ error: string } | { result: TitleExcerptResult }> {
  const session = await requireAuthorSession();
  const suspendedError = await checkNotSuspended(session.user.id);
  if (suspendedError) return suspendedError;

  const text = articleJsonToText(content);
  if (text.split(/\s+/).filter(Boolean).length < MIN_CHECK_WORDS) {
    return { error: `Write at least ${MIN_CHECK_WORDS} words before asking for title and excerpt ideas.` };
  }

  const slot = await takeAiSlot(session.user.id, "title-excerpt");
  if (!slot.ok) return { error: slot.error };

  try {
    return { result: await suggestTitleAndExcerpt(text, currentTitle.slice(0, 300)) };
  } catch (err) {
    console.error("[suggestArticleTitleAndExcerpt]", err);
    return { error: aiErrorMessage(err, "Suggestions failed. Please try again.") };
  }
}

/** Pay per publication: how many magazine pages the draft runs to and whether it has video or audio, to suggest a package. */
export async function measureArticle(content: string): Promise<{ pages: number; hasMedia: boolean }> {
  await requireAuthorSession();
  return { pages: pagesNeeded(articleJsonToText(content)), hasMedia: articleHasVideoOrAudio(content) };
}
