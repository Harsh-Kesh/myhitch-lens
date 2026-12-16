/**
 * Slows down guessing of the server-to-server API keys (NEXBOARD_API_KEY, HUB_API_KEY).
 *
 * The proxy (src/proxy.ts) doesn't run on /api, so nothing else throttles these routes. Each caller (by IP) may get the key wrong
 * MAX_FAILURES times in WINDOW_MS; after that every call from it gets 429 until the window ends, without the key being checked.
 * The first lockout of a caller is logged once, so a burst of bad keys shows up in the Railway logs.
 *
 * Memory only: Lens runs as one Railway instance, and a restart clearing the counts is fine. The map is capped so a flood of
 * different addresses can't grow it without bound.
 */

export const MAX_FAILURES = 20;
export const WINDOW_MS = 15 * 60_000;
const MAX_TRACKED = 5_000;

type Entry = { failures: number; windowStart: number; logged: boolean };

export class KeyThrottle {
  private entries = new Map<string, Entry>();

  constructor(
    private readonly name: string,
    private readonly maxFailures = MAX_FAILURES,
    private readonly windowMs = WINDOW_MS,
  ) {}

  private live(client: string, now: number): Entry | undefined {
    const entry = this.entries.get(client);
    if (entry && now - entry.windowStart >= this.windowMs) {
      this.entries.delete(client);
      return undefined;
    }
    return entry;
  }

  /** Seconds until [client] may try again, or 0 when it isn't locked out. */
  retryAfter(client: string, now = Date.now()): number {
    const entry = this.live(client, now);
    if (!entry || entry.failures < this.maxFailures) return 0;
    return Math.max(1, Math.ceil((entry.windowStart + this.windowMs - now) / 1000));
  }

  /** Counts one wrong key from [client]. */
  fail(client: string, now = Date.now()): void {
    let entry = this.live(client, now);
    if (!entry) {
      if (this.entries.size >= MAX_TRACKED) this.prune(now);
      entry = { failures: 0, windowStart: now, logged: false };
      this.entries.set(client, entry);
    }
    entry.failures += 1;
    if (entry.failures >= this.maxFailures && !entry.logged) {
      entry.logged = true;
      console.warn(`[${this.name}] ${entry.failures} failed attempts from ${client} in ${Math.round(this.windowMs / 60_000)} min; refusing it for the rest of the window.`);
    }
  }

  /** A right key clears the caller's count. */
  succeed(client: string): void {
    this.entries.delete(client);
  }

  private prune(now: number): void {
    for (const [client, entry] of this.entries) {
      if (now - entry.windowStart >= this.windowMs) this.entries.delete(client);
    }
    // Still full: drop the oldest windows (Map keeps insertion order).
    for (const client of this.entries.keys()) {
      if (this.entries.size < MAX_TRACKED) break;
      this.entries.delete(client);
    }
  }
}

/** The caller's address as Railway's proxy reports it. */
export function clientAddress(request: Request): string {
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "unknown";
}
