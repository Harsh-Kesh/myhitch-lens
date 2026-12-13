/** Plain helpers shared by the Research Studio's server and client components. */

export type Tone = "good" | "warn" | "bad" | "info" | "muted";

export const STATUS_TONE: Record<string, Tone> = { draft: "muted", in_review: "warn", approved: "good", sent: "info" };

export function scoreTone(score: number | null): Tone {
  if (score === null) return "muted";
  return score >= 80 ? "good" : score >= 60 ? "warn" : "bad";
}

export function fmtDate(iso: string | null | undefined, withTime = false): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-AU", withTime ? { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" } : { day: "numeric", month: "short", year: "numeric" });
}

export function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
