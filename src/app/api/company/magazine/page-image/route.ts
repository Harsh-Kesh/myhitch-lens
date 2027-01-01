import { mkdir, writeFile } from "fs/promises";
import path from "path";

import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { isSuspended } from "@/lib/authGuards";
import { studioAccess } from "@/lib/businessMagazine";
import { embedCopyrightMetadata } from "@/lib/copyrightMedia";
import { bytesMatchType } from "@/lib/fileSniff";
import { scanImage } from "@/lib/magazineImageScan";
import { prisma } from "@/lib/prisma";
import { isSupabaseStorageConfigured, uploadToStorage } from "@/lib/storage";

const MAX_SIZE = 8 * 1024 * 1024;
/** Pages one company may upload in 24 hours. Kept apart from the article images' own limit (api/upload). */
const DAILY_PAGES = 1000;

/**
 * One page of a design made outside Lens, as the studio drew it from the company's PDF or picture (a JPEG the size of a
 * page). It is stored, and the words in it are read straight away so that sending the issue later is quick.
 */
export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  if (await isSuspended(session.user.id)) return NextResponse.json({ error: "Your account is suspended." }, { status: 403 });
  const access = await studioAccess(session.user.id);
  if (!access?.canEdit) return NextResponse.json({ error: "Your own magazine is part of Lens Business, for the people who look after it." }, { status: 403 });

  const file = (await request.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No page was sent." }, { status: 400 });
  if (file.size > MAX_SIZE) return NextResponse.json({ error: "That page is too large." }, { status: 413 });
  const original = Buffer.from(await file.arrayBuffer());
  if (file.type !== "image/jpeg" || !bytesMatchType("image/jpeg", original)) return NextResponse.json({ error: "That page isn't a picture Lens can use." }, { status: 400 });

  const today = await prisma.magazineImageScan.count({ where: { orgId: access.orgId, uploaderId: { not: null }, createdAt: { gte: new Date(Date.now() - 24 * 3600_000) } } });
  if (today >= DAILY_PAGES) return NextResponse.json({ error: `Your company has uploaded ${DAILY_PAGES} pages today. Please carry on tomorrow.` }, { status: 429 });

  const bytes = new Uint8Array(await embedCopyrightMetadata(original, "image/jpeg", { author: access.orgName, license: "All rights reserved" }));
  const filename = `magazine-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.jpg`;
  let url: string;
  try {
    if (isSupabaseStorageConfigured()) {
      url = await uploadToStorage(`image/${filename}`, bytes, "image/jpeg");
    } else {
      const dir = path.join(process.cwd(), "public", "uploads");
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, filename), bytes);
      url = `/uploads/${filename}`;
    }
  } catch (err) {
    console.error("[magazine page upload]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "The upload failed. Please try again." }, { status: 503 });
  }
  await prisma.magazineImageScan.create({ data: { orgId: access.orgId, url, uploaderId: session.user.id } });

  // Not read now (the AI is busy or not set up): sending the issue reads it then.
  const reading = process.env.ANTHROPIC_API_KEY ? await scanImage(access.orgId, url).catch(() => null) : null;
  if (reading?.problem) return NextResponse.json({ error: reading.problem }, { status: 422 });
  return NextResponse.json({ url });
}
