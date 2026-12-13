import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { docOfView, metaOfView, paperDocumentHtml, wordDocument } from "@/lib/research/document";
import { loadPaper } from "@/lib/research/papers";
import { PAPER_CSS } from "@/lib/research/render";

/** The paper as a Word-openable document (.doc), with its title page. Equations come out as LaTeX text. */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const view = await loadPaper(session.user.id, id);
  if (!view) return NextResponse.json({ error: "Paper not found." }, { status: 404 });
  const body = paperDocumentHtml(docOfView(view), metaOfView(view), { titlePage: true, mathAs: "text", headingLevel: 2 });
  const doc = wordDocument(view.title || "Untitled paper", body, PAPER_CSS);
  const name = (view.title || "paper").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").slice(0, 80) || "paper";
  return new Response(`﻿${doc}`, {
    headers: {
      "Content-Type": "application/msword; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}.doc"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
