"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { Button, buttonClasses } from "@/components/ui/Button";
import { dashCard, dashHeading } from "@/components/ui/DashboardKit";
import { formControl, formLabel } from "@/components/ui/Form";
import { ManageBusinessLink } from "@/components/ui/ManageBusinessLink";
import { Modal } from "@/components/ui/Modal";
import { ViewHeader } from "@/components/ui/ViewHeader";
import { cn } from "@/lib/cn";

import {
  approveCompanyArticle,
  changeExtraSeats,
  inviteSubAccount,
  rejectCompanyArticle,
  removeSubAccount,
  resendInviteLink,
  revokeInvite,
  sendMemberPasswordReset,
  submitCompanyArticle,
  updateMemberAccess,
  type LinkResult,
  type CompanyArticle,
  type CompanyInvite,
  type CompanyMember,
  type CompanyOverview,
  type CompanyReviewItem,
} from "./actions";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-AU", { timeZone: "Australia/Sydney" });
}

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  in_review: "Awaiting your editor's review",
  changes_requested: "Changes requested",
  published: "Published",
  rejected: "Rejected",
};

/** The company's page in the Business magazine, as page.tsx reads it (lib/businessMagazine.ts studioSummary). */
export interface MagazineSummary {
  label: string;
  status: "new" | "draft" | "submitted" | "changes_requested" | "approved";
  onBusiness: boolean;
  canEdit: boolean;
}

/** The pages an owner turns on for each team member (lib/companyArticles.ts CompanyAccess). */
type Access = { canWrite: boolean; canReview: boolean; canMagazine: boolean; canAnalytics: boolean };
const ACCESS_OPTIONS: { key: keyof Access; label: string; hint: string }[] = [
  { key: "canWrite", label: "Write articles", hint: "Write and submit company articles" },
  { key: "canReview", label: "Review & publish", hint: "Approve or reject the team's articles" },
  { key: "canMagazine", label: "Magazine page", hint: "Edit the company's page in the Business magazine" },
  { key: "canAnalytics", label: "Analytics", hint: "Reads and engagement of the company's articles" },
];
const accessOf = (a: Access): Access => ({ canWrite: a.canWrite, canReview: a.canReview, canMagazine: a.canMagazine, canAnalytics: a.canAnalytics });
const accessSummary = (a: Access) => ACCESS_OPTIONS.filter((o) => a[o.key]).map((o) => o.label).join(" · ") || "No pages yet";

const MAGAZINE_STATUS: Record<MagazineSummary["status"], string> = {
  new: "Not started",
  draft: "Draft, not sent yet",
  submitted: "With MYHitch for review",
  changes_requested: "MYHitch asked for changes",
  approved: "Approved for the issue",
};

export function CompanyDashboard({
  overview,
  articles,
  reviewQueue,
  magazine,
  authorAccount = false,
}: {
  overview: CompanyOverview;
  articles: CompanyArticle[];
  reviewQueue: CompanyReviewItem[];
  magazine: MagazineSummary | null;
  /** The viewer also has their own author account (an author who owns the company): their own articles stay there. */
  authorAccount?: boolean;
}) {
  return (
    <>
      <ViewHeader
        title={overview.orgName}
        subtitle={
          overview.isOwner && authorAccount
            ? "Manage your team and seats, and review your team's articles. Your own author articles stay in your Author Dashboard."
            : overview.isOwner
              ? "Manage your team, write articles and review your team's submissions. Your own articles are reviewed by your editor."
              : "Your company's workspace on MYHitch Lens: the pages your company's owner has given you."
        }
      />
      {!overview.isOwner && !overview.can.write && !overview.can.review && !overview.can.magazine && !overview.can.analytics && (
        <div className={cn(dashCard, "mb-6")}>
          <h3 className={dashHeading}>Nothing to open yet</h3>
          <p className="text-[13px] text-text-muted">
            Your company&apos;s owner hasn&apos;t given you any pages yet. Ask them to turn on what you need in their Company
            Dashboard.
          </p>
        </div>
      )}
      {!overview.isOwner && overview.can.analytics && (
        <div className={cn(dashCard, "mb-6 flex flex-wrap items-center justify-between gap-4")}>
          <div className="min-w-0">
            <h3 className={cn(dashHeading, "mb-1")}>Team analytics</h3>
            <p className="text-[13px] text-text-muted">Reads and engagement across your company&apos;s published articles.</p>
          </div>
          <Link href="/analytics" className={buttonClasses("secondary", "sm", "shrink-0")}>
            Open analytics
          </Link>
        </div>
      )}
      {magazine && <MagazinePanel magazine={magazine} />}
      {overview.isOwner && <OwnerPanel overview={overview} />}
      {overview.can.write && <AuthorPanel articles={articles} authorAccount={authorAccount} />}
      {overview.can.review && <EditorPanel queue={reviewQueue} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Business magazine page (Lens Business)
// ---------------------------------------------------------------------------

function MagazinePanel({ magazine }: { magazine: MagazineSummary }) {
  return (
    <div className={cn(dashCard, "mb-6 flex flex-wrap items-center justify-between gap-4")}>
      <div className="min-w-0">
        <h3 className={cn(dashHeading, "mb-1")}>Your magazine page</h3>
        <p className="text-[13px] text-text-muted">
          {magazine.onBusiness ? (
            <>
              Up to 4 fully designed pages of your own in the {magazine.label} MYHitch Lens Business magazine:{" "}
              <span className="font-semibold text-text-main">{MAGAZINE_STATUS[magazine.status]}</span>.
            </>
          ) : (
            "With Lens Business your company gets up to 4 pages of its own in the monthly Business magazine, designed in the Edit Studio."
          )}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {magazine.onBusiness && (
          <Link href="/company/magazine" className={buttonClasses("secondary", "sm")}>
            My own magazine
          </Link>
        )}
        <Link
          href={magazine.onBusiness ? "/company/magazine-page" : "/business"}
          className={buttonClasses(magazine.onBusiness ? "primary" : "secondary", "sm", "shrink-0")}
        >
          {!magazine.onBusiness ? "See Lens Business" : magazine.canEdit ? "Open Edit Studio" : "View the page"}
        </Link>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Owner: seats + team management
// ---------------------------------------------------------------------------

function OwnerPanel({ overview }: { overview: CompanyOverview }) {
  const router = useRouter();
  const [showAdd, setShowAdd] = useState(false);
  const [isPending, startTransition] = useTransition();

  function doRemove(member: CompanyMember) {
    if (!confirm(`Remove ${member.displayName} from the company? Their account is kept but loses company access.`)) return;
    startTransition(async () => {
      const res = await removeSubAccount(member.id);
      if ("error" in res) alert(res.error);
      else router.refresh();
    });
  }

  function doRevoke(invite: CompanyInvite) {
    if (!confirm(`Cancel the invitation for ${invite.email}?`)) return;
    startTransition(async () => {
      const res = await revokeInvite(invite.id);
      if ("error" in res) alert(res.error);
      else router.refresh();
    });
  }

  const seatsUsed = overview.members.length + overview.invites.length;
  const seatPrice = overview.plan.interval === "year" ? "AU$60 per user per year" : "AU$5 per user per month";

  function setExtra(next: number) {
    startTransition(async () => {
      const res = await changeExtraSeats(next);
      if ("error" in res) alert(res.error);
      else router.refresh();
    });
  }

  return (
    <>
      <div className={cn(dashCard, "mb-6")}>
        <div className="mb-2 flex items-center justify-between">
          <h3 className={dashHeading}>Company Details</h3>
          <ManageBusinessLink className="text-[12.5px] font-semibold text-primary hover:underline">
            Edit in MYHitch Business
          </ManageBusinessLink>
        </div>
        {overview.plan.onBusiness ? (
          <>
            <p className="text-[13px] text-text-muted">
              Lens Business: using <span className="font-semibold text-text-main">{seatsUsed}</span> of{" "}
              <span className="font-semibold text-text-main">{overview.seats}</span> seats (
              {overview.plan.includedSeats} included
              {overview.plan.extraSeats > 0 ? ` + ${overview.plan.extraSeats} extra` : ""}).
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px]">
              <span className="text-text-muted">Extra users ({seatPrice}):</span>
              <Button size="sm" variant="secondary" disabled={isPending || overview.plan.extraSeats === 0} onClick={() => setExtra(overview.plan.extraSeats - 1)}>
                −
              </Button>
              <span className="min-w-6 text-center font-semibold text-text-main">{overview.plan.extraSeats}</span>
              <Button size="sm" variant="secondary" disabled={isPending} onClick={() => setExtra(overview.plan.extraSeats + 1)}>
                +
              </Button>
            </div>
          </>
        ) : (
          <p className="text-[13px] text-text-muted">
            Your company isn&apos;t on a Lens Business plan. Team members already in your company keep their access, but
            adding more people needs{" "}
            <Link href="/business" className="font-semibold text-primary hover:underline">
              Lens Business
            </Link>
            .
          </p>
        )}
        <p className="mt-2 text-[13px] text-text-muted">
          Legal name:{" "}
          <span className="font-semibold text-text-main">{overview.orgName}</span>
        </p>
        <p className="mt-2 text-[13px] text-text-muted">
          ABN:{" "}
          <span className="font-semibold text-text-main">
            {overview.abn || "Not on file"}
          </span>
        </p>
        <p className="mt-2 text-[11.5px] text-text-muted">
          {overview.fromPortal
            ? "These details come from your MYHitch Business profile and can only be changed there."
            : "Showing the details we have on file. Once your business is approved in MYHitch Business, they are kept in sync with it."}
        </p>
      </div>

      <div className={dashCard}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className={dashHeading}>Team</h3>
          <Button
            size="sm"
            disabled={!overview.plan.onBusiness || seatsUsed >= overview.seats}
            onClick={() => setShowAdd(true)}
          >
            Add team member
          </Button>
        </div>

        <div className="flex flex-col gap-2">
          {overview.members.map((m) =>
            m.isAdmin ? (
              <div key={m.id} className="flex items-center justify-between rounded-lg border border-line bg-bg-primary p-3">
                <div>
                  <p className="text-[13.5px] font-semibold text-text-main">{m.displayName}</p>
                  <p className="text-[11.5px] text-text-muted">
                    @{m.username} · joined {formatDate(m.createdAt)}
                  </p>
                </div>
                <span className="rounded bg-bg-tertiary px-2 py-0.5 text-[10.5px] font-bold text-text-muted uppercase">Owner</span>
              </div>
            ) : (
              <MemberRow key={m.id} member={m} busy={isPending} onRemove={() => doRemove(m)} />
            ),
          )}
          {overview.invites.map((i) => (
            <InviteRow key={i.id} invite={i} busy={isPending} onCancel={() => doRevoke(i)} />
          ))}
        </div>
        <p className="mt-3 text-[11.5px] text-text-muted">
          Team members sign in at <span className="font-semibold text-text-main">/team-login</span> with their email and the
          password they chose. They only see the pages you turn on for them.
        </p>
      </div>

      {showAdd && <InviteModal onClose={() => setShowAdd(false)} />}
    </>
  );
}

function AccessPicker({ value, onChange, disabled }: { value: Access; onChange: (next: Access) => void; disabled?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-2 max-[480px]:grid-cols-1">
      {ACCESS_OPTIONS.map((o) => (
        <label
          key={o.key}
          className={cn(
            "flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-[12.5px] transition-colors",
            value[o.key] ? "border-primary/60 bg-primary-glow/40" : "border-line bg-bg-primary",
            disabled && "cursor-default opacity-60",
          )}
        >
          <input
            type="checkbox"
            className="mt-0.5 accent-primary"
            checked={value[o.key]}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, [o.key]: e.target.checked })}
          />
          <span>
            <span className="block font-semibold text-text-main">{o.label}</span>
            <span className="block text-[11.5px] text-text-muted">{o.hint}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

/** The set-password link after inviting or resending: emailed (when email is on here) and ready to copy. */
function LinkBox({ link, emailed, to }: { link: string; emailed: boolean; to: string }) {
  const [copied, setCopied] = useState(false);
  const full = link.startsWith("/") ? `${window.location.origin}${link}` : link;
  return (
    <div className="rounded-lg border border-success/40 bg-success/10 p-3 text-[12.5px]">
      <p className="mb-2 font-medium text-text-main">
        {emailed ? `We emailed ${to} a link to set their password.` : `Send ${to} this link to set their password.`} It works once,
        for a limited time.
      </p>
      <div className="flex gap-2">
        <input readOnly value={full} className={cn(formControl, "min-w-0 flex-1 text-[11.5px]")} onFocus={(e) => e.target.select()} />
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            void navigator.clipboard?.writeText(full).then(() => setCopied(true));
          }}
        >
          {copied ? "Copied" : "Copy link"}
        </Button>
      </div>
    </div>
  );
}

function MemberRow({ member, busy, onRemove }: { member: CompanyMember; busy: boolean; onRemove: () => void }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [access, setAccess] = useState<Access>(accessOf(member));
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [reset, setReset] = useState<LinkResult | null>(null);

  function save() {
    setError(null);
    startTransition(async () => {
      const res = await updateMemberAccess(member.id, access);
      if ("error" in res) setError(res.error);
      else {
        setEditing(false);
        router.refresh();
      }
    });
  }

  function sendReset() {
    setError(null);
    startTransition(async () => {
      const res = await sendMemberPasswordReset(member.id);
      if ("error" in res) setError(res.error);
      else setReset(res);
    });
  }

  return (
    <div className="rounded-lg border border-line bg-bg-primary p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13.5px] font-semibold text-text-main">{member.displayName}</p>
          <p className="text-[11.5px] text-text-muted">
            @{member.username} · joined {formatDate(member.createdAt)} · {member.teamLogin ? "team login" : "signs in with MYHitch"}
          </p>
          {!editing && <p className="mt-1 text-[11.5px] font-medium text-text-main">{accessSummary(member)}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!editing && (
            <Button size="sm" variant="secondary" disabled={busy || isPending} onClick={() => setEditing(true)}>
              Pages
            </Button>
          )}
          {member.teamLogin && (
            <Button size="sm" variant="secondary" disabled={busy || isPending} onClick={sendReset}>
              Reset password
            </Button>
          )}
          <Button size="sm" variant="secondary" disabled={busy || isPending} onClick={onRemove}>
            Remove
          </Button>
        </div>
      </div>
      {editing && (
        <div className="mt-3 flex flex-col gap-3">
          <AccessPicker value={access} onChange={setAccess} disabled={isPending} />
          <div className="flex gap-2">
            <Button size="sm" disabled={isPending} onClick={save}>
              {isPending ? "Saving..." : "Save pages"}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setAccess(accessOf(member));
                setEditing(false);
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
      {reset && "ok" in reset && (
        <div className="mt-3">
          <LinkBox link={reset.link} emailed={reset.emailed} to={member.displayName} />
        </div>
      )}
      {error && <p className="mt-2 text-[12px] text-danger">{error}</p>}
    </div>
  );
}

function InviteRow({ invite, busy, onCancel }: { invite: CompanyInvite; busy: boolean; onCancel: () => void }) {
  const [isPending, startTransition] = useTransition();
  const [sent, setSent] = useState<LinkResult | null>(null);

  function resend() {
    startTransition(async () => setSent(await resendInviteLink(invite.id)));
  }

  return (
    <div className="rounded-lg border border-dashed border-line bg-bg-primary p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13.5px] font-semibold text-text-main">{invite.displayName}</p>
          <p className="text-[11.5px] text-text-muted">
            {invite.email} · invited {formatDate(invite.createdAt)} · hasn&apos;t set a password yet
          </p>
          <p className="mt-1 text-[11.5px] font-medium text-text-main">{accessSummary(invite)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-bg-tertiary px-2 py-0.5 text-[10.5px] font-bold text-text-muted uppercase">Pending</span>
          <Button size="sm" variant="secondary" disabled={busy || isPending} onClick={resend}>
            {isPending ? "Sending..." : "New link"}
          </Button>
          <Button size="sm" variant="secondary" disabled={busy || isPending} onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </div>
      {sent && (
        <div className="mt-3">
          {"error" in sent ? (
            <p className="text-[12px] text-danger">{sent.error}</p>
          ) : (
            <LinkBox link={sent.link} emailed={sent.emailed} to={invite.email} />
          )}
        </div>
      )}
    </div>
  );
}

function InviteModal({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [access, setAccess] = useState<Access>({ canWrite: true, canReview: false, canMagazine: false, canAnalytics: false });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ link: string; emailed: boolean } | null>(null);

  function submit() {
    setError(null);
    startTransition(async () => {
      const res = await inviteSubAccount({ email, displayName, access });
      if ("error" in res) setError(res.error);
      else {
        setDone({ link: res.link, emailed: res.emailed });
        router.refresh();
      }
    });
  }

  return (
    <Modal onClose={onClose} className="w-[min(520px,94vw)]">
      <h3 className="mb-1 font-heading text-lg font-bold text-text-main">Add a team member</h3>
      <p className="mb-4 text-[12.5px] text-text-muted">
        They get their own login for your company: a link to choose a password, then they sign in at /team-login. They only see
        the pages you choose.
      </p>

      {done ? (
        <>
          <LinkBox link={done.link} emailed={done.emailed} to={email.trim()} />
          <div className="mt-4 flex justify-end">
            <Button onClick={onClose}>Done</Button>
          </div>
        </>
      ) : (
        <>
          <div className="mb-3">
            <label className={formLabel}>Name</label>
            <input className={formControl} maxLength={80} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          </div>
          <div className="mb-3">
            <label className={formLabel}>Email</label>
            <input type="email" className={formControl} value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="mb-5">
            <label className={formLabel}>Pages they can use</label>
            <AccessPicker value={access} onChange={setAccess} disabled={isPending} />
          </div>

          {error && <p className="mb-4 text-[12.5px] text-danger">{error}</p>}

          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={onClose}>
              Cancel
            </Button>
            <Button className="flex-1" disabled={isPending} onClick={submit}>
              {isPending ? "Adding..." : "Add and send link"}
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Author sub-account: a simple composer + their own submission history
// ---------------------------------------------------------------------------

function AuthorPanel({ articles, authorAccount }: { articles: CompanyArticle[]; authorAccount: boolean }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit() {
    setError(null);
    startTransition(async () => {
      const res = await submitCompanyArticle({ title, content });
      if ("error" in res) setError(res.error);
      else {
        setTitle("");
        setContent("");
        router.refresh();
      }
    });
  }

  return (
    <>
      <div className={cn(dashCard, "mb-6")}>
        <h3 className={dashHeading}>{authorAccount ? "Write a company article" : "Write an article"}</h3>
        {authorAccount && (
          <p className="-mt-2 mb-3 text-[12.5px] text-text-muted">
            Published under your company once one of your company&apos;s editors approves it. For your own articles, use{" "}
            <Link href="/submit-article" className="font-semibold text-primary hover:underline">
              Submit Article
            </Link>{" "}
            as usual.
          </p>
        )}
        <div className="mb-3">
          <label className={formLabel}>Title</label>
          <input className={formControl} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="mb-3">
          <label className={formLabel}>Content</label>
          <textarea rows={8} className={formControl} value={content} onChange={(e) => setContent(e.target.value)} />
        </div>
        {error && <p className="mb-3 text-[12.5px] text-danger">{error}</p>}
        <Button disabled={isPending} onClick={submit}>
          {isPending ? "Submitting..." : "Submit to your editor"}
        </Button>
      </div>

      <div className={dashCard}>
        <h3 className={dashHeading}>My Articles</h3>
        {articles.length === 0 ? (
          <p className="p-6 text-center text-[13px] text-text-muted">Nothing submitted yet.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {articles.map((a) => (
              <div key={a.id} className="flex items-center justify-between rounded-lg border border-line bg-bg-primary p-3">
                <p className="text-[13.5px] font-semibold text-text-main">{a.title}</p>
                <span className="text-[11.5px] text-text-muted">{STATUS_LABEL[a.status] ?? a.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Editor sub-account: their own company's review queue
// ---------------------------------------------------------------------------

function EditorPanel({ queue }: { queue: CompanyReviewItem[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [rejecting, setRejecting] = useState<CompanyReviewItem | null>(null);

  function approve(id: string) {
    startTransition(async () => {
      const res = await approveCompanyArticle(id);
      if ("error" in res) alert(res.error);
      else router.refresh();
    });
  }

  return (
    <div className={dashCard}>
      <h3 className={dashHeading}>Review Queue ({queue.length})</h3>
      {queue.length === 0 ? (
        <p className="p-8 text-center text-[13px] text-text-muted">Nothing awaiting review.</p>
      ) : (
        <div className="flex flex-col gap-4">
          {queue.map((item) => (
            <div key={item.id} className="rounded-lg border border-line bg-bg-primary p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-heading text-[15px] font-bold text-text-main">{item.title}</span>
                <span className="text-[11px] text-text-muted">{formatDate(item.submittedAt)}</span>
              </div>
              <p className="mb-3 text-[11.5px] text-text-muted">by {item.authorName}</p>
              <div className="flex gap-3">
                <Button size="sm" disabled={isPending} onClick={() => approve(item.id)}>
                  Approve &amp; Publish
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="border-[rgba(239,68,68,0.2)] text-danger"
                  disabled={isPending}
                  onClick={() => setRejecting(item)}
                >
                  Reject
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {rejecting && <RejectModal item={rejecting} onClose={() => setRejecting(null)} />}
    </div>
  );
}

function RejectModal({ item, onClose }: { item: CompanyReviewItem; onClose: () => void }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [reason, setReason] = useState("");

  function submit() {
    startTransition(async () => {
      const res = await rejectCompanyArticle(item.id, reason);
      if ("error" in res) alert(res.error);
      else {
        onClose();
        router.refresh();
      }
    });
  }

  return (
    <Modal onClose={onClose} className="w-[min(420px,92vw)]">
      <h3 className="mb-1 font-heading text-lg font-bold text-text-main">Reject &quot;{item.title}&quot;</h3>
      <p className="mb-4 text-[12.5px] text-text-muted">The author will see this reason.</p>
      <textarea
        rows={4}
        className={cn(formControl, "mb-5")}
        placeholder="Why is this being rejected?"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      <div className="flex gap-3">
        <Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
        <Button
          className="flex-1 border-[rgba(239,68,68,0.2)] bg-danger text-white hover:bg-danger"
          disabled={isPending || !reason.trim()}
          onClick={submit}
        >
          {isPending ? "Rejecting..." : "Reject"}
        </Button>
      </div>
    </Modal>
  );
}
