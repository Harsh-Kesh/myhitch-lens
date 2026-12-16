import { timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { normalizeOrcid } from "@/lib/orcid";
import { orcidConfigured, orcidIdFromCode } from "@/lib/orcidAuth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** ORCID's reply: checks the state, trades the code for the iD and saves it on the author's profile as confirmed. */
export async function GET(request: Request) {
  const back = (outcome: string) => {
    const res = NextResponse.redirect(new URL(`/lens-academic?tab=mine&orcid=${outcome}`, request.url));
    res.cookies.delete({ name: "lens_orcid_state", path: "/api/orcid" });
    return res;
  };
  const session = await auth();
  if (!session?.user?.id) return NextResponse.redirect(new URL("/auth/login", request.url));
  if (!orcidConfigured()) return back("unavailable");

  const url = new URL(request.url);
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  const expected = request.headers.get("cookie")?.match(/(?:^|;\s*)lens_orcid_state=([a-f0-9]{48})/)?.[1] ?? "";
  if (!code || !expected || !same(state, expected)) return back("failed");

  const raw = await orcidIdFromCode(code.slice(0, 200)).catch(() => null);
  const orcidId = raw ? normalizeOrcid(raw) : null;
  if (!orcidId) return back("failed");
  await prisma.profile.upsert({
    where: { userId: session.user.id },
    update: { orcidId, orcidVerifiedAt: new Date() },
    create: { userId: session.user.id, orcidId, orcidVerifiedAt: new Date() },
  });
  return back("confirmed");
}
