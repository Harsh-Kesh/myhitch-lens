import "server-only";
import { prisma } from "@/lib/prisma";

/**
 * Which category an article gets from its tags. The keyword lists of Lens's own categories, plus the keywords of categories MYHitch
 * NexBoard has added (NexboardCategory: NexBoard's Writer intelligence proposes a category when writers outside Lens publish on a topic
 * no category fits, and its owner approves it). Moved here from the submit action so the API that adds categories uses the same rule.
 */
export const TAG_CATEGORY_MAP: Record<string, string[]> = {
  "AI": ["artificial intelligence", "machine learning", "deep learning", "nlp", "llm", "neural network", "generative ai", "computer vision", "ai"],
  "Supply Chain": ["supply chain", "logistics", "warehousing", "fleet", "shipping", "freight", "procurement", "inventory"],
  "Technology": ["software", "hardware", "cloud", "devops", "cybersecurity", "blockchain", "iot", "api", "technology"],
  "Business": ["business", "strategy", "management", "startup", "entrepreneurship", "marketing", "leadership"],
  "Finance": ["finance", "fintech", "banking", "investment", "cryptocurrency", "trading", "economics"],
  "Healthcare": ["healthcare", "medical", "biotech", "pharma", "clinical", "telemedicine", "health"],
  "Education": ["education", "e-learning", "academic", "university", "training", "teaching"],
  "Travel": ["travel", "aviation", "tourism", "hospitality", "saf", "sustainable aviation"],
  "Lifestyle": ["lifestyle", "wellness", "remote work", "culture", "design", "creative"],
  "Research": ["research", "scientific", "laboratory", "academic paper", "methodology"],
  "Community": ["community", "governance", "discussion", "panel", "contributor"],
};

/** The category whose keywords the tags match most; ties keep the first; no match falls back to Research (as before). */
export function bestCategory(tagNames: string[], map: Record<string, string[]>, fallback = "Research"): string {
  const lower = tagNames.map((t) => t.toLowerCase());
  let best = fallback;
  let bestScore = 0;
  for (const [name, keywords] of Object.entries(map)) {
    let score = 0;
    for (const tag of lower) for (const k of keywords) if (tag.includes(k) || k.includes(tag)) score++;
    if (score > bestScore) {
      bestScore = score;
      best = name;
    }
  }
  return best;
}

/** Lens's keyword lists plus NexBoard's categories. Without the NexboardCategory table (migration not run yet) Lens's own lists alone. */
export async function categoryKeywordMap(): Promise<Record<string, string[]>> {
  try {
    const added = await prisma.nexboardCategory.findMany({ select: { keywords: true, category: { select: { name: true } } } });
    const map = { ...TAG_CATEGORY_MAP };
    for (const a of added) if (!map[a.category.name]) map[a.category.name] = a.keywords;
    return map;
  } catch {
    return TAG_CATEGORY_MAP;
  }
}

/** Every category name, Lens's order first (for the AI tag suggestions). */
export async function categoryNames(): Promise<string[]> {
  const map = await categoryKeywordMap();
  return Object.keys(map);
}

export type NewCategory = { name: string; slug: string; keywords: string[] };

/**
 * A category NexBoard asks Lens to add: `name` 2 to 40 characters of letters, digits, spaces, "&", "-" or "'"; `keywords` up to 30, each up
 * to 40 characters (lower-cased, repeats removed). The name itself is always a keyword, so its own tag files articles under it.
 */
export function parseNewCategory(body: unknown): { ok: true; value: NewCategory } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as { name?: unknown; keywords?: unknown };
  const name = typeof b.name === "string" ? b.name.replace(/\s+/g, " ").trim() : "";
  if (name.length < 2 || name.length > 40 || !/^[\p{L}\p{N} &'-]+$/u.test(name)) return { ok: false, error: "name must be 2 to 40 letters, digits, spaces, &, - or '." };
  if (b.keywords !== undefined && !Array.isArray(b.keywords)) return { ok: false, error: "keywords must be a list of words." };
  const raw = [name, ...((b.keywords as unknown[] | undefined) ?? [])];
  if (raw.length > 31) return { ok: false, error: "keywords takes at most 30 words." };
  const keywords = [...new Set(raw.filter((k): k is string => typeof k === "string").map((k) => k.replace(/\s+/g, " ").trim().toLowerCase()).filter((k) => k.length >= 2 && k.length <= 40))];
  const slug = name.toLowerCase().replace(/&/g, " and ").replace(/['’]/g, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
  return slug ? { ok: true, value: { name, slug, keywords } } : { ok: false, error: "name must contain letters or digits." };
}
