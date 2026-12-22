"use server";

import { auth } from "@/auth";
import { aiErrorMessage, takeAiSlot } from "@/lib/aiClient";
import { isSuspended } from "@/lib/authGuards";
import { studioAccess } from "@/lib/businessMagazine";
import {
  BRIEF_LIMITS,
  checkPageBeforeSending,
  draftPageCopy,
  MIN_ABOUT_WORDS,
  PAGE_TONES,
  translatePageText,
  type PageConcern,
  type PageTone,
} from "@/lib/businessPageAi";
import type { PageCopy } from "@/lib/businessPageDraft";
import { suggestImageText, type ImageTextResult } from "@/lib/imageText";
import { isRewriteAction, MAX_INSTRUCTION_CHARS, MAX_REWRITE_CHARS, MIN_INSTRUCTION_CHARS, rewriteText } from "@/lib/rewrite";
import { generateSocialPosts, type SocialPosts } from "@/lib/socialPosts";
import { checkWriting, MIN_CHECK_WORDS, type WritingCheckResult } from "@/lib/writingCheck";

/**
 * The Magazine Page Studio's AI tools, for the people who can edit the company's page (the owner, and team members
 * the owner gave the magazine page) while the company is on Lens Business. They use the same Anthropic account and
 * the same per-person daily limits as the authors' AI tools. Every result is a suggestion: nothing is saved here.
 */

type Fail = { error: string };

async function editor(): Promise<{ userId: string; orgName: string } | Fail> {
  const session = await auth();
  if (!session?.user) return { error: "Please sign in again." };
  if (session.user.role === "editor" || session.user.role === "admin") return { error: "Lens staff accounts don't have a company page." };
  if (await isSuspended(session.user.id)) return { error: "Your account is suspended." };
  const access = await studioAccess(session.user.id);
  if (!access) return { error: "You're not part of a company." };
  if (!access.onBusiness) return { error: "The AI tools for your magazine page are part of Lens Business." };
  if (!access.canEdit) return { error: "Your company's owner hasn't given you the magazine page." };
  return { userId: session.user.id, orgName: access.orgName };
}

/** One use of a studio AI tool, kept apart from the same tool in the article editor. */
async function slot(userId: string, feature: string, opts?: { dailyLimit?: number; cooldownMs?: number }): Promise<Fail | null> {
  const taken = await takeAiSlot(userId, `business-${feature}`, opts);
  return taken.ok ? null : { error: taken.error };
}

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** Write a whole page from the company's brief. */
export async function aiWritePage(input: { about?: unknown; audience?: unknown; goal?: unknown; facts?: unknown; tone?: unknown }): Promise<Fail | { copy: PageCopy }> {
  const who = await editor();
  if ("error" in who) return who;
  const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
  const about = text(input.about, BRIEF_LIMITS.about);
  if (words(about) < MIN_ABOUT_WORDS) return { error: `Tell the AI a little more about your company (at least ${MIN_ABOUT_WORDS} words).` };
  const tone: PageTone = (PAGE_TONES as readonly string[]).includes(String(input.tone)) ? (input.tone as PageTone) : "professional";
  const limited = await slot(who.userId, "write-page", { dailyLimit: 15 });
  if (limited) return limited;
  try {
    const copy = await draftPageCopy(who.orgName, {
      about,
      audience: text(input.audience, BRIEF_LIMITS.audience),
      goal: text(input.goal, BRIEF_LIMITS.goal),
      facts: text(input.facts, BRIEF_LIMITS.facts),
      tone,
    });
    return { copy };
  } catch (err) {
    console.error("[aiWritePage]", err);
    return { error: aiErrorMessage(err, "The AI couldn't write your page. Please try again.", "business-ai") };
  }
}

/** Rewrite the words in one field (or the part of it the person selected). */
export async function aiRewrite(text: unknown, action: unknown, instruction?: unknown): Promise<Fail | { text: string }> {
  const who = await editor();
  if ("error" in who) return who;
  if (!isRewriteAction(action)) return { error: "Choose a rewrite option." };
  const wanted = String(instruction ?? "").replace(/\s+/g, " ").trim();
  if (action === "custom" && wanted.length < MIN_INSTRUCTION_CHARS) return { error: "Type what you want the AI to change, in a few words." };
  if (wanted.length > MAX_INSTRUCTION_CHARS) return { error: `Keep your instruction under ${MAX_INSTRUCTION_CHARS} characters.` };
  const passage = String(text ?? "").trim();
  if (words(passage) < 3) return { error: "Write a few more words first (at least 3)." };
  if (passage.length > MAX_REWRITE_CHARS) return { error: "That's too long to rewrite at once. Select part of it first." };
  const limited = await slot(who.userId, "rewrite", { dailyLimit: 100, cooldownMs: 1_500 });
  if (limited) return limited;
  try {
    return { text: await rewriteText(passage, action, wanted) };
  } catch (err) {
    console.error("[aiRewrite]", err);
    return { error: aiErrorMessage(err, "Rewrite failed. Please try again.", "business-ai") };
  }
}

/** Grammar, spelling and clarity across the company's pages. */
export async function aiCheckWriting(text: unknown): Promise<Fail | { result: WritingCheckResult }> {
  const who = await editor();
  if ("error" in who) return who;
  const body = String(text ?? "").trim();
  if (words(body) < MIN_CHECK_WORDS) return { error: `Your pages need at least ${MIN_CHECK_WORDS} words for a writing check.` };
  const limited = await slot(who.userId, "writing-check");
  if (limited) return limited;
  try {
    return { result: await checkWriting(body, { companyPage: true }) };
  } catch (err) {
    console.error("[aiCheckWriting]", err);
    return { error: aiErrorMessage(err, "Writing check failed. Please try again.", "business-ai") };
  }
}

/** A heads-up before sending: claims, placeholder words and other things MYHitch's editors would stop on. */
export async function aiCheckPage(text: unknown): Promise<Fail | { summary: string; concerns: PageConcern[] }> {
  const who = await editor();
  if ("error" in who) return who;
  const limited = await slot(who.userId, "page-check");
  if (limited) return limited;
  try {
    return await checkPageBeforeSending(who.orgName, String(text ?? ""));
  } catch (err) {
    console.error("[aiCheckPage]", err);
    return { error: aiErrorMessage(err, "The check failed. Please try again.", "business-ai") };
  }
}

/** Translate the words of one page; the studio puts them in a copy of the page or in its place. */
export async function aiTranslatePage(items: unknown, language: unknown): Promise<Fail | { texts: Record<string, string> }> {
  const who = await editor();
  if ("error" in who) return who;
  const list = (Array.isArray(items) ? items : [])
    .slice(0, 200)
    .map((i) => ({ key: String((i as { key?: unknown })?.key ?? "").slice(0, 80), text: String((i as { text?: unknown })?.text ?? "").slice(0, 2000) }))
    .filter((i) => i.key && i.text.trim());
  if (!list.length) return { error: "This page has no words to translate yet." };
  const limited = await slot(who.userId, "translate", { dailyLimit: 15 });
  if (limited) return limited;
  try {
    return { texts: await translatePageText(list, String(language ?? "")) };
  } catch (err) {
    console.error("[aiTranslatePage]", err);
    return { error: aiErrorMessage(err, "Translation failed. Please try again.", "business-ai") };
  }
}

/** A description (for screen readers) and a caption for an image uploaded to the page. */
export async function aiImageText(src: unknown): Promise<Fail | { result: ImageTextResult }> {
  const who = await editor();
  if ("error" in who) return who;
  if (typeof src !== "string" || !src) return { error: "Upload an image first." };
  const limited = await slot(who.userId, "image-text");
  if (limited) return limited;
  try {
    return { result: await suggestImageText(src, who.orgName) };
  } catch (err) {
    console.error("[aiImageText]", err);
    return { error: aiErrorMessage(err, "Suggestions failed. Please try again.", "business-ai") };
  }
}

/** Posts to share the company's magazine page on LinkedIn, Facebook, Instagram and X. */
export async function aiSocialPosts(title: unknown, intro: unknown, text: unknown): Promise<Fail | { posts: SocialPosts }> {
  const who = await editor();
  if ("error" in who) return who;
  const body = String(text ?? "").trim().slice(0, 20_000);
  if (words(body) < 20) return { error: "Your pages need a few more words before the AI can write posts about them." };
  const limited = await slot(who.userId, "social", { dailyLimit: 15 });
  if (limited) return limited;
  try {
    const heading = String(title ?? "").trim().slice(0, 200) || who.orgName;
    return { posts: await generateSocialPosts(`${heading} (${who.orgName})`, String(intro ?? "").slice(0, 400), body, { company: true }) };
  } catch (err) {
    console.error("[aiSocialPosts]", err);
    return { error: aiErrorMessage(err, "The AI couldn't write posts. Please try again.", "business-ai") };
  }
}
