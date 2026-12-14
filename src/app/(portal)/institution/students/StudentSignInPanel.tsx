"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type ChangeEvent } from "react";

import { Button } from "@/components/ui/Button";
import { dashCard, dashHeading } from "@/components/ui/DashboardKit";
import { formControl, formLabel } from "@/components/ui/Form";
import { cn } from "@/lib/cn";
import type { PendingStudent } from "@/lib/studentSignIn";
import { LocalTime } from "@/components/ui/LocalTime";

import { approvePendingStudent, createStudentAccountList, declinePendingStudent, inviteStudentList, saveStudentJoinApproval } from "../actions";

type Run = { pending: boolean; error: string | null; notice: string | null; run: (fn: () => Promise<{ error: string } | object>, ok?: string) => void };

/** Runs a Console action, shows its error or a notice, and refreshes the page on success. */
function useRun(): Run {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const run: Run["run"] = (fn, ok) => {
    setError(null);
    setNotice(null);
    start(async () => {
      try {
        const r = await fn();
        if ("error" in r) setError(r.error);
        else {
          if (ok) setNotice(ok);
          router.refresh();
        }
      } catch {
        setError("Something went wrong. Please try again.");
      }
    });
  };
  return { pending, error, notice, run };
}

function Feedback({ error, notice }: { error: string | null; notice?: string | null }) {
  if (error) return <p role="alert" className="mt-2 text-[13px] text-danger">{error}</p>;
  if (notice) return <p role="status" className="mt-2 text-[13px] text-success">{notice}</p>;
  return null;
}

export function StudentSignInPanel({
  slug,
  places,
  limit,
  studentDomains,
  approval,
  pending,
  departments,
  canInvite,
  canRules,
  canDomains,
  accountsOn,
  emailsOn,
}: {
  slug: string;
  places: number;
  limit: number | null;
  studentDomains: { domain: string; verified: boolean }[];
  approval: boolean;
  pending: PendingStudent[];
  departments: { id: string; name: string }[];
  canInvite: boolean;
  canRules: boolean;
  canDomains: boolean;
  /** The portal can create accounts (lib/portalAccounts.ts). */
  accountsOn: boolean;
  /** Lens emails invitations (RESEND_API_KEY and AUTH_URL are set). */
  emailsOn: boolean;
}) {
  const [origin, setOrigin] = useState("");
  // The site's own address, known only in the browser (so the link matches dev, pre-production and live).
  // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after mount
  useEffect(() => setOrigin(window.location.origin), []);
  const link = `${origin}/auth/student?u=${slug}`;
  const [copied, setCopied] = useState(false);

  return (
    <section className={cn(dashCard, "mb-5")}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className={dashHeading}>Student sign-in</h3>
          <p className="text-[12.5px] text-text-muted">
            Students sign in with their student email through MYHitch. They never buy a plan: their access comes from your university.
          </p>
        </div>
        <div className="min-w-[220px]">
          <p className="text-[12.5px] text-text-main">
            <strong>{places}</strong>
            {limit !== null ? ` of ${limit}` : ""} member places used
          </p>
          {limit !== null ? (
            <div className="mt-1.5 h-2 rounded-full bg-bg-tertiary">
              <div className="h-2 rounded-full bg-primary" style={{ width: `${Math.min(100, Math.round((places / Math.max(1, limit)) * 100))}%` }} />
            </div>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-5 max-[900px]:grid-cols-1">
        <div className="flex min-w-0 flex-col gap-5">
          <div>
            <p className={formLabel}>Sign-in link for your students</p>
            <p className="mb-2 text-[12.5px] text-text-muted">Put it on your library page or LMS. It opens student sign-in with your university named.</p>
            <div className="flex flex-wrap gap-2">
              <input readOnly value={link} aria-label="Student sign-in link" className={cn(formControl, "min-w-0 flex-1 bg-bg-tertiary text-[13px]")} />
              <Button
                size="sm"
                type="button"
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(link).then(() => setCopied(true), () => setCopied(false));
                }}
              >
                {copied ? "Copied" : "Copy link"}
              </Button>
            </div>
          </div>

          <div>
            <p className={formLabel}>Student email domains</p>
            {studentDomains.length ? (
              <ul className="mt-1 flex flex-col gap-1.5">
                {studentDomains.map((d) => (
                  <li key={d.domain} className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-2 text-[13.5px]">
                    <span className="truncate font-semibold text-text-main">{d.domain}</span>
                    <span className={cn("shrink-0 text-[12px] font-semibold", d.verified ? "text-success" : "text-warning")}>{d.verified ? "Verified" : "Not verified"}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[12.5px] text-text-muted">None yet. Without one, students join only by invitation.</p>
            )}
            {canDomains ? (
              <Link href="/institution/domains" className="mt-2 inline-block text-[12.5px] font-semibold text-primary-deep hover:underline">
                Add or manage domains →
              </Link>
            ) : null}
          </div>

          <ApprovalSwitch on={approval} canEdit={canRules} />
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          {canInvite ? <BulkInvite departments={departments} accountsOn={accountsOn} emailsOn={emailsOn} /> : null}
          <PendingList pending={pending} canEdit={canInvite} />
        </div>
      </div>
    </section>
  );
}

function ApprovalSwitch({ on, canEdit }: { on: boolean; canEdit: boolean }) {
  const r = useRun();
  return (
    <div className="border-t border-line pt-4">
      <label className="flex items-start gap-2.5 text-[13.5px] text-text-main">
        <input
          type="checkbox"
          className="mt-1"
          checked={on}
          disabled={!canEdit || r.pending}
          onChange={(e) => r.run(() => saveStudentJoinApproval(e.target.checked), e.target.checked ? "New students now wait for approval." : "New students now start straight away.")}
        />
        <span>
          <strong>New students need approval</strong>
          <span className="block text-[12.5px] text-text-muted">
            Off: students on your student domains start straight away. On: they wait below until an owner or admin approves them. Invited students never wait.
          </span>
        </span>
      </label>
      <Feedback error={r.error} notice={r.notice} />
    </div>
  );
}

type Listed = { email: string; reason: string };
type BulkResult =
  | { kind: "invite"; sent: number; skipped: Listed[]; invalid: string[]; extra: number }
  | { kind: "accounts"; emailed: number; existing: number; notCreated: Listed[]; skipped: Listed[]; invalid: string[]; extra: number };

function BulkInvite({
  departments,
  accountsOn,
  emailsOn,
}: {
  departments: { id: string; name: string }[];
  accountsOn: boolean;
  emailsOn: boolean;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [dept, setDept] = useState("");
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<"invite" | "accounts" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BulkResult | null>(null);

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 1_000_000) {
      setError("That file is over 1 MB. Split the list and try again.");
      return;
    }
    void file.text().then((t) => setText((prev) => (prev.trim() ? `${prev.trim()}\n${t}` : t)));
  };

  const send = (kind: "invite" | "accounts") => {
    setError(null);
    setResult(null);
    setBusy(kind);
    start(async () => {
      try {
        if (kind === "invite") {
          const r = await inviteStudentList(text, dept || null);
          if ("error" in r) setError(r.error);
          else {
            setResult({ kind, sent: r.sent, skipped: r.skipped, invalid: r.invalid, extra: r.extra });
            if (r.sent) setText("");
            router.refresh();
          }
        } else {
          const r = await createStudentAccountList(text, dept || null);
          if ("error" in r) setError(r.error);
          else {
            setResult({ kind, emailed: r.emailed, existing: r.existing, notCreated: r.notCreated, skipped: r.skipped, invalid: r.invalid, extra: r.extra });
            if (r.emailed + r.existing) setText("");
            router.refresh();
          }
        }
      } catch {
        setError("Something went wrong. Please try again.");
      } finally {
        setBusy(null);
      }
    });
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send("invite");
      }}
    >
      <label htmlFor="bulk-emails" className={formLabel}>
        Invite students
      </label>
      <p className="mb-2 text-[12.5px] text-text-muted">
        For students without a student email, or a whole class at once. One per line or separated by commas; up to 200 at a time.
        {accountsOn ? " Create accounts also makes each MYHitch login and emails the student a link to set their own password." : ""}
      </p>
      <textarea
        id="bulk-emails"
        rows={4}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={"kim@student.uni.edu.au\njo.park@gmail.com"}
        className={cn(formControl, "resize-y")}
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {departments.length ? (
          <select value={dept} onChange={(e) => setDept(e.target.value)} aria-label="School for these students" className={cn(formControl, "w-auto py-1.5 text-[13px]")}>
            <option value="">No school</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        ) : null}
        <label className="cursor-pointer rounded-lg border border-line px-3 py-1.5 text-[13px] font-semibold text-text-main hover:bg-bg-tertiary">
          Upload a list (CSV)
          <input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={onFile} className="sr-only" />
        </label>
        <span className="flex-1" />
        {accountsOn ? (
          <Button size="sm" type="button" variant="secondary" disabled={pending || !text.trim()} onClick={() => send("accounts")}>
            {busy === "accounts" ? "Creating…" : "Create accounts"}
          </Button>
        ) : null}
        <Button size="sm" type="submit" disabled={pending || !text.trim()}>
          {busy === "invite" ? "Sending…" : "Send invites"}
        </Button>
      </div>
      {error ? <p role="alert" className="mt-2 text-[13px] text-danger">{error}</p> : null}
      {result ? (
        <div role="status" className="mt-2 text-[13px] text-text-main">
          {result.kind === "invite" ? (
            <p className="text-success">
              {result.sent} invitation{result.sent === 1 ? "" : "s"} made.{" "}
              {emailsOn
                ? "Each student gets an email with the sign-in link. They join when they sign in as a student."
                : "Lens doesn't email invitations on this server yet: send your students the sign-in link above. They join when they sign in as a student."}
            </p>
          ) : (
            <>
              {result.emailed ? (
                <p className="text-success">
                  {result.emailed} student{result.emailed === 1 ? "" : "s"} emailed a link to set their password.
                </p>
              ) : null}
              {result.existing ? (
                <p className="mt-1 text-[12.5px] text-text-muted">
                  {result.existing} already had a MYHitch login, so{" "}
                  {emailsOn
                    ? "Lens emailed them the invitation instead. They join when they sign in as a student."
                    : "no email went out: send them the sign-in link above. They join when they sign in as a student."}
                </p>
              ) : null}
              <Listing
                title="invited, but no account made"
                items={result.notCreated}
                note={emailsOn ? "Lens emailed them the invitation: they can still sign up themselves as a student." : "They can still sign up themselves as a student."}
              />
            </>
          )}
          <Listing title="not sent" items={result.skipped} />
          {result.invalid.length ? <p className="mt-1 text-[12.5px] text-text-muted">Not email addresses: {result.invalid.join(", ")}</p> : null}
          {result.extra ? <p className="mt-1 text-[12.5px] text-text-muted">{result.extra} more were left out; send them in the next batch.</p> : null}
        </div>
      ) : null}
    </form>
  );
}

function Listing({ title, items, note }: { title: string; items: Listed[]; note?: string }) {
  if (!items.length) return null;
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-warning">
        {items.length} {title}
      </summary>
      {note ? <p className="mt-1 text-[12.5px] text-text-muted">{note}</p> : null}
      <ul className="mt-1 list-disc pl-5 text-[12.5px] text-text-muted">
        {items.slice(0, 50).map((s) => (
          <li key={s.email}>
            {s.email}: {s.reason}
          </li>
        ))}
      </ul>
    </details>
  );
}

function PendingList({ pending, canEdit }: { pending: PendingStudent[]; canEdit: boolean }) {
  const r = useRun();
  return (
    <div>
      <p className={formLabel}>
        Waiting for approval{" "}
        {pending.length ? <span className="ml-1 rounded-full bg-warning/15 px-2 py-0.5 text-[12px] font-semibold text-warning">{pending.length}</span> : null}
      </p>
      {pending.length ? (
        <ul className="mt-1 flex flex-col gap-2">
          {pending.map((p) => (
            <li key={p.memberId} className="flex flex-wrap items-center gap-2 rounded-lg border border-line px-3 py-2">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[13.5px] font-semibold text-text-main">{p.displayName}</span>
                <span className="truncate text-[12px] text-text-muted">
                  {p.email} · since <LocalTime iso={new Date(p.since).toISOString()} dateOnly />
                </span>
              </span>
              {canEdit ? (
                <>
                  <Button size="sm" variant="secondary" type="button" disabled={r.pending} onClick={() => r.run(() => declinePendingStudent(p.memberId), "Declined.")}>
                    Decline
                  </Button>
                  <Button size="sm" type="button" disabled={r.pending} onClick={() => r.run(() => approvePendingStudent(p.memberId), "Approved.")}>
                    Approve
                  </Button>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[12.5px] text-text-muted">Nobody is waiting.</p>
      )}
      <Feedback error={r.error} notice={r.notice} />
    </div>
  );
}
