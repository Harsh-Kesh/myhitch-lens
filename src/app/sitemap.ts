import type { MetadataRoute } from "next";

import { prisma } from "@/lib/prisma";
import { noIndex, siteUrl } from "@/lib/siteUrl";

// Built per request (and cached by the CDN), so a build never needs the database.
export const dynamic = "force-dynamic";

const STATIC_PAGES: { path: string; priority: number }[] = [
  { path: "", priority: 1 },
  { path: "/about", priority: 0.6 },
  { path: "/features", priority: 0.6 },
  { path: "/functions", priority: 0.5 },
  { path: "/workflow", priority: 0.5 },
  { path: "/pricing", priority: 0.7 },
  { path: "/academic", priority: 0.7 },
  { path: "/business", priority: 0.7 },
  { path: "/contact", priority: 0.4 },
];

/**
 * sitemap.xml: the public pages, institution profiles and public student portfolios. Articles and Explore need a
 * signed-in reader (auth.config.ts), so they are not listed.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (noIndex()) return [];
  const base = siteUrl();
  const entries: MetadataRoute.Sitemap = STATIC_PAGES.map((p) => ({ url: `${base}${p.path}`, priority: p.priority, changeFrequency: "weekly" }));
  try {
    const [institutions, portfolios] = await Promise.all([
      prisma.institution.findMany({ where: { status: { in: ["active", "suspended"] } }, select: { slug: true, updatedAt: true }, take: 5000 }),
      prisma.profile.findMany({ where: { portfolioPublic: true, user: { deletedAt: null } }, select: { updatedAt: true, user: { select: { username: true } } }, take: 5000 }),
    ]);
    for (const i of institutions) entries.push({ url: `${base}/institutions/${encodeURIComponent(i.slug)}`, lastModified: i.updatedAt, changeFrequency: "weekly", priority: 0.5 });
    for (const p of portfolios) entries.push({ url: `${base}/students/${encodeURIComponent(p.user.username)}`, lastModified: p.updatedAt, changeFrequency: "monthly", priority: 0.3 });
  } catch (e) {
    // The database is unreachable: the static pages are still worth listing.
    console.error("[sitemap] could not list institutions and portfolios", e instanceof Error ? e.message : e);
  }
  return entries;
}
