import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { categoryKeywordMap, parseNewCategory } from "@/lib/categoryRules";
import { badRequest, logCall, nexboardGet, okJson } from "@/lib/nexboardApi";
import { nexboardDenied } from "@/lib/nexboardReview";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** Every Lens category, for MYHitch NexBoard to confirm a category it added is live (NexBoard plan 13zq). */
export async function GET(request: Request) {
  return nexboardGet(request, "categories", async () => {
    const [rows, keywords] = await Promise.all([prisma.category.findMany({ select: { name: true, slug: true }, orderBy: { name: "asc" } }), categoryKeywordMap()]);
    return okJson("categories_v1", rows.map((c) => ({ ...c, keywords: keywords[c.name] ?? [] })), { platform: "lens" });
  });
}

/**
 * Adds a category MYHitch NexBoard approved: { "name": "Sport", "keywords": ["sport", "football", "afl"], "source": "nexboard" }.
 * The keywords file new articles under it by their tags, alongside Lens's own lists. 201 when created; 409 when a category of that name
 * or slug is already there (NexBoard then checks the list and treats it as live). Same key as every NexBoard route.
 */
export async function POST(request: Request) {
  const startedAt = Date.now();
  const done = (res: NextResponse) => {
    res.headers.set("cache-control", "no-store");
    logCall("categories (add)", res.status, startedAt, request);
    return res;
  };
  const denied = nexboardDenied(request);
  if (denied) return done(denied);
  const body = await request.json().catch(() => null);
  const parsed = parseNewCategory(body);
  if (!parsed.ok) return done(badRequest(parsed.error));
  const { name, slug, keywords } = parsed.value;
  try {
    const existing = await prisma.category.findFirst({ where: { OR: [{ name: { equals: name, mode: "insensitive" } }, { slug }] }, select: { name: true, slug: true } });
    if (existing) return done(NextResponse.json({ error: "Lens has this category already.", data: existing }, { status: 409 }));
    const created = await prisma.category.create({
      data: { name, slug, desc: `Articles about ${name.toLowerCase()}. Added from MYHitch NexBoard.`, nexboard: { create: { keywords } } },
      select: { name: true, slug: true },
    });
    const res = okJson("category_added_v1", { ...created, keywords }, { platform: "lens" });
    return done(new NextResponse(res.body, { status: 201, headers: res.headers }));
  } catch (e) {
    // two calls at once: the unique name or slug stops the second
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return done(NextResponse.json({ error: "Lens has this category already." }, { status: 409 }));
    console.error("NexBoard categories (add) failed", e);
    return done(NextResponse.json({ error: "Lens could not add the category just now." }, { status: 500 }));
  }
}
