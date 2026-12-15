/**
 * What a file really is, from its first bytes, so an upload's type never comes from the browser alone. Covers the
 * image, video and audio types Lens accepts. Returns the container family, since mp4, webm and ogg each carry either
 * video or audio.
 */

export type SniffedKind = "jpeg" | "png" | "gif" | "webp" | "mp4" | "webm" | "ogg" | "mp3" | "wav";

export function sniffKind(b: Uint8Array): SniffedKind | null {
  const at = (offset: number, ...sig: number[]) => sig.every((v, i) => b[offset + i] === v);
  const ascii = (offset: number, s: string) => at(offset, ...Array.from(s, (c) => c.charCodeAt(0)));
  if (at(0, 0xff, 0xd8, 0xff)) return "jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  if (ascii(0, "GIF87a") || ascii(0, "GIF89a")) return "gif";
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return "webp";
  if (ascii(0, "RIFF") && ascii(8, "WAVE")) return "wav";
  if (ascii(4, "ftyp")) return "mp4";
  if (at(0, 0x1a, 0x45, 0xdf, 0xa3)) return "webm";
  if (ascii(0, "OggS")) return "ogg";
  if (ascii(0, "ID3") || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return "mp3";
  return null;
}

/** The kinds each accepted MIME type may really be. */
const KINDS_FOR: Record<string, SniffedKind[]> = {
  "image/jpeg": ["jpeg"],
  "image/png": ["png"],
  "image/gif": ["gif"],
  "image/webp": ["webp"],
  "video/mp4": ["mp4"],
  "audio/mp4": ["mp4"],
  "video/webm": ["webm"],
  "audio/webm": ["webm"],
  "video/ogg": ["ogg"],
  "audio/ogg": ["ogg"],
  "audio/mpeg": ["mp3"],
  "audio/wav": ["wav"],
};

/** True when the file's bytes are the type it claims to be. */
export function bytesMatchType(mime: string, bytes: Uint8Array): boolean {
  const kind = sniffKind(bytes);
  return !!kind && (KINDS_FOR[mime] ?? []).includes(kind);
}
