import "server-only";

import { CATEGORIES } from "@/data/categories";
import { bestCategory, categoryKeywordMap } from "@/lib/categoryRules";
import { prisma } from "@/lib/prisma";

/**
 * Article categories and types, shared by the website's submit page and the
 * MYHitch app's company composer (through the hub).
 */

/**
 * The category an article's tags point to (the website picks it this way on submit): Lens's keyword lists plus
 * categories added by MYHitch NexBoard (src/lib/categoryRules.ts).
 */
export async function deriveCategoryFromTags(tagNames: string[]): Promise<string> {
  const bestName = bestCategory(tagNames, await categoryKeywordMap());
  const category = await prisma.category.findFirst({ where: { name: bestName } });
  if (category) return category.id;
  const fallback = await prisma.category.findFirst();
  return fallback!.id;
}

/** Lens's categories as stored, in the platform's own order (src/data/categories.ts). */
export async function listCategories(): Promise<{ id: string; slug: string; name: string; desc: string }[]> {
  const rows = await prisma.category.findMany({ select: { id: true, slug: true, name: true, desc: true } });
  const order = (slug: string) => {
    const i = CATEGORIES.findIndex((c) => c.slug === slug);
    return i === -1 ? CATEGORIES.length : i;
  };
  return rows.sort((a, b) => order(a.slug) - order(b.slug) || a.name.localeCompare(b.name));
}

/** A category by its slug (or, failing that, its name), or null. */
export async function findCategory(value: string): Promise<{ id: string } | null> {
  const v = value.trim();
  if (!v || v.length > 80) return null;
  return prisma.category.findFirst({
    where: { OR: [{ slug: v.toLowerCase() }, { name: { equals: v, mode: "insensitive" } }] },
    select: { id: true },
  });
}
