import { prisma } from "@/lib/prisma";
import { verifyUnsubscribe } from "@/lib/email/unsubscribe";
import { escapeHtml } from "@/lib/email/templates";

/**
 * The "Stop these emails" link in every updates email (lib/email/unsubscribe.ts signs it).
 *
 * GET shows a page with one button, so a mail scanner that opens links can't unsubscribe anyone. POST turns the
 * emails off: the button, and inboxes' own one-click unsubscribe (RFC 8058, the List-Unsubscribe-Post header).
 * No login: the signature is the proof. Bell notifications in Lens carry on either way.
 */

const HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex",
  "Referrer-Policy": "no-referrer",
};

function page(title: string, body: string, status = 200): Response {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · MYHitch Lens</title>
<style>
body{margin:0;background:#f1f7fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a}
.card{max-width:440px;margin:12vh auto 0;background:#fff;border:1px solid #e2e8f0;border-radius:20px;overflow:hidden;box-shadow:0 10px 30px rgba(15,23,42,.06)}
.top{background:linear-gradient(135deg,#2da4df,#1a7fb4);color:#fff;padding:22px 26px;font-weight:800}
.in{padding:24px 26px 26px;line-height:1.55}
h1{font-size:20px;margin:0 0 8px}p{margin:0 0 14px;color:#52617a}
button,a.btn{display:inline-block;background:#2da4df;color:#fff;border:0;border-radius:12px;padding:12px 20px;font-weight:700;font-size:15px;cursor:pointer;text-decoration:none}
a{color:#1a7fb4}
</style></head><body><div class="card"><div class="top">MYHitch Lens</div><div class="in">${body}</div></div></body></html>`;
  return new Response(html, { status, headers: HEADERS });
}

function invalid(): Response {
  return page(
    "Link not valid",
    `<h1>This link isn't valid</h1><p>It may have been cut short. You can turn emails off any time in Lens, under Profile.</p><a class="btn" href="/profile">Open my profile</a>`,
    400,
  );
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const u = url.searchParams.get("u");
  const s = url.searchParams.get("s");
  if (!verifyUnsubscribe(u, s)) return invalid();
  const action = `/api/email/unsubscribe?${new URLSearchParams({ u: u!, s: s! }).toString()}`;
  return page(
    "Stop update emails",
    `<h1>Stop update emails?</h1><p>You won't get emails about your Lens updates any more. They'll still be under the bell in Lens, and you can turn emails back on in your profile.</p>
<form method="post" action="${escapeHtml(action)}"><button type="submit">Stop these emails</button></form>`,
  );
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  const u = url.searchParams.get("u");
  if (!verifyUnsubscribe(u, url.searchParams.get("s"))) return invalid();
  await prisma.user.updateMany({ where: { id: u! }, data: { notificationEmails: false } });
  return page(
    "Emails stopped",
    `<h1>Done: no more update emails</h1><p>Your updates will still be under the bell in Lens. Changed your mind? Turn them back on in your profile.</p><a class="btn" href="/profile">Open my profile</a>`,
  );
}
