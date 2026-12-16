import { prisma } from "@/lib/prisma";

import { queueNexboardNotices } from "@/lib/nexboardNotices";

import { emailConfigured, sendEmail } from "./resend";
import {
  renderAcademicRejectionEmail,
  renderInviteEmail,
  renderUpdatesEmail,
  type AcademicRejectionEmailInput,
  type InviteEmailInput,
  type UpdateItem,
} from "./templates";
import { unsubscribeUrl } from "./unsubscribe";

/**
 * Lens's email outbox. Two jobs, run by the worker in instrumentation.ts every 30 seconds:
 *
 * 1. collectUpdates: every Notification (the bell) that hasn't been emailed becomes an email to its account. A
 *    person's updates are gathered into one email once they've been quiet for a minute, so ten updates in a burst are
 *    one email, not ten. Turned off per account (User.notificationEmails), and never older than 6 hours (a server that
 *    was down doesn't send yesterday's news).
 * 2. sendQueued: every queued email (EmailOutbox) goes to Resend, with retries and back-off. The row's id is the
 *    Idempotency-Key, so a retry can't send it twice.
 *
 * Invitations to an institution don't wait for the bell: they're queued straight away (queueInviteEmail), because the
 * person invited may not have an account yet.
 */

/** Lens's own address (AUTH_URL), for every link in an email; null when it isn't a plain origin. */
export function lensOrigin(): string | null {
  const origin = (process.env.AUTH_URL || "").trim().replace(/\/+$/, "");
  return /^https?:\/\/[^/\s]+$/.test(origin) ? origin : null;
}

const MAX_ATTEMPTS = 6;
/** An email is claimed for this long while it's being sent; if the server dies, it's tried again after. */
const LEASE = "10 minutes";
/** Between two sends: Resend's default limit is a few requests a second. */
const PACE_MS = 550;
/** How long to wait when Resend is down, busy or refusing the key, before trying again. */
const OUTAGE_WAIT_MS = 2 * 60_000;
/** Sent emails (and their HTML) are kept this long, then deleted. */
const KEEP_DAYS = 30;

export interface QueuedEmail {
  to: string;
  kind: string;
  userId?: string | null;
  subject: string;
  html: string;
  text: string;
  unsubscribeUrl?: string | null;
}

export async function queueEmail(email: QueuedEmail): Promise<void> {
  await prisma.emailOutbox.create({
    data: {
      to: email.to,
      kind: email.kind,
      userId: email.userId ?? null,
      subject: email.subject.slice(0, 300),
      html: email.html,
      text: email.text,
      unsubscribeUrl: email.unsubscribeUrl ?? null,
    },
  });
}

/**
 * Queue an invitation email. False when email isn't set up on this server (no RESEND_API_KEY or AUTH_URL): nothing is
 * kept, so turning email on later doesn't send old invitations. Never throws: an email must not break the invitation.
 */
export async function queueInviteEmail(input: Omit<InviteEmailInput, "origin" | "acceptUrl"> & { acceptPath: string }): Promise<boolean> {
  const origin = lensOrigin();
  if (!origin || !emailConfigured()) return false;
  try {
    const { acceptPath, ...rest } = input;
    const rendered = renderInviteEmail({ ...rest, origin, acceptUrl: `${origin}${acceptPath}` });
    await queueEmail({ to: input.to, kind: `invite_${input.role === "student" || input.role === "owner" ? input.role : "staff"}`, ...rendered });
    return true;
  } catch (e) {
    console.error("[email] couldn't queue an invitation", { error: e instanceof Error ? e.name : "unknown" });
    return false;
  }
}

/**
 * Queue the email for a Lens Academic request that was not approved and was sent without signing in (no account, so
 * no bell). Same rules as invitations: false when email isn't set up here, and never throws.
 */
export async function queueAcademicRejectionEmail(input: Omit<AcademicRejectionEmailInput, "origin">): Promise<boolean> {
  const origin = lensOrigin();
  if (!origin || !emailConfigured()) return false;
  try {
    await queueEmail({ to: input.to, kind: "academic_request_rejected", ...renderAcademicRejectionEmail({ ...input, origin }) });
    return true;
  } catch (e) {
    console.error("[email] couldn't queue a Lens Academic rejection", { error: e instanceof Error ? e.name : "unknown" });
    return false;
  }
}

// â”€â”€ 1. Notifications into emails â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

interface ClaimedNotification {
  id: string;
  userId: string;
  type: string;
  text: string;
  createdAt: Date;
}

/** Group claimed notifications by account (exported for the tests). */
export function groupByUser(rows: ClaimedNotification[]): Map<string, UpdateItem[]> {
  const out = new Map<string, UpdateItem[]>();
  for (const r of rows) {
    const list = out.get(r.userId) ?? [];
    list.push({ type: r.type, text: r.text, createdAt: r.createdAt });
    out.set(r.userId, list);
  }
  return out;
}

export async function collectUpdates(): Promise<number> {
  const origin = lensOrigin();
  if (!origin || !emailConfigured()) return 0;

  // Claim the updates of up to 100 people who've been quiet for a minute (or waited 10 minutes in a long burst).
  // Timestamps are stored as UTC without a zone, so "now" is compared in UTC too.
  const claimed = await prisma.$queryRaw<ClaimedNotification[]>`
    UPDATE "Notification" SET "emailedAt" = (now() AT TIME ZONE 'UTC')
    WHERE "id" IN (
      SELECT "id" FROM "Notification"
      WHERE "emailedAt" IS NULL
        AND "createdAt" > (now() AT TIME ZONE 'UTC') - interval '6 hours'
        AND "userId" IN (
          SELECT "userId" FROM "Notification"
          WHERE "emailedAt" IS NULL AND "createdAt" > (now() AT TIME ZONE 'UTC') - interval '6 hours'
          GROUP BY "userId"
          HAVING max("createdAt") < (now() AT TIME ZONE 'UTC') - interval '60 seconds'
              OR min("createdAt") < (now() AT TIME ZONE 'UTC') - interval '10 minutes'
          LIMIT 100
        )
      FOR UPDATE SKIP LOCKED
    )
    RETURNING "id", "userId", "type", "text", "createdAt"`;
  if (!claimed.length) return 0;

  const byUser = groupByUser(claimed);
  const users = await prisma.user.findMany({
    where: { id: { in: [...byUser.keys()] } },
    select: { id: true, email: true, displayName: true, notificationEmails: true },
  });

  let queued = 0;
  for (const user of users) {
    const items = byUser.get(user.id);
    if (!items?.length || !user.notificationEmails || !/^[^\s@]+@[^\s@]+$/.test(user.email)) continue;
    try {
      const unsub = unsubscribeUrl(origin, user.id) ?? `${origin}/profile`;
      const rendered = renderUpdatesEmail({ origin, to: user.email, name: user.displayName, items, unsubscribeUrl: unsub });
      await queueEmail({ to: user.email, kind: "updates", userId: user.id, unsubscribeUrl: unsub, ...rendered });
      queued++;
    } catch (e) {
      // Put them back, so the next run tries again (inside the 6 hours).
      const ids = claimed.filter((c) => c.userId === user.id).map((c) => c.id);
      await prisma.notification.updateMany({ where: { id: { in: ids } }, data: { emailedAt: null } }).catch(() => undefined);
      console.error("[email] couldn't queue updates", { error: e instanceof Error ? e.name : "unknown" });
    }
  }
  return queued;
}

// â”€â”€ 2. Queued emails to Resend â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/** Minutes to wait before try number `attempts + 1`: 1, 2, 4, 8, 16, then 32. */
export function backoffMinutes(attempts: number): number {
  return Math.min(32, 2 ** Math.max(0, attempts - 1));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function sendQueued(limit = 40): Promise<{ sent: number; failed: number }> {
  const result = { sent: 0, failed: 0 };
  if (!emailConfigured()) return result;

  const claimed = await prisma.$queryRaw<{ id: string }[]>`
    UPDATE "EmailOutbox" SET "nextAttemptAt" = (now() AT TIME ZONE 'UTC') + ${LEASE}::interval
    WHERE "id" IN (
      SELECT "id" FROM "EmailOutbox"
      WHERE "sentAt" IS NULL AND "failedAt" IS NULL AND "nextAttemptAt" <= (now() AT TIME ZONE 'UTC')
      ORDER BY "createdAt"
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING "id"`;

  for (let i = 0; i < claimed.length; i++) {
    const row = await prisma.emailOutbox.findUnique({ where: { id: claimed[i].id } });
    if (!row || row.sentAt) continue;
    if (i > 0) await sleep(PACE_MS);

    const r = await sendEmail({
      to: row.to,
      subject: row.subject,
      html: row.html,
      text: row.text,
      idempotencyKey: `lens-${row.id}`,
      unsubscribeUrl: row.unsubscribeUrl,
    });
    const attempts = row.attempts + 1;
    if (r.ok) {
      await prisma.emailOutbox.update({ where: { id: row.id }, data: { sentAt: new Date(), attempts, providerId: r.id, lastError: null } });
      result.sent++;
      continue;
    }

    result.failed++;
    if (r.stop) {
      // Resend is busy, down or refusing the key: that says nothing about this email, so the try isn't counted
      // against it (an outage longer than the back-off used to mark every queued email failed for good). This one
      // and the rest wait for a later run.
      await prisma.emailOutbox.update({ where: { id: row.id }, data: { lastError: r.error, nextAttemptAt: new Date(Date.now() + OUTAGE_WAIT_MS) } });
      const rest = claimed.slice(i + 1).map((c) => c.id);
      if (rest.length) await prisma.emailOutbox.updateMany({ where: { id: { in: rest }, sentAt: null }, data: { nextAttemptAt: new Date(Date.now() + OUTAGE_WAIT_MS) } });
      console.error("[email] Resend refused; trying again later", { error: r.error });
      break;
    }
    const giveUp = !r.retry || attempts >= MAX_ATTEMPTS;
    await prisma.emailOutbox.update({
      where: { id: row.id },
      data: {
        attempts,
        lastError: r.error,
        ...(giveUp ? { failedAt: new Date() } : { nextAttemptAt: new Date(Date.now() + backoffMinutes(attempts) * 60_000) }),
      },
    });
  }
  return result;
}

/** Emails given up on can be put back in the queue with scripts/requeueEmails.ts. */

/** Delete emails sent (or given up on) more than 30 days ago: their HTML holds names and addresses. */
export async function pruneOutbox(): Promise<void> {
  const before = new Date(Date.now() - KEEP_DAYS * 86_400_000);
  await prisma.emailOutbox.deleteMany({ where: { OR: [{ sentAt: { lt: before } }, { failedAt: { lt: before } }] } });
}

// â”€â”€ The worker â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const TICK_MS = 30_000;
const worker = globalThis as unknown as { lensEmailWorker?: { timer: ReturnType<typeof setInterval>; busy: boolean; ticks: number } };

export async function emailTick(): Promise<void> {
  await collectUpdates();
  // NexBoard notices (legal documents, plan changes): queued here, sent with the rest just below
  const origin = lensOrigin();
  if (origin) await queueNexboardNotices(origin).catch((e) => console.error("[email] notices could not be queued", { error: e instanceof Error ? e.message : "unknown" }));
  await sendQueued();
}

/** Started once per server (instrumentation.ts). Does nothing when RESEND_API_KEY isn't set. */
export function startEmailWorker(): void {
  if (worker.lensEmailWorker) return;
  const state = { timer: undefined as unknown as ReturnType<typeof setInterval>, busy: false, ticks: 0 };
  state.timer = setInterval(async () => {
    if (state.busy || !emailConfigured()) return;
    state.busy = true;
    try {
      await emailTick();
      if (state.ticks++ % 120 === 0) await pruneOutbox(); // about once an hour
    } catch (e) {
      console.error("[email] worker run failed", { error: e instanceof Error ? e.name : "unknown", code: (e as { code?: unknown })?.code });
    } finally {
      state.busy = false;
    }
  }, TICK_MS);
  state.timer.unref?.();
  worker.lensEmailWorker = state;
}
