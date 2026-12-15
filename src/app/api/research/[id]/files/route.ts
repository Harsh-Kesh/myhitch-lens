import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { isSuspended } from "@/lib/authGuards";
import { prisma } from "@/lib/prisma";
import { paperFor } from "@/lib/research/papers";
import { downloadStoredFile, isSupabaseStorageConfigured, moveToPrivate, removeStoredFile, uploadPrivateFile, uploadToStorage } from "@/lib/storage";

/**
 * Research Studio uploads: supporting files (data, instruments, approvals, slides) and figure images. The stored type
 * and extension come from this list, never from the browser, and nothing that can run script (HTML, SVG) is accepted.
 * Supporting files are opened through GET here, which checks the reader may see the paper; figures are public images
 * because they appear in the published article.
 */

const MAX_SIZE = 10 * 1024 * 1024;
const MAX_FILES = 50;
const DAILY_FIGURES = 100;
const FIGURE_SOURCE = "research_figure";

const TYPES: Record<string, { mime: string; image?: boolean }> = {
  pdf: { mime: "application/pdf" },
  doc: { mime: "application/msword" },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  xls: { mime: "application/vnd.ms-excel" },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation" },
  csv: { mime: "text/csv" },
  txt: { mime: "text/plain" },
  zip: { mime: "application/zip" },
  png: { mime: "image/png", image: true },
  jpg: { mime: "image/jpeg", image: true },
  jpeg: { mime: "image/jpeg", image: true },
  webp: { mime: "image/webp", image: true },
  gif: { mime: "image/gif", image: true },
};

/** The file's first bytes must match its claimed image type. */
function imageBytesMatch(ext: string, b: Uint8Array): boolean {
  const starts = (...sig: number[]) => sig.every((v, i) => b[i] === v);
  if (ext === "png") return starts(0x89, 0x50, 0x4e, 0x47);
  if (ext === "jpg" || ext === "jpeg") return starts(0xff, 0xd8, 0xff);
  if (ext === "gif") return starts(0x47, 0x49, 0x46, 0x38);
  if (ext === "webp") return starts(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
  return false;
}

const LOCAL_DIR = path.join(process.cwd(), "public", "uploads");
const LOCAL_REF = /^\/uploads\/([\w.-]+)$/;

async function store(name: string, bytes: Uint8Array, mime: string, isPrivate: boolean): Promise<string> {
  if (isSupabaseStorageConfigured()) return isPrivate ? uploadPrivateFile(`research/${name}`, bytes, mime) : uploadToStorage(`research/${name}`, bytes, mime);
  // Local development without Supabase only.
  await mkdir(LOCAL_DIR, { recursive: true });
  await writeFile(path.join(LOCAL_DIR, name), bytes);
  return `/uploads/${name}`;
}

async function readStored(ref: string): Promise<Uint8Array | null> {
  const local = LOCAL_REF.exec(ref);
  if (local) return readFile(path.join(LOCAL_DIR, local[1])).then((b) => new Uint8Array(b), () => null);
  return downloadStoredFile(ref);
}

async function removeStored(ref: string): Promise<void> {
  const local = LOCAL_REF.exec(ref);
  if (local) return unlink(path.join(LOCAL_DIR, local[1])).catch(() => undefined);
  return removeStoredFile(ref);
}

/** Open a supporting file: anyone who may see the paper's files (not circle peer reviewers). */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const access = await paperFor(userId, id, "view");
  if (!access.ok || access.role === "peer") return NextResponse.json({ error: "You can't open this paper's files." }, { status: 403 });
  const fileId = new URL(request.url).searchParams.get("file") ?? "";
  const row = await prisma.paperFile.findFirst({ where: { id: fileId, paperId: id }, select: { id: true, name: true, url: true, mime: true } });
  if (!row) return NextResponse.json({ error: "File not found." }, { status: 404 });
  const bytes = await readStored(row.url);
  if (!bytes) return NextResponse.json({ error: "This file is no longer available." }, { status: 404 });
  // Files uploaded before the private bucket was set up still sit in the public bucket: move each one on its first open.
  const moved = await moveToPrivate(row.url, bytes, row.mime);
  if (moved) {
    const updated = await prisma.paperFile.updateMany({ where: { id: row.id, url: row.url }, data: { url: moved } }).catch(() => ({ count: 0 }));
    if (updated.count > 0) await removeStoredFile(row.url);
  }
  const ascii = row.name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  return new Response(bytes as BodyInit, {
    headers: {
      "Content-Type": row.mime,
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(row.name)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (await isSuspended(userId)) return NextResponse.json({ error: "This account is suspended." }, { status: 403 });
  const access = await paperFor(userId, id, "edit");
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: 403 });

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const purpose = form?.get("purpose") === "figure" ? "figure" : "file";
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a file." }, { status: 400 });
  if (file.size > MAX_SIZE) return NextResponse.json({ error: "Files can be up to 10 MB." }, { status: 400 });
  const ext = (/\.([a-z0-9]{2,5})$/i.exec(file.name)?.[1] ?? "").toLowerCase();
  const type = TYPES[ext];
  if (!type || (purpose === "figure" && !type.image)) {
    return NextResponse.json({ error: purpose === "figure" ? "Figures must be PNG, JPG, WebP or GIF images." : "That file type isn't accepted. Use PDF, Word, Excel, PowerPoint, CSV, text, ZIP or an image." }, { status: 400 });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (type.image && !imageBytesMatch(ext, bytes)) return NextResponse.json({ error: "That image file looks damaged or isn't really an image." }, { status: 400 });
  if (purpose === "file" && (await prisma.paperFile.count({ where: { paperId: id } })) >= MAX_FILES) {
    return NextResponse.json({ error: `A paper can hold up to ${MAX_FILES} files. Delete some first.` }, { status: 400 });
  }

  // Figures are public images with no row of their own, so they're recorded as asset fingerprints: the same image
  // twice reuses the stored copy, and each account has a daily limit.
  let sha256 = "";
  if (purpose === "figure") {
    sha256 = createHash("sha256").update(bytes).digest("hex");
    const same = await prisma.assetFingerprint.findUnique({ where: { sha256 }, select: { url: true } });
    if (same && !same.url.startsWith("/uploads/")) return NextResponse.json({ url: same.url });
    const today = await prisma.assetFingerprint.count({ where: { uploaderId: userId, source: FIGURE_SOURCE, createdAt: { gte: new Date(Date.now() - 24 * 3600_000) } } });
    if (today >= DAILY_FIGURES) return NextResponse.json({ error: `You can upload up to ${DAILY_FIGURES} figures a day. Please try again tomorrow.` }, { status: 429 });
  }

  const stored = `${Date.now()}-${randomBytes(6).toString("hex")}.${ext === "jpeg" ? "jpg" : ext}`;
  let url: string;
  try {
    url = await store(stored, bytes, type.mime, purpose === "file");
  } catch (err) {
    console.error("[research files] upload failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "The upload failed. Please try again." }, { status: 503 });
  }
  if (purpose === "figure") {
    await prisma.assetFingerprint
      .upsert({ where: { sha256 }, update: { url, uploaderId: userId }, create: { sha256, url, mediaType: "image", uploaderId: userId, source: FIGURE_SOURCE } })
      .catch((e: unknown) => console.error("[research files] couldn't record the figure", e instanceof Error ? e.message : e));
  }
  if (purpose === "file") {
    const name = file.name.replace(/[\u0000-\u001f<>]/g, "").slice(0, 200) || stored;
    const row = await prisma.paperFile.create({ data: { paperId: id, name, url, mime: type.mime, size: file.size, uploadedById: userId }, select: { id: true } });
    return NextResponse.json({ url: paperFileUrl(id, row.id) });
  }
  return NextResponse.json({ url });
}

function paperFileUrl(paperId: string, fileId: string): string {
  return `/api/research/${encodeURIComponent(paperId)}/files?file=${encodeURIComponent(fileId)}`;
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (await isSuspended(userId)) return NextResponse.json({ error: "This account is suspended." }, { status: 403 });
  const access = await paperFor(userId, id, "edit");
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: 403 });
  const fileId = new URL(request.url).searchParams.get("file") ?? "";
  const row = await prisma.paperFile.findFirst({ where: { id: fileId, paperId: id }, select: { id: true, url: true } });
  if (!row) return NextResponse.json({ error: "File not found." }, { status: 404 });
  await prisma.paperFile.delete({ where: { id: row.id } });
  await removeStored(row.url);
  return NextResponse.json({ ok: true });
}
