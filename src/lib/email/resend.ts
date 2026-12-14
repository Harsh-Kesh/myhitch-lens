/**
 * Sends one email through Resend's HTTP API (https://resend.com/docs/api-reference/emails/send-email). No SDK: one
 * fetch. RESEND_API_KEY turns email on; without it nothing is queued or sent.
 *
 * Never logs an address, a subject or the key: only Resend's short error name.
 */

const ENDPOINT = "https://api.resend.com/emails";
const DEFAULT_FROM = "MYHitch Lens <notifications@myhitchlens.com.au>";
const TIMEOUT_MS = 10_000;

export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Resend refuses a second email with the same key for 24 hours: the outbox row's id. */
  idempotencyKey: string;
  unsubscribeUrl?: string | null;
}

export type SendResult =
  | { ok: true; id: string | null }
  /** retry: worth trying again later. stop: stop sending for now (rate limit, bad key). */
  | { ok: false; error: string; retry: boolean; stop: boolean };

export async function sendEmail(email: OutgoingEmail, fetcher: typeof fetch = fetch): Promise<SendResult> {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) return { ok: false, error: "not_configured", retry: true, stop: true };

  const headers: Record<string, string> = {};
  if (email.unsubscribeUrl) {
    headers["List-Unsubscribe"] = `<${email.unsubscribeUrl}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }

  let res: Response;
  try {
    res = await fetcher(ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "Idempotency-Key": email.idempotencyKey,
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM?.trim() || DEFAULT_FROM,
        to: [email.to],
        subject: email.subject,
        html: email.html,
        text: email.text,
        ...(process.env.EMAIL_REPLY_TO?.trim() ? { reply_to: process.env.EMAIL_REPLY_TO.trim() } : {}),
        ...(Object.keys(headers).length ? { headers } : {}),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return { ok: false, error: "network", retry: true, stop: true };
  }

  if (res.ok) {
    const data = (await res.json().catch(() => null)) as { id?: unknown } | null;
    return { ok: true, id: typeof data?.id === "string" ? data.id : null };
  }

  const data = (await res.json().catch(() => null)) as { name?: unknown } | null;
  const name = typeof data?.name === "string" ? data.name.slice(0, 60) : `http_${res.status}`;
  if (res.status === 429) return { ok: false, error: name, retry: true, stop: true };
  if (res.status === 401 || res.status === 403) return { ok: false, error: name, retry: true, stop: true };
  // The same idempotency key is still being sent, or was sent with another body: it went (or will), don't send again.
  if (res.status === 409) return { ok: true, id: null };
  if (res.status >= 500) return { ok: false, error: name, retry: true, stop: true };
  // 400/422: this email can't be sent as it is (a bad address, say).
  return { ok: false, error: name, retry: false, stop: false };
}
