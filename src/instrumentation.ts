/**
 * Runs once when a Lens server starts (Next.js instrumentation), on the Node.js server only. Starts the email worker
 * (lib/email/outbox.ts, which does nothing until RESEND_API_KEY is set) and the jobs worker that publishes scheduled
 * articles when their time comes (lib/scheduledPublishing.ts).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startEmailWorker } = await import("@/lib/email/outbox");
  startEmailWorker();
  const { startJobsWorker } = await import("@/lib/scheduledPublishing");
  startJobsWorker();
}
