import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Media storage for user uploads (article images/video/audio).
 *
 * Production target is Supabase Storage — the same project already used for
 * the database, so no extra vendor. When SUPABASE_URL /
 * SUPABASE_SERVICE_ROLE_KEY aren't set (plain local dev), callers should fall
 * back to writing into `public/uploads` instead; see `src/app/api/upload/route.ts`.
 */

// Strip ALL whitespace (not just leading/trailing) — a value copy-pasted from
// a dashboard into an env var UI can pick up an embedded newline/space that
// `.trim()` alone won't catch, and neither a URL nor a service-role key is
// ever legitimately whitespace-containing.
function sanitizeEnvValue(v: string): string {
  return v.replace(/\s+/g, "");
}

// The Supabase dashboard shows several "URL"-looking values (Project URL,
// PostgREST/REST API URL, GraphQL endpoint, etc.) — it's an easy mistake to
// paste one of the service-specific ones. createClient() wants the bare
// project URL; strip any known API suffix so a mispaste doesn't break Storage.
function normalizeSupabaseUrl(v: string): string {
  return sanitizeEnvValue(v)
    .replace(/\/(rest|storage|auth|graphql|realtime|functions)\/v\d+\/?$/i, "")
    .replace(/\/+$/, "");
}

const BUCKET = sanitizeEnvValue(process.env.SUPABASE_STORAGE_BUCKET || "media").replace(/\/+$/, "");

let client: SupabaseClient | null = null;

export function isSupabaseStorageConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function getClient(): SupabaseClient {
  if (!client) {
    const rawUrl = process.env.SUPABASE_URL;
    const rawKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!rawUrl || !rawKey) {
      throw new Error("Supabase Storage is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing).");
    }
    const url = normalizeSupabaseUrl(rawUrl);
    const key = sanitizeEnvValue(rawKey);
    // Safe to log: the URL is not a secret. The key itself is never logged —
    // only its length, to confirm it wasn't truncated during copy/paste.
    console.log(`Supabase Storage config → url="${url}" (rawLen=${rawUrl.length}, cleanLen=${url.length}), bucket="${BUCKET}", keyLen=${key.length}`);
    // Service-role key: server-only, bypasses RLS — never expose to the client.
    client = createClient(url, key, { auth: { persistSession: false } });
  }
  return client;
}

/**
 * Public-URL prefix of our own media bucket, or null when Supabase Storage isn't
 * configured. Lets server code fetch an uploaded file by URL while refusing any
 * URL that isn't ours (no server-side request to an arbitrary address).
 */
export function ownStoragePublicPrefix(): string | null {
  const rawUrl = process.env.SUPABASE_URL;
  if (!rawUrl) return null;
  return `${normalizeSupabaseUrl(rawUrl)}/storage/v1/object/public/${BUCKET}/`;
}

/** Upload a file to the storage bucket and return its public URL. */
export async function uploadToStorage(
  path: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<string> {
  const supabase = getClient();
  const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, {
    contentType,
    upsert: false,
  });
  if (error) throw new Error(`Storage upload failed: ${error.message}`);

  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

// ---------------------------------------------------------------------------
// Private files (Research Studio supporting files)
// ---------------------------------------------------------------------------

/**
 * Optional private bucket for files only some people may open (a paper's data, ethics approvals). Set
 * SUPABASE_PRIVATE_BUCKET to a bucket created as *private* in Supabase; files there are only reachable through our
 * own access-checked download route. Without it, such files fall back to the public bucket under an unguessable name.
 */
const PRIVATE_BUCKET = sanitizeEnvValue(process.env.SUPABASE_PRIVATE_BUCKET || "").replace(/\/+$/, "") || null;
const PRIVATE_PREFIX = "private:";

/**
 * Store a file that should only be opened through an access check. Returns a reference to keep in the database
 * (not a URL to show): `private:<path>` in the private bucket, else the public URL as before.
 */
export async function uploadPrivateFile(path: string, bytes: Uint8Array, contentType: string): Promise<string> {
  if (!PRIVATE_BUCKET) return uploadToStorage(path, bytes, contentType);
  const { error } = await getClient().storage.from(PRIVATE_BUCKET).upload(path, bytes, { contentType, upsert: false });
  if (error) throw new Error(`Storage upload failed: ${error.message}`);
  return `${PRIVATE_PREFIX}${path}`;
}

/** Where a stored reference lives in Supabase Storage, or null when it isn't one of ours. */
function locate(ref: string): { bucket: string; path: string } | null {
  if (ref.startsWith(PRIVATE_PREFIX)) return PRIVATE_BUCKET ? { bucket: PRIVATE_BUCKET, path: ref.slice(PRIVATE_PREFIX.length) } : null;
  const prefix = ownStoragePublicPrefix();
  if (prefix && ref.startsWith(prefix)) return { bucket: BUCKET, path: decodeURIComponent(ref.slice(prefix.length)) };
  return null;
}

/** The bytes of a file stored by uploadPrivateFile or uploadToStorage, or null if it isn't ours or is gone. */
export async function downloadStoredFile(ref: string): Promise<Uint8Array | null> {
  const where = locate(ref);
  if (!where || !isSupabaseStorageConfigured()) return null;
  const { data, error } = await getClient().storage.from(where.bucket).download(where.path);
  if (error || !data) return null;
  return new Uint8Array(await data.arrayBuffer());
}

/**
 * Moves a file kept in the public bucket (stored before SUPABASE_PRIVATE_BUCKET was set) into the private bucket. Returns the
 * new `private:` reference, or null when there's no private bucket, the file is already private, or the move failed.
 * The public copy is removed only after the private copy is stored.
 */
export async function moveToPrivate(ref: string, bytes: Uint8Array, contentType: string): Promise<string | null> {
  if (!PRIVATE_BUCKET || ref.startsWith(PRIVATE_PREFIX) || !isSupabaseStorageConfigured()) return null;
  const where = locate(ref);
  if (!where || where.bucket !== BUCKET) return null;
  const { error } = await getClient().storage.from(PRIVATE_BUCKET).upload(where.path, bytes, { contentType, upsert: true });
  if (error) {
    console.error("[storage] move to private failed", error.message);
    return null;
  }
  return `${PRIVATE_PREFIX}${where.path}`;
}

/** Remove a stored file. Best effort: a file that's already gone, or isn't in our storage, is ignored. */
export async function removeStoredFile(ref: string): Promise<void> {
  const where = locate(ref);
  if (!where || !isSupabaseStorageConfigured()) return;
  const { error } = await getClient().storage.from(where.bucket).remove([where.path]);
  if (error) console.error("[storage] remove failed", where.bucket, error.message);
}
