import "server-only";

import Anthropic from "@anthropic-ai/sdk";

import { prisma } from "@/lib/prisma";

/**
 * Shared setup for the author-facing AI helpers (writing check, title/excerpt…).
 * Everything runs on the cheapest model (Haiku 5.5); move a single feature to a
 * bigger model only if its output proves too weak.
 */
export const AI_MODEL = "claude-haiku-5-5";

let client: Anthropic | null = null;

export function getAiClient(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error("AI writing tools are not configured.");
  }
  client ??= new Anthropic();
  return client;
}

/** Per-author, per-feature cap so a runaway client can't burn the API budget. */
const DAILY_LIMIT = 30;
const COOLDOWN_MS = 5_000;

/**
 * Author AI uses are logged in AiUseLog with this prefix on the feature, which keeps them apart from the Research
 * Studio's monthly allowance (that counts only its own features).
 */
export const AUTHOR_AI_PREFIX = "author:";

/**
 * Take one use of an author AI feature, or refuse: a few seconds between uses, and a daily cap per feature. Kept in
 * the database, so it holds across restarts, deploys and server instances.
 */
export async function takeAiSlot(
  userId: string,
  feature: string,
  opts: { dailyLimit?: number; cooldownMs?: number } = {},
): Promise<{ ok: true } | { ok: false; error: string }> {
  const dailyLimit = opts.dailyLimit ?? DAILY_LIMIT;
  const cooldownMs = opts.cooldownMs ?? COOLDOWN_MS;
  const key = `${AUTHOR_AI_PREFIX}${feature}`;
  const now = Date.now();
  const dayStart = new Date(new Date(now).toISOString().slice(0, 10) + "T00:00:00Z");
  const [last, today] = await Promise.all([
    prisma.aiUseLog.findFirst({ where: { userId, feature: key }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    prisma.aiUseLog.count({ where: { userId, feature: key, createdAt: { gte: dayStart } } }),
  ]);
  if (last && now - last.createdAt.getTime() < cooldownMs) {
    return { ok: false, error: "Please wait a few seconds before trying again." };
  }
  if (today >= dailyLimit) {
    return { ok: false, error: `You've used all ${dailyLimit} AI suggestions for this feature today. Try again tomorrow.` };
  }
  await prisma.aiUseLog.create({ data: { userId, feature: key } });
  return { ok: true };
}

/**
 * What to tell a user when an AI helper fails. Our own messages (for example "the article is too short") are shown
 * as they are. The AI provider's errors (an invalid key, a rate limit, an outage) are logged for us and replaced
 * with a plain message, since they can describe our configuration.
 */
export function aiErrorMessage(error: unknown, fallback: string, context = "ai"): string {
  if (error instanceof Anthropic.APIError) {
    console.error(`[${context}] AI call failed`, { status: error.status ?? null, type: error.name });
    if (error.status === 429 || error.status === 529) return "The AI assistant is busy right now. Please try again in a minute.";
    return "The AI assistant isn't available right now. Please try again later.";
  }
  if (error instanceof Error && error.message === "AI writing tools are not configured.") return "AI tools aren't available right now.";
  return error instanceof Error && error.message ? error.message : fallback;
}
