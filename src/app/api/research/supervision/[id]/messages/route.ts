import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { isSuspended } from "@/lib/authGuards";
import { messagesSince, postMessage } from "@/lib/research/supervision";

/**
 * The live supervision chat (lib/research/supervision.ts), for its student and lecturer only.
 * GET ?after=<ISO time>: messages newer than that, plus the supervision's status (the chat page polls this).
 * POST { body }: sends a message.
 */

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

async function caller(): Promise<string | null> {
  const session = await auth();
  const id = session?.user?.id;
  if (!id || (await isSuspended(id))) return null;
  return id;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await caller();
  if (!userId) return NextResponse.json({ error: "Sign in again." }, { status: 401, headers: NO_STORE });
  const { id } = await params;
  const raw = new URL(request.url).searchParams.get("after");
  const after = raw && !Number.isNaN(Date.parse(raw)) ? new Date(raw) : null;
  const r = await messagesSince(userId, id, after);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 404, headers: NO_STORE });
  return NextResponse.json({ status: r.status, open: r.open, messages: r.messages }, { headers: NO_STORE });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await caller();
  if (!userId) return NextResponse.json({ error: "Sign in again." }, { status: 401, headers: NO_STORE });
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { body?: unknown } | null;
  const r = await postMessage(userId, id, body?.body);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400, headers: NO_STORE });
  return NextResponse.json({ message: r.message }, { headers: NO_STORE });
}
