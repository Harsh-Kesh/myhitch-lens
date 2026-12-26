import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { isSuspended } from "@/lib/authGuards";
import { payPerArticleOn } from "@/lib/publicationOrders";
import { getEntitlements } from "@/lib/entitlements";
import { bytesMatchType } from "@/lib/fileSniff";
import { StorageUploadError, storeUpload } from "@/lib/mediaUpload";
import { prisma } from "@/lib/prisma";

/** Uploads one account may make in 24 hours (a duplicate of a file already stored doesn't count). */
const DAILY_UPLOADS = 200;

// SVG deliberately excluded: it can embed <script>, and the local-disk
// fallback below serves uploads same-origin, making it a stored-XSS vector.
const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "video/mp4",
  "video/webm",
  "video/ogg",
  "audio/mpeg",
  "audio/ogg",
  "audio/wav",
  "audio/webm",
  "audio/mp4",
]);

const MAX_SIZE = 25 * 1024 * 1024; // 25 MB

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  if (await isSuspended(session.user.id)) {
    return NextResponse.json({ error: "Your account is suspended, so you can't upload files." }, { status: 403 });
  }

  const formData = await request.formData().catch(() => null);
  if (!formData) return NextResponse.json({ error: "No file provided" }, { status: 400 });
  const file = formData.get("file");
  const wantsWatermark = formData.get("watermark") === "true";

  if (!file || !(file instanceof File)) {
    return NextResponse.json({ error: "No file provided" }, { status: 400 });
  }

  if (!ALLOWED_TYPES.has(file.type)) {
    return NextResponse.json(
      { error: "File type not allowed. Only images, videos, and audio files are accepted." },
      { status: 400 },
    );
  }

  // Video and audio embedding is part of Lens Creator and above. Images are open to
  // everyone. Staff editing on behalf of the platform are exempt.
  const isMotionOrSound = file.type.startsWith("video/") || file.type.startsWith("audio/");
  const isStaff = session.user.role === "editor" || session.user.role === "admin";
  if (isMotionOrSound && !isStaff && !payPerArticleOn() && !(await getEntitlements(session.user.id)).videoEmbeds) {
    return NextResponse.json(
      { error: "Video and audio embedding isn't included in your plan. Upgrade to Lens Creator or above to add it." },
      { status: 403 },
    );
  }

  if (file.size > MAX_SIZE) {
    return NextResponse.json(
      { error: "File too large. Maximum size is 25 MB." },
      { status: 400 },
    );
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  // The browser names the type; the file's own first bytes have to agree.
  if (!bytesMatchType(file.type, bytes)) {
    return NextResponse.json({ error: "That file doesn't look like the type it says it is, or it's damaged." }, { status: 400 });
  }
  const recent = await prisma.assetFingerprint.count({ where: { uploaderId: session.user.id, createdAt: { gte: new Date(Date.now() - 24 * 3600_000) } } });
  if (recent >= DAILY_UPLOADS) {
    return NextResponse.json({ error: "You've reached today's upload limit. Please try again tomorrow." }, { status: 429 });
  }

  // Fingerprint, copyright metadata/watermark and storage: src/lib/mediaUpload.ts.
  try {
    const stored = await storeUpload({
      bytes,
      type: file.type,
      uploaderId: session.user.id,
      uploaderName: session.user.name ?? "Author",
      watermark: wantsWatermark,
    });
    return NextResponse.json(stored);
  } catch (err) {
    // The storage error itself is logged in storeUpload; users get a plain message. 503, as the proxy replaces 502s.
    if (err instanceof StorageUploadError) return NextResponse.json({ error: "The upload failed. Please try again." }, { status: 503 });
    throw err;
  }
}
