"use server";

import { escapeHtml } from "@/lib/email/templates";
import { queueEmail } from "@/lib/email/outbox";
import { emailConfigured } from "@/lib/email/resend";
import { prisma } from "@/lib/prisma";

/**
 * The public contact form. Messages are emailed to CONTACT_INBOX through the email outbox (Resend). Anyone can post
 * here, so there's a hidden honeypot field, length limits, and a cap on messages per hour for the whole site, so the
 * inbox can't be flooded.
 */

/** Keys match the form's topic list (contact/page.tsx). */
const CONTACT_TOPICS = {
  vetting: "Author verification",
  corporate: "Company accounts & API access",
  support: "Policy & dispute support",
  general: "Partnerships & general",
} as const;

const MAX_PER_HOUR = 20;

export type ContactResult = { ok: true } | { ok: false; error: string };

function clean(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max) : "";
}

export async function sendContactMessage(input: { name: unknown; email: unknown; topic: unknown; message: unknown; website?: unknown }): Promise<ContactResult> {
  // Bots fill every field; people never see this one. Pretend it worked.
  if (clean(input.website, 200)) return { ok: true };

  const inbox = (process.env.CONTACT_INBOX || "").trim();
  if (!inbox || !emailConfigured()) return { ok: false, error: "The contact form isn't available right now. Please try again later." };

  const name = clean(input.name, 120).replace(/\s+/g, " ");
  const email = clean(input.email, 254).toLowerCase();
  const message = clean(input.message, 5000);
  const topic = typeof input.topic === "string" && input.topic in CONTACT_TOPICS ? CONTACT_TOPICS[input.topic as keyof typeof CONTACT_TOPICS] : CONTACT_TOPICS.general;
  if (!name) return { ok: false, error: "Enter your name." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "Enter a valid email address." };
  if (message.length < 10) return { ok: false, error: "Tell us a little more in your message." };

  const recent = await prisma.emailOutbox.count({ where: { kind: "contact", createdAt: { gte: new Date(Date.now() - 3600_000) } } });
  if (recent >= MAX_PER_HOUR) return { ok: false, error: "We're receiving a lot of messages right now. Please try again in an hour." };

  const text = `New message from the Lens contact form\n\nTopic: ${topic}\nName: ${name}\nEmail: ${email}\n\n${message}\n\nReply to ${email} to answer.`;
  const html =
    `<p><strong>New message from the Lens contact form</strong></p>` +
    `<p>Topic: ${escapeHtml(topic)}<br>Name: ${escapeHtml(name)}<br>Email: ${escapeHtml(email)}</p>` +
    `<p style="white-space:pre-wrap">${escapeHtml(message)}</p>` +
    `<p>Reply to ${escapeHtml(email)} to answer.</p>`;
  await queueEmail({ to: inbox, kind: "contact", subject: `Lens contact: ${topic} — ${name}`, html, text });
  return { ok: true };
}
