import "server-only";

import type { InstitutionType } from "@/lib/academicRequest";
import {
  isEligible,
  rankInstitutions,
  rorQueries,
  rorSearchUrl,
  rorTypesFor,
  ROR_API,
  toRorInstitution,
  type RorInstitution,
} from "@/lib/ror";

/**
 * Calls to the ROR API (lib/ror.ts explains what ROR is for). Answers are cached for a day: the registry changes
 * slowly, and it keeps Lens well inside ROR's rate limits. ROR_CLIENT_ID, when set, is sent as ROR asks of regular
 * users (it is not a secret).
 */

/** How many matches the form lists. */
const MAX_RESULTS = 8;
const DAY = 86_400;

export class RorUnavailableError extends Error {}

async function rorGet(url: string): Promise<unknown | null> {
  const headers: Record<string, string> = { Accept: "application/json" };
  const clientId = process.env.ROR_CLIENT_ID?.trim();
  if (clientId) headers["Client-Id"] = clientId;
  let res: Response;
  try {
    res = await fetch(url, { headers, signal: AbortSignal.timeout(8000), next: { revalidate: DAY } });
  } catch (e) {
    throw new RorUnavailableError(`ROR did not answer: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new RorUnavailableError(`ROR answered ${res.status}`);
  return res.json();
}

function itemsOf(body: unknown): RorInstitution[] {
  const items = body && typeof body === "object" ? (body as { items?: unknown }).items : null;
  return (Array.isArray(items) ? items : []).map(toRorInstitution).filter((i): i is RorInstitution => i !== null);
}

/**
 * Active Australian institutions whose names fit what was typed, best first. Two searches run together: the words as
 * typed and as prefixes (lib/ror.ts rorQueries). Empty when there is too little to search.
 */
export async function searchAustralianInstitutions(text: string, type: InstitutionType | string): Promise<RorInstitution[]> {
  const queries = rorQueries(text);
  if (!queries) return [];
  const types = rorTypesFor(type);
  const [exact, prefix] = await Promise.all([rorGet(rorSearchUrl(queries.exact, types)), rorGet(rorSearchUrl(queries.prefix, types))]);
  const seen = new Set<string>();
  const merged = [...itemsOf(exact), ...itemsOf(prefix)].filter((i) => isEligible(i) && !seen.has(i.id) && (seen.add(i.id), true));
  return rankInstitutions(text, merged).slice(0, MAX_RESULTS);
}

/** One institution by its ROR id; null when ROR has no such record. */
export async function getRorInstitution(id: string): Promise<RorInstitution | null> {
  const body = await rorGet(`${ROR_API}/${encodeURIComponent(id)}`);
  return body ? toRorInstitution(body) : null;
}
