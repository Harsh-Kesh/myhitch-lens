import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { isSuspended } from "@/lib/authGuards";
import { prisma } from "@/lib/prisma";
import { paperFor } from "@/lib/research/papers";
import { isSupabaseStorageConfigured, uploadToStorage } from "@/lib/storage";

/**
 * Research Studio uploads: supporting files (data, instruments, approvals, slides) and figure images. The stored type
 * and extension come from this list, never from the browser, and nothing that can run script (HTML, SVG) is accepted.
 */

const MAX_SIZE = 10 * 1024 * 1024;
const MAX_FILES = 50;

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

async function store(name: string, bytes: Uint8Array, mime: string): Promise<string> {
  if (isSupabaseStorageConfigured()) return uploadToStorage(`research/${name}`, bytes, mime);
  const dir = path.join(process.cwd(), "public", "uploads");
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, name), bytes);
  return `/uploads/${name}`;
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

  const stored = `${Date.now()}-${randomBytes(6).toString("hex")}.${ext === "jpeg" ? "jpg" : ext}`;
  let url: string;
  try {
    url = await store(stored, bytes, type.mime);
  } catch (err) {
    console.error("[research files] upload failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "The upload failed. Please try again." }, { status: 502 });
  }
  if (purpose === "file") {
    const name = file.name.replace(/[\u0000-\u001f<>]/g, "").slice(0, 200) || stored;
    await prisma.paperFile.create({ data: { paperId: id, name, url, mime: type.mime, size: file.size, uploadedById: userId } });
  }
  return NextResponse.json({ url });
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const access = await paperFor(userId, id, "edit");
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: 403 });
  const fileId = new URL(request.url).searchParams.get("file") ?? "";
  const r = await prisma.paperFile.deleteMany({ where: { id: fileId, paperId: id } });
  return r.count ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "File not found." }, { status: 404 });
}
