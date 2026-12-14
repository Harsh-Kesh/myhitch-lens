/**
 * Runs once when a Lens server starts (Next.js instrumentation). Starts the email worker (lib/email/outbox.ts) on the
 * Node.js server only; it does nothing until RESEND_API_KEY is set.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startEmailWorker } = await import("@/lib/email/outbox");
  startEmailWorker();
}
