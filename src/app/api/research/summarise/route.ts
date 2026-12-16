import mammoth from "mammoth";
import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { isSuspended } from "@/lib/authGuards";
import { SOURCE_MAX_CHARS } from "@/lib/research/access";
import { refundAiUse, takeAiUse } from "@/lib/research/allowance";
import { AssistantError, summariseSource } from "@/lib/research/assistant";
import { paperFor } from "@/lib/research/papers";

/**
 * Summarise an uploaded source paper (PDF, Word or text) for the student's notes. The file is read in memory and not
 * stored. Uses one AI use; a failed call gives it back.
 */

const MAX_SIZE = 15 * 1024 * 1024;

export async function POST(request: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (await isSuspended(userId)) return NextResponse.json({ error: "This account is suspended." }, { status: 403 });
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: "The AI assistant isn't set up on this server yet." }, { status: 503 });

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const myQuestion = String(form?.get("question") ?? "").slice(0, 600);
  const paperId = String(form?.get("paperId") ?? "") || null;
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a file." }, { status: 400 });
  if (file.size > MAX_SIZE) return NextResponse.json({ error: "Files can be up to 15 MB." }, { status: 400 });
  if (paperId) {
    const access = await paperFor(userId, paperId, "run_ai");
    if (!access.ok) return NextResponse.json({ error: access.error }, { status: 403 });
  }

  const ext = (/\.([a-z0-9]{2,4})$/i.exec(file.name)?.[1] ?? "").toLowerCase();
  const buf = Buffer.from(await file.arrayBuffer());
  let input: { text?: string; pdfBase64?: string };
  if (ext === "pdf") {
    if (buf.subarray(0, 5).toString("latin1") !== "%PDF-") return NextResponse.json({ error: "That PDF looks damaged." }, { status: 400 });
    input = { pdfBase64: buf.toString("base64") };
  } else if (ext === "docx") {
    const text = (await mammoth.extractRawText({ buffer: buf }).catch(() => null))?.value ?? "";
    if (text.trim().length < 200) return NextResponse.json({ error: "Couldn't read enough text from that Word file." }, { status: 400 });
    input = { text: text.slice(0, SOURCE_MAX_CHARS) };
  } else if (ext === "txt" || ext === "md") {
    const text = buf.toString("utf8");
    if (text.trim().length < 200) return NextResponse.json({ error: "That file has too little text to summarise." }, { status: 400 });
    input = { text: text.slice(0, SOURCE_MAX_CHARS) };
  } else {
    return NextResponse.json({ error: "Upload a PDF, Word (.docx) or text file." }, { status: 400 });
  }

  const take = await takeAiUse(userId, "summarise", paperId);
  if (!take.ok) return NextResponse.json({ error: take.error }, { status: 429 });
  try {
    const result = await summariseSource({ ...input, myQuestion });
    return NextResponse.json({ result, remaining: take.remaining });
  } catch (err) {
    await refundAiUse(userId, "summarise");
    if (err instanceof AssistantError) return NextResponse.json({ error: err.message }, { status: 422 });
    console.error("[research summarise] failed", err);
    return NextResponse.json({ error: "The assistant couldn't read that source. Try pasting its text instead." }, { status: 502 });
  }
}
