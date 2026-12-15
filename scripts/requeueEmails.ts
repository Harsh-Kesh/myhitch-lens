/**
 * Put emails the outbox gave up on back in the queue, for example after a Resend outage marked them failed.
 * Each gets a fresh set of tries; the email worker sends them within a minute (with the same Idempotency-Key, so an
 * email Resend did accept is never sent twice).
 *
 *   npx tsx scripts/requeueEmails.ts <days> [kind] [--dry-run]
 *
 * <days>: emails that failed in the last this many days (1 to 30). [kind]: only this kind, e.g. "invite".
 */
import { existsSync } from "node:fs";
import { createPrismaClient } from "../src/lib/prismaClient";

// Prisma 7 no longer reads .env by itself; a variable already set wins over the file.
if (existsSync(".env")) process.loadEnvFile(".env");
const prisma = createPrismaClient();
async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const [rawDays, kind] = args.filter((a) => !a.startsWith("--"));
  const days = Number(rawDays);
  if (!Number.isInteger(days) || days < 1 || days > 30) {
    console.error("Usage: npx tsx scripts/requeueEmails.ts <days 1-30> [kind] [--dry-run]");
    process.exitCode = 1;
    return;
  }
  const where = { sentAt: null, failedAt: { gte: new Date(Date.now() - days * 86_400_000) }, ...(kind ? { kind } : {}) };
  const count = await prisma.emailOutbox.count({ where });
  console.log(`${count} failed email(s) in the last ${days} day(s)${kind ? ` of kind "${kind}"` : ""}${dryRun ? "  [dry run, nothing written]" : ""}`);
  if (dryRun || count === 0) return;
  const r = await prisma.emailOutbox.updateMany({ where, data: { failedAt: null, attempts: 0, nextAttemptAt: new Date() } });
  console.log(`Re-queued ${r.count}.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
