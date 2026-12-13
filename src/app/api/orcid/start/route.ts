import { randomBytes } from "node:crypto";

import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { orcidAuthorizeUrl, orcidConfigured } from "@/lib/orcidAuth";

export const dynamic = "force-dynamic";

/** Sends the signed-in author to ORCID to confirm their iD. A random state, kept in a short-lived cookie, ties the reply to them. */
export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.redirect(new URL("/auth/login", request.url));
  if (!orcidConfigured()) return NextResponse.redirect(new URL("/lens-academic?tab=mine&orcid=unavailable", request.url));
  const state = randomBytes(24).toString("hex");
  const res = NextResponse.redirect(orcidAuthorizeUrl(state));
  res.cookies.set("lens_orcid_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/orcid", maxAge: 600 });
  return res;
}
