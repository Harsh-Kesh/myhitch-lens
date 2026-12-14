import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The "Stop these emails" link: /api/email/unsubscribe?u=<user id>&s=<signature>. The signature is an HMAC of the
 * user id with AUTH_SECRET, so only Lens can make a link, and a link only ever turns off that one account's emails.
 */

function secret(): string | null {
  const s = process.env.AUTH_SECRET?.trim();
  return s && s.length >= 16 ? s : null;
}

function sign(userId: string, key: string): string {
  return createHmac("sha256", key).update(`lens-email-unsubscribe-v1:${userId}`).digest("base64url");
}

export function unsubscribeUrl(origin: string, userId: string): string | null {
  const key = secret();
  if (!key) return null;
  const q = new URLSearchParams({ u: userId, s: sign(userId, key) });
  return `${origin.replace(/\/+$/, "")}/api/email/unsubscribe?${q.toString()}`;
}

export function verifyUnsubscribe(userId: string | null, signature: string | null): boolean {
  const key = secret();
  if (!key || !userId || !signature || userId.length > 64 || signature.length > 64) return false;
  const want = Buffer.from(sign(userId, key));
  const got = Buffer.from(signature);
  return want.length === got.length && timingSafeEqual(want, got);
}
