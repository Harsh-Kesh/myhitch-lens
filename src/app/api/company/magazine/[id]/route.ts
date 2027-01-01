import { NextResponse } from "next/server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { isSuspended } from "@/lib/authGuards";
import { saveIssue, submitIssue } from "@/lib/companyMagazine";
import { MAX_DESIGN_BYTES } from "@/lib/companyMagazineRules";

/** Sending an issue may first read many uploaded pages. */
export const maxDuration = 300;

/**
 * Saves one issue of the company's own magazine, and with `send: true` sends it to MYHitch. A route rather than a server
 * action because an issue has as many pages as the company likes, which doesn't fit an action's 1 MB.
 * Body { title, pages, base, send? }; who may do it is checked in lib/companyMagazine.ts.
 */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  if (session.user.role === "editor" || session.user.role === "admin") return NextResponse.json({ error: "Lens staff accounts don't have a company magazine." }, { status: 403 });
  if (await isSuspended(session.user.id)) return NextResponse.json({ error: "Your account is suspended." }, { status: 403 });
  if (!request.headers.get("content-type")?.startsWith("application/json")) return NextResponse.json({ error: "Unknown request." }, { status: 415 });

  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_DESIGN_BYTES + 64 * 1024) return NextResponse.json({ error: "This issue holds too much text to save. Shorten some pages." }, { status: 413 });
  let body: { title?: unknown; pages?: unknown; base?: unknown; send?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "The issue didn't arrive whole. Please try again." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || !Array.isArray(body.pages)) return NextResponse.json({ error: "Unknown request." }, { status: 400 });

  const { id } = await params;
  const result = await (body.send === true ? submitIssue : saveIssue)(session.user.id, id, body, body.base);
  if ("error" in result) return NextResponse.json(result, { status: 400 });
  revalidatePath("/company/magazine", "layout");
  return NextResponse.json(result);
}
