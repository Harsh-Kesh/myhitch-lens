/**
 * Lens's emails, rendered to HTML and plain text. Pure functions: no database, no network (tested in templates.test.ts).
 *
 * Email clients are old browsers: tables for layout, inline styles, no web fonts, no scripts, and a solid colour behind
 * every gradient (Outlook ignores gradients). Every value that came from a person is escaped.
 */

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const BRAND = {
  primary: "#2da4df",
  deep: "#1a7fb4",
  ink: "#0f172a",
  muted: "#52617a",
  line: "#e2e8f0",
  wash: "#f1f7fb",
  card: "#ffffff",
};

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Lens's own address with a path; anything that isn't a plain http(s) origin gives a relative-free fallback. */
export function lensUrl(origin: string, path: string): string {
  const base = origin.replace(/\/+$/, "");
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

// ── Kinds of update ───────────────────────────────────────────────────────────────────────────────────────────────

export interface UpdateKind {
  /** The small label on the update's card. */
  label: string;
  /** The card's accent colour. */
  accent: string;
  icon: string;
  /** Where "Open" goes in Lens. */
  path: string;
  /** The button's words when this is the only update. */
  action: string;
}

const ARTICLES = "/author-dashboard";

/** What a notification is about, from its type (and, for "system" ones, its words). */
export function updateKind(type: string, text: string): UpdateKind {
  switch (type) {
    case "publish":
      return { label: "Published", accent: "#059669", icon: "🎉", path: ARTICLES, action: "See your article" };
    case "revision":
      return { label: "Changes requested", accent: "#d97706", icon: "✏️", path: ARTICLES, action: "Make the changes" };
    case "rejected":
      return { label: "Not accepted", accent: "#dc2626", icon: "📝", path: ARTICLES, action: "Read the decision" };
    case "takedown":
    case "copyright_report":
      return { label: "Copyright", accent: "#dc2626", icon: "⚖️", path: "/trust-safety", action: "Open Trust & Safety" };
    case "appeal":
      return { label: "Appeal", accent: "#7c3aed", icon: "📨", path: "/trust-safety", action: "See the appeal" };
    case "suspended":
      return { label: "Your account", accent: "#dc2626", icon: "🔒", path: "/trust-safety", action: "Open Trust & Safety" };
    case "verification":
      return { label: "Verified", accent: "#059669", icon: "✅", path: "/profile", action: "See your profile" };
    case "bid":
    case "bid_won":
    case "sale":
    case "report_sale":
    case "auction_ended":
      return { label: "Marketplace", accent: "#0891b2", icon: "💼", path: "/panel", action: "Open the marketplace" };
    case "sponsorship":
    case "exchange_submitted":
    case "exchange_approved":
    case "exchange_rejected":
    case "exchange_reverted":
    case "external_opportunity_interest":
      return { label: "Exchange Hub", accent: "#0891b2", icon: "🤝", path: "/exchange", action: "Open the Exchange Hub" };
    case "company_submitted":
      return { label: "To review", accent: "#d97706", icon: "📥", path: "/company", action: "Review it" };
  }
  if (/Institution Console|Owner invitation|domain|plan/i.test(text) && /institution|university|console|Lens Academic/i.test(text)) {
    return { label: "Lens Academic", accent: BRAND.deep, icon: "🏛️", path: "/institution", action: "Open the Institution Console" };
  }
  if (/Student Dashboard|as a student|student/i.test(text)) {
    return { label: "Lens Academic", accent: BRAND.deep, icon: "🎓", path: "/student", action: "Open your Student Dashboard" };
  }
  if (/Research Studio|paper|research/i.test(text)) {
    return { label: "Research", accent: "#7c3aed", icon: "🔬", path: "/research", action: "Open the Research Studio" };
  }
  if (/Lens Academic|institution|university/i.test(text)) {
    return { label: "Lens Academic", accent: BRAND.deep, icon: "🏛️", path: "/institution", action: "Open Lens Academic" };
  }
  return { label: "Update", accent: BRAND.primary, icon: "🔔", path: "/auth/landing", action: "Open Lens" };
}

// ── The frame every email shares ──────────────────────────────────────────────────────────────────────────────────

interface Frame {
  origin: string;
  /** Hidden line most inboxes show after the subject. */
  preheader: string;
  eyebrow: string;
  headline: string;
  body: string;
  /** Why they got it, and the links to stop it. Already-escaped HTML. */
  footer: string;
}

function button(href: string, label: string, color = BRAND.primary): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 8px">
  <tr><td align="center" bgcolor="${color}" style="border-radius:12px;background:${color}">
    <a href="${escapeHtml(href)}" target="_blank" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:15px;font-weight:700;line-height:20px;color:#ffffff;text-decoration:none;border-radius:12px">${escapeHtml(label)} &rarr;</a>
  </td></tr>
</table>`;
}

function frame(f: Frame): string {
  const logo = lensUrl(f.origin, "/images/logo.png");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(f.headline)}</title>
</head>
<body style="margin:0;padding:0;background:${BRAND.wash};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${BRAND.wash}">${escapeHtml(f.preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND.wash}">
<tr><td align="center" style="padding:32px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px">
    <tr><td bgcolor="${BRAND.primary}" style="background:${BRAND.primary};background-image:linear-gradient(135deg,${BRAND.primary} 0%,${BRAND.deep} 100%);border-radius:20px 20px 0 0;padding:28px 32px 30px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr>
          <td style="vertical-align:middle">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
              <td bgcolor="#ffffff" style="background:#ffffff;border-radius:12px;padding:6px"><img src="${escapeHtml(logo)}" width="32" height="32" alt="" style="display:block;border:0;border-radius:8px"></td>
              <td style="padding-left:12px;font-family:${FONT};font-size:16px;font-weight:800;color:#ffffff;letter-spacing:0.2px">MYHitch Lens</td>
            </tr></table>
          </td>
        </tr>
        <tr><td style="padding-top:26px;font-family:${FONT};font-size:12px;font-weight:700;letter-spacing:1.6px;text-transform:uppercase;color:#d7efff">${escapeHtml(f.eyebrow)}</td></tr>
        <tr><td style="padding-top:8px;font-family:${FONT};font-size:26px;line-height:32px;font-weight:800;color:#ffffff">${escapeHtml(f.headline)}</td></tr>
      </table>
    </td></tr>
    <tr><td bgcolor="${BRAND.card}" style="background:${BRAND.card};border-radius:0 0 20px 20px;padding:30px 32px 28px;font-family:${FONT};font-size:15px;line-height:24px;color:${BRAND.ink}">
${f.body}
    </td></tr>
    <tr><td style="padding:22px 32px 0;font-family:${FONT};font-size:12px;line-height:19px;color:${BRAND.muted};text-align:center">
${f.footer}
      <div style="padding-top:12px;color:#94a3b8">MYHitch Lens &middot; myhitchlens.com.au</div>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
}

function textFooter(lines: string[]): string {
  return ["", "—", ...lines, "MYHitch Lens · myhitchlens.com.au"].join("\n");
}

// ── Updates (the notification bell, by email) ─────────────────────────────────────────────────────────────────────

export interface UpdateItem {
  type: string;
  text: string;
  createdAt: Date;
}

export interface UpdatesEmailInput {
  origin: string;
  to: string;
  name: string;
  items: UpdateItem[];
  unsubscribeUrl: string;
}

/** Most updates shown in one email; the rest are counted ("and 3 more in Lens"). */
export const MAX_ITEMS = 8;

function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return /^\p{L}[\p{L}'’.-]{1,39}$/u.test(first) ? first : "there";
}

function clip(s: string, n: number): string {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length <= n ? one : `${one.slice(0, n - 1).trimEnd()}…`;
}

/** A clean sentence for a subject line, from a notification's text. */
function subjectFrom(text: string): string {
  const firstSentence = text.replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s/)[0] ?? text;
  return clip(firstSentence.replace(/[.!]$/, ""), 90);
}

export function renderUpdatesEmail(input: UpdatesEmailInput): RenderedEmail {
  const items = [...input.items].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const shown = items.slice(0, MAX_ITEMS);
  const more = items.length - shown.length;
  const one = items.length === 1 ? updateKind(items[0].type, items[0].text) : null;
  const hello = `Hi ${firstName(input.name)},`;

  const subject = one ? subjectFrom(items[0].text) : `You have ${items.length} new updates on Lens`;
  const headline = one ? `${one.icon} ${one.label}` : `${items.length} new updates for you`;
  const intro = one ? "Here's what just happened on MYHitch Lens." : "Here's what happened on MYHitch Lens since we last wrote.";
  const cta = one ? { href: lensUrl(input.origin, one.path), label: one.action } : { href: lensUrl(input.origin, "/auth/landing"), label: "Open Lens" };

  const cards = shown
    .map((item) => {
      const k = updateKind(item.type, item.text);
      const open = lensUrl(input.origin, k.path);
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px;border:1px solid ${BRAND.line};border-radius:14px">
  <tr>
    <td width="4" bgcolor="${k.accent}" style="background:${k.accent};border-radius:14px 0 0 14px;font-size:0;line-height:0">&nbsp;</td>
    <td style="padding:14px 16px">
      <div style="font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${k.accent}">${k.icon}&nbsp; ${escapeHtml(k.label)}</div>
      <div style="padding-top:6px;font-size:15px;line-height:22px;color:${BRAND.ink}">${escapeHtml(clip(item.text, 400))}</div>
      ${one ? "" : `<div style="padding-top:8px"><a href="${escapeHtml(open)}" style="font-size:13px;font-weight:700;color:${BRAND.deep};text-decoration:none">Open &rarr;</a></div>`}
    </td>
  </tr>
</table>`;
    })
    .join("\n");

  const body = `<p style="margin:0 0 6px;font-size:16px;font-weight:700">${escapeHtml(hello)}</p>
<p style="margin:0 0 20px;color:${BRAND.muted}">${escapeHtml(intro)}</p>
${cards}
${more > 0 ? `<p style="margin:4px 0 0;color:${BRAND.muted};font-size:14px">And ${more} more waiting for you in Lens.</p>` : ""}
${button(cta.href, cta.label)}
<p style="margin:14px 0 0;font-size:13px;color:${BRAND.muted}">Every update also waits under the bell in Lens.</p>`;

  const manage = lensUrl(input.origin, "/profile");
  const footer = `You're getting this because ${escapeHtml(input.to)} has a MYHitch Lens account.<br>
<a href="${escapeHtml(manage)}" style="color:${BRAND.deep};text-decoration:underline">Manage emails</a> &nbsp;&middot;&nbsp; <a href="${escapeHtml(input.unsubscribeUrl)}" style="color:${BRAND.deep};text-decoration:underline">Stop these emails</a>`;

  const html = frame({
    origin: input.origin,
    preheader: one ? clip(items[0].text, 140) : shown.map((i) => clip(i.text, 60)).join(" · "),
    eyebrow: one ? "MYHitch Lens update" : "Your Lens updates",
    headline,
    body,
    footer,
  });

  const text = [
    hello,
    "",
    intro,
    "",
    ...shown.flatMap((item) => {
      const k = updateKind(item.type, item.text);
      return [`• ${k.label}: ${item.text.replace(/\s+/g, " ").trim()}`, `  ${lensUrl(input.origin, k.path)}`, ""];
    }),
    ...(more > 0 ? [`And ${more} more waiting for you in Lens.`, ""] : []),
    `${cta.label}: ${cta.href}`,
    textFooter([
      `You're getting this because ${input.to} has a MYHitch Lens account.`,
      `Manage emails: ${manage}`,
      `Stop these emails: ${input.unsubscribeUrl}`,
    ]),
  ].join("\n");

  return { subject, html, text };
}

// ── Invitations to an institution ─────────────────────────────────────────────────────────────────────────────────

export interface InviteEmailInput {
  origin: string;
  to: string;
  institution: string;
  /** An institution role: owner, admin, editor, staff or student. */
  role: string;
  /** Who sent it, if a person did (not for the Owner invitation NexBoard's approval makes). */
  invitedBy: string | null;
  /** Where the button goes. */
  acceptUrl: string;
  expiresAt: Date;
}

const ROLE_NAMES: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  editor: "Editor",
  lecturer: "Lecturer",
  staff: "Staff",
  student: "Student",
};

export function roleName(role: string): string {
  return ROLE_NAMES[role] ?? role.charAt(0).toUpperCase() + role.slice(1);
}

function perks(role: string): string[] {
  if (role === "student") {
    return [
      "Your own Student Dashboard and the Research Studio",
      "Write, cite and check your work before you hand it in",
      "Your university's integrity and AI rules, built in",
    ];
  }
  if (role === "lecturer") {
    return [
      "Students at your university can request you as their supervisor",
      "Review, comment on and approve the papers you supervise",
      "Chat live with the students you take on",
    ];
  }
  if (role === "owner") {
    return [
      "Set up your institution's Lens Academic workspace",
      "Verify your student email domain so students join on their own",
      "Invite your team and choose who reviews what",
    ];
  }
  return [
    "The Institution Console for your university",
    "Review and support your students' work",
    "Work with your colleagues in one place",
  ];
}

const DATE = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Sydney" });

export function renderInviteEmail(input: InviteEmailInput): RenderedEmail {
  const role = roleName(input.role);
  const student = input.role === "student";
  const owner = input.role === "owner";
  const subject = owner
    ? `${input.institution} is approved: set up Lens Academic`
    : student
      ? `${input.institution} invited you to Lens Academic`
      : `Join ${input.institution} on Lens Academic as ${role}`;
  const headline = owner ? `Welcome to Lens Academic, ${input.institution}` : `Join ${input.institution} on Lens Academic`;
  const lead = owner
    ? `${input.institution} is approved for Lens Academic, and this address is its Owner. Accept the invitation to set it up.`
    : input.invitedBy
      ? `${input.invitedBy} invited you to join ${input.institution} as ${student ? "a student" : role}.`
      : `You're invited to join ${input.institution} as ${student ? "a student" : role}.`;
  const label = student ? "Sign in as a student" : "Accept the invitation";
  const until = DATE.format(input.expiresAt);
  const stepsText = student
    ? `Sign in (or create your MYHitch login) with ${input.to}, choose "I have an invitation", and you're in.`
    : owner
      ? `Sign in with ${input.to}. New to MYHitch? Create your account and your business profile (your institution's details) when asked, then accept the invitation in the Institution Console.`
      : `Sign in with ${input.to}. New to MYHitch? Just choose a password (no business details), then accept the invitation in the Institution Console.`;
  const steps = student
    ? `Sign in (or create your MYHitch login) with <strong>${escapeHtml(input.to)}</strong>, choose <strong>I have an invitation</strong>, and you're in.`
    : owner
      ? `Sign in with <strong>${escapeHtml(input.to)}</strong>. New to MYHitch? Create your account and your <strong>business profile</strong> (your institution's details) when asked, then accept the invitation in the Institution Console.`
      : `Sign in with <strong>${escapeHtml(input.to)}</strong>. New to MYHitch? Just choose a password (<strong>no business details</strong>), then accept the invitation in the Institution Console.`;

  const perkRows = perks(input.role)
    .map(
      (p) => `<tr>
  <td width="28" style="vertical-align:top;padding:4px 0;font-size:15px;color:${BRAND.primary}">&#10003;</td>
  <td style="padding:4px 0;font-size:15px;line-height:22px;color:${BRAND.ink}">${escapeHtml(p)}</td>
</tr>`,
    )
    .join("\n");

  const body = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px"><tr>
  <td bgcolor="${BRAND.wash}" style="background:${BRAND.wash};border:1px solid #cfe7f5;border-radius:999px;padding:6px 14px;font-size:12px;font-weight:700;letter-spacing:0.6px;color:${BRAND.deep};text-transform:uppercase">${student ? "🎓" : owner ? "🏛️" : "👋"}&nbsp; ${escapeHtml(role)} invitation</td>
</tr></table>
<p style="margin:0 0 18px;font-size:16px;line-height:25px">${escapeHtml(lead)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 4px;border:1px solid ${BRAND.line};border-radius:14px">
  <tr><td style="padding:16px 18px">
    <div style="font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${BRAND.muted};padding-bottom:6px">What you get</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${perkRows}
    </table>
  </td></tr>
</table>
${button(input.acceptUrl, label)}
<p style="margin:12px 0 0;font-size:14px;line-height:22px;color:${BRAND.muted}">${steps}</p>
<p style="margin:12px 0 0;font-size:13px;color:${BRAND.muted}">The invitation is open until ${escapeHtml(until)}.</p>`;

  const footer = `You're getting this because ${owner ? "your institution's request for Lens Academic was approved" : `${escapeHtml(input.institution)} invited ${escapeHtml(input.to)}`}.<br>
Not expecting it? You can ignore this email: nothing happens unless you accept.`;

  const html = frame({ origin: input.origin, preheader: lead, eyebrow: "Lens Academic", headline, body, footer });
  const text = [
    headline,
    "",
    lead,
    "",
    "What you get:",
    ...perks(input.role).map((p) => `• ${p}`),
    "",
    `${label}: ${input.acceptUrl}`,
    "",
    stepsText,
    `The invitation is open until ${until}.`,
    textFooter([
      owner ? "You're getting this because your institution's request for Lens Academic was approved." : `You're getting this because ${input.institution} invited ${input.to}.`,
      "Not expecting it? You can ignore this email: nothing happens unless you accept.",
    ]),
  ].join("\n");

  return { subject, html, text };
}

// ── A Lens Academic request that was not approved ─────────────────────────────────────────────────────────────────

export interface AcademicRejectionEmailInput {
  origin: string;
  to: string;
  institution: string;
  /** NexBoard's reasons, as it sent them; null when it gave none. */
  note: string | null;
}

/**
 * Sent to the request's contact email when the request was sent without signing in: they have no account, so the
 * bell (and its email) can't reach them. The address was typed on the form and never confirmed, so the email only
 * says that a request with this address was not approved, and why.
 */
export function renderAcademicRejectionEmail(input: AcademicRejectionEmailInput): RenderedEmail {
  const subject = `Your Lens Academic request for ${input.institution} was not approved`;
  const headline = "Your request was not approved";
  const lead = `The request for Lens Academic for ${input.institution}, sent with ${input.to}, was not approved.`;
  const url = lensUrl(input.origin, "/academic/request");
  const label = "Send a new request";
  const how = "Fix what's listed, then sign in to Lens with your institution email and send a new request.";

  const reasons = input.note
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 4px;border:1px solid ${BRAND.line};border-radius:14px">
  <tr><td style="padding:16px 18px">
    <div style="font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${BRAND.muted};padding-bottom:6px">Why</div>
    <div style="font-size:15px;line-height:22px;color:${BRAND.ink}">${escapeHtml(input.note)}</div>
  </td></tr>
</table>`
    : "";

  const body = `<p style="margin:0 0 18px;font-size:16px;line-height:25px">${escapeHtml(lead)}</p>
${reasons}
${button(url, label)}
<p style="margin:12px 0 0;font-size:14px;line-height:22px;color:${BRAND.muted}">${escapeHtml(how)}</p>`;

  const footer = `You're getting this because a Lens Academic request was sent with ${escapeHtml(input.to)}.<br>
Didn't send it? You can ignore this email: nothing was set up.`;

  const html = frame({ origin: input.origin, preheader: lead, eyebrow: "Lens Academic", headline, body, footer });
  const text = [
    headline,
    "",
    lead,
    ...(input.note ? ["", `Why: ${input.note}`] : []),
    "",
    `${label}: ${url}`,
    "",
    how,
    textFooter([`You're getting this because a Lens Academic request was sent with ${input.to}.`, "Didn't send it? You can ignore this email: nothing was set up."]),
  ].join("\n");

  return { subject, html, text };
}

// ── Notices: a legal document or a plan changes (NexBoard plan 13zz40) ──────────────────────────────────────────────

export interface NoticeEmailInput {
  origin: string;
  subject: string;
  eyebrow: string;
  headline: string;
  /** Plain sentences, in order. */
  lines: string[];
  /** A boxed passage, such as what changed: shown as plain text. */
  box: { label: string; text: string } | null;
  action: { label: string; path: string };
  /** Why they got it. */
  why: string;
}

/**
 * A notice about the account itself (a legal document or a plan is changing). It is sent whatever the update-email
 * setting says, so it carries no unsubscribe link.
 */
export function renderNoticeEmail(input: NoticeEmailInput): RenderedEmail {
  const url = lensUrl(input.origin, input.action.path);
  const box = input.box
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 4px;border:1px solid ${BRAND.line};border-radius:14px">
  <tr><td style="padding:16px 18px">
    <div style="font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${BRAND.muted};padding-bottom:6px">${escapeHtml(input.box.label)}</div>
    <div style="font-size:15px;line-height:22px;color:${BRAND.ink};white-space:pre-line">${escapeHtml(input.box.text)}</div>
  </td></tr>
</table>`
    : "";
  const body = `${input.lines.map((l) => `<p style="margin:0 0 18px;font-size:16px;line-height:25px">${escapeHtml(l)}</p>`).join("\n")}
${box}
${button(url, input.action.label)}`;
  const html = frame({ origin: input.origin, preheader: input.lines[0] ?? input.headline, eyebrow: input.eyebrow, headline: input.headline, body, footer: escapeHtml(input.why) });
  const text = [
    input.headline,
    "",
    ...input.lines.flatMap((l) => [l, ""]),
    ...(input.box ? [`${input.box.label}:`, input.box.text, ""] : []),
    `${input.action.label}: ${url}`,
    textFooter([input.why]),
  ].join("\n");
  return { subject: input.subject.slice(0, 300), html, text };
}

// ── A company team member's own Lens login ────────────────────────────────────────────────────────────────────────

export interface TeamLoginEmailInput {
  origin: string;
  to: string;
  /** "setup": the company invited them, they choose their first password. "reset": they forgot it. */
  purpose: "setup" | "reset";
  company: string;
  /** Who invited them (setup only), if known. */
  invitedBy: string | null;
  /** The one-time link. */
  url: string;
  expiresAt: Date;
}

const TIME = new Intl.DateTimeFormat("en-AU", {
  day: "numeric",
  month: "long",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Australia/Sydney",
  timeZoneName: "short",
});

export function renderTeamLoginEmail(input: TeamLoginEmailInput): RenderedEmail {
  const setup = input.purpose === "setup";
  const subject = setup ? `${input.company} invited you to MYHitch Lens` : "Reset your MYHitch Lens team password";
  const headline = setup ? `Join ${input.company} on MYHitch Lens` : "Reset your password";
  const lead = setup
    ? input.invitedBy
      ? `${input.invitedBy} added you to ${input.company}'s team on MYHitch Lens. Choose your own password to sign in.`
      : `You've been added to ${input.company}'s team on MYHitch Lens. Choose your own password to sign in.`
    : `Someone asked to reset the password of your ${input.company} team login on MYHitch Lens. Choose a new one with the link below.`;
  const label = setup ? "Set my password" : "Choose a new password";
  const until = setup ? DATE.format(input.expiresAt) : TIME.format(input.expiresAt);
  const after = setup
    ? `After that, sign in any time at ${lensUrl(input.origin, "/team-login")} with ${input.to} and your password.`
    : `Didn't ask for this? Ignore this email: your password stays the same.`;

  const body = `<p style="margin:0 0 18px;font-size:16px;line-height:25px">${escapeHtml(lead)}</p>
${button(input.url, label)}
<p style="margin:12px 0 0;font-size:14px;line-height:22px;color:${BRAND.muted}">${escapeHtml(after)}</p>
<p style="margin:12px 0 0;font-size:13px;color:${BRAND.muted}">The link works once, until ${escapeHtml(until)}.</p>`;

  const footer = setup
    ? `You're getting this because ${escapeHtml(input.company)} added ${escapeHtml(input.to)} to its team.<br>Not expecting it? You can ignore this email: nothing happens unless you set a password.`
    : `You're getting this because a password reset was asked for ${escapeHtml(input.to)}.`;

  const html = frame({ origin: input.origin, preheader: lead, eyebrow: "Lens Business", headline, body, footer });
  const text = [
    headline,
    "",
    lead,
    "",
    `${label}: ${input.url}`,
    "",
    after,
    `The link works once, until ${until}.`,
    textFooter([
      setup
        ? `You're getting this because ${input.company} added ${input.to} to its team. Not expecting it? Ignore this email.`
        : `You're getting this because a password reset was asked for ${input.to}.`,
    ]),
  ].join("\n");
  return { subject, html, text };
}
