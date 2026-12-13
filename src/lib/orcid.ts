/**
 * ORCID iDs (https://orcid.org): 16 characters in four groups, the last a checksum (ISO 7064 Mod 11-2, "X" for 10).
 * Client-safe.
 */

const SHAPE = /^(\d{4})-?(\d{4})-?(\d{4})-?(\d{3}[\dX])$/;

/** The ISO 7064 Mod 11-2 check character of the first 15 digits. */
export function orcidCheckDigit(base15: string): string {
  let total = 0;
  for (const ch of base15) total = (total + Number(ch)) * 2;
  const result = (12 - (total % 11)) % 11;
  return result === 10 ? "X" : String(result);
}

/**
 * "https://orcid.org/0000-0002-1825-0097", "0000000218250097" or "0000-0002-1825-009x" -> "0000-0002-1825-0097".
 * Null when it isn't a valid iD (wrong shape or checksum).
 */
export function normalizeOrcid(raw: string): string | null {
  const t = raw.trim().toUpperCase().replace(/^HTTPS?:\/\/(WWW\.)?ORCID\.ORG\//, "");
  const m = SHAPE.exec(t);
  if (!m) return null;
  const digits = m.slice(1).join("");
  if (orcidCheckDigit(digits.slice(0, 15)) !== digits[15]) return null;
  return `${m[1]}-${m[2]}-${m[3]}-${m[4]}`;
}

export const orcidUrl = (id: string) => `https://orcid.org/${id}`;
