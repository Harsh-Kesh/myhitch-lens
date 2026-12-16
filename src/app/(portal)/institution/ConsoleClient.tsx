"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";

import { Button } from "@/components/ui/Button";
import { dashCard, dashHeading, EmptyState } from "@/components/ui/DashboardKit";
import { formControl, formControlSm, formLabel } from "@/components/ui/Form";
import { ManageBusinessLink } from "@/components/ui/ManageBusinessLink";
import { cn } from "@/lib/cn";
import { ROLE_HELP, ROLE_LABELS, canChangeRole, type InstitutionRoleName } from "@/lib/institutionRules";
import type { DepartmentView, DomainView, InviteView, MemberView } from "@/lib/institutions";
import type { InstitutionReviewItem } from "@/lib/academicSubmission";
import type { TicketView } from "@/lib/institutionSupport";
import { LocalTime } from "@/components/ui/LocalTime";

import {
  acceptInstitutionInvite,
  addDepartment,
  addEmailDomain,
  changeDepartment,
  changeRole,
  checkDomainDns,
  declineInstitutionInvite,
  deleteEmailDomain,
  editDepartment,
  inviteToInstitution,
  markStudentDomain,
  removeDepartment,
  removeFromInstitution,
  reviewInstitutionArticle,
  openSupportTicket,
  replySupportTicket,
  closeSupportTicket,
  saveProfile,
  saveRules,
  withdrawInvite,
  type ActionResult,
} from "./actions";

const date = (iso: string) => new Date(iso).toLocaleDateString("en-AU", { timeZone: "Australia/Sydney" });

/** Runs an action, shows its error, refreshes the page on success. */
function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  function run(fn: () => Promise<ActionResult>, onOk?: (r: Extract<ActionResult, { ok: true }>) => string | void) {
    setError(null);
    setNotice(null);
    start(async () => {
      try {
        const r = await fn();
        if ("error" in r) setError(r.error);
        else {
          const msg = onOk?.(r);
          if (msg) setNotice(msg);
          router.refresh();
        }
      } catch {
        setError("Something went wrong. Please try again.");
      }
    });
  }
  return { pending, error, notice, run };
}

function Feedback({ error, notice }: { error: string | null; notice?: string | null }) {
  if (error) return <p role="alert" className="mt-3 text-[13px] text-danger">{error}</p>;
  if (notice) return <p role="status" className="mt-3 text-[13px] text-success">{notice}</p>;
  return null;
}

export function Pill({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "good" | "warn" | "bad" | "primary" }) {
  const tones = {
    muted: "bg-bg-tertiary text-text-muted",
    good: "bg-[rgba(5,150,105,0.12)] text-success",
    warn: "bg-[rgba(217,119,6,0.12)] text-warning",
    bad: "bg-[rgba(220,38,38,0.12)] text-danger",
    primary: "bg-primary-glow text-primary",
  };
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold", tones[tone])}>{children}</span>;
}

// ── Tabs ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export function ConsoleTabs({ tabs }: { tabs: { href: string; label: string }[] }) {
  const pathname = usePathname();
  return (
    // on wider screens the sidebar's Institution menu lists these pages; phones keep them here, above the page
    <nav aria-label="Institution Console pages" className="mb-6 hidden flex-wrap gap-1.5 border-b border-line pb-3 max-[768px]:flex">
      {tabs.map((t) => {
        const active = pathname === t.href;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors",
              active ? "bg-primary-glow font-semibold text-primary" : "text-text-muted hover:bg-surface-hover hover:text-text-main",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

// ── Invitations to the signed-in person ────────────────────────────────────────────────────────────────────────────

export function InviteCards({ invites }: { invites: InviteView[] }) {
  const { pending, error, run } = useAction();
  if (!invites.length) return null;
  return (
    <section className={cn(dashCard, "mb-6")}>
      <h3 className={dashHeading}>Invitations for you</h3>
      <ul className="flex flex-col gap-3">
        {invites.map((inv) => (
          <li key={inv.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-bg-primary px-4 py-3">
            <div className="min-w-0">
              <p className="font-semibold text-text-main">{inv.institutionName}</p>
              <p className="text-[12.5px] text-text-muted">
                Join as <strong>{ROLE_LABELS[inv.role]}</strong>: {ROLE_HELP[inv.role]} Open until {date(inv.expiresAt)}.
              </p>
              {inv.role === "owner" && (
                <>
                  <p className="mt-1 text-[12.5px] text-text-muted">
                    Accepting activates the institution, starts the free 3-month pilot, and verifies its email domain when you are signed in with an address on it.
                  </p>
                  <p className="mt-1 text-[12.5px] text-text-muted">
                    The owner needs a MYHitch business profile (your institution&apos;s details).{" "}
                    <ManageBusinessLink className="font-semibold text-primary hover:underline">Set it up in MYHitch Business</ManageBusinessLink>
                  </p>
                </>
              )}
            </div>
            <div className="flex gap-2">
              <Button size="sm" disabled={pending} onClick={() => run(() => acceptInstitutionInvite(inv.id))}>
                Accept
              </Button>
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => confirm("Decline this invitation?") && run(() => declineInstitutionInvite(inv.id))}>
                Decline
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <Feedback error={error} />
    </section>
  );
}

// ── Members ────────────────────────────────────────────────────────────────────────────────────────────────────────

export function MembersPanel({
  members,
  invites,
  departments,
  me,
  places,
}: {
  members: MemberView[];
  invites: InviteView[];
  departments: { id: string; name: string }[];
  me: { userId: string; role: InstitutionRoleName };
  places: { used: number; limit: number | null };
}) {
  const { pending, error, notice, run } = useAction();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<InstitutionRoleName>("staff");
  const [dept, setDept] = useState("");
  const [query, setQuery] = useState("");
  const invitable = (["admin", "editor", "lecturer", "staff", "student", "owner"] as const).filter((r) => canChangeRole(me, { userId: "", role: "student" }, r));
  const shown = members.filter((m) => !query || `${m.displayName} ${m.email} ${m.departmentName ?? ""}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <>
      <section className={cn(dashCard, "mb-6")}>
        <h3 className={dashHeading}>Invite someone</h3>
        <p className="mb-4 text-[13px] text-text-muted">
          Staff join by invitation: invite each colleague here and they accept after signing in with that email. Students
          on a verified student domain join on their own.
          {places.limit !== null && ` Places used: ${places.used} of ${places.limit}.`}
        </p>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => inviteToInstitution({ email, role, departmentId: dept || null }), () => {
              setEmail("");
              return "Invitation sent. It shows in Lens for them when they sign in.";
            });
          }}
        >
          <label className="min-w-[220px] flex-1">
            <span className={formLabel}>Email</span>
            <input className={formControl} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@uni.edu.au" />
          </label>
          <label>
            <span className={formLabel}>Role</span>
            <select className={formControl} value={role} onChange={(e) => setRole(e.target.value as InstitutionRoleName)}>
              {invitable.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className={formLabel}>Department</span>
            <select className={formControl} value={dept} onChange={(e) => setDept(e.target.value)}>
              <option value="">None</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" disabled={pending}>
            Invite
          </Button>
        </form>
        <Feedback error={error} notice={notice} />
        {invites.length > 0 && (
          <div className="mt-5">
            <p className={formLabel}>Open invitations</p>
            <ul className="flex flex-col gap-2">
              {invites.map((inv) => (
                <li key={inv.id} className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                  <span className="text-text-main">
                    {inv.email} <Pill>{ROLE_LABELS[inv.role]}</Pill>
                  </span>
                  <span className="flex items-center gap-3 text-text-muted">
                    until {date(inv.expiresAt)}
                    <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => withdrawInvite(inv.id))}>
                      Withdraw
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className={dashCard}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className={cn(dashHeading, "mb-0")}>Members ({members.length})</h3>
          <input className={cn(formControlSm, "max-w-[260px]")} placeholder="Search by name, email or department" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        {shown.length === 0 ? (
          <EmptyState text="No members yet." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="text-[11px] text-text-muted uppercase">
                <tr>
                  <th className="py-2 pr-3">Member</th>
                  <th className="py-2 pr-3">Role</th>
                  <th className="py-2 pr-3">Department</th>
                  <th className="py-2 pr-3">Joined</th>
                  <th className="py-2 pr-3">Articles</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {shown.map((m) => {
                  const roles = (["owner", "admin", "editor", "lecturer", "staff", "student"] as const).filter((r) => r === m.role || canChangeRole(me, m, r));
                  const editable = roles.length > 1;
                  return (
                    <tr key={m.id} className="border-t border-line">
                      <td className="py-2.5 pr-3">
                        <span className="block font-semibold text-text-main">{m.displayName}</span>
                        <span className="text-[12px] text-text-muted">{m.email}</span>
                      </td>
                      <td className="py-2.5 pr-3">
                        {editable ? (
                          <select
                            aria-label={`Role for ${m.displayName}`}
                            className={formControlSm}
                            value={m.role}
                            disabled={pending}
                            onChange={(e) => run(() => changeRole(m.id, e.target.value))}
                          >
                            {roles.map((r) => (
                              <option key={r} value={r}>
                                {ROLE_LABELS[r]}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <Pill tone={m.role === "owner" ? "primary" : "muted"}>{ROLE_LABELS[m.role]}</Pill>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <select
                          aria-label={`Department for ${m.displayName}`}
                          className={formControlSm}
                          value={m.departmentId ?? ""}
                          disabled={pending}
                          onChange={(e) => run(() => changeDepartment(m.id, e.target.value || null))}
                        >
                          <option value="">None</option>
                          {departments.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 pr-3 text-text-muted">
                        {date(m.joinedAt)} <span className="text-[11px]">({m.joinedVia === "domain" ? "by domain" : "invited"})</span>
                      </td>
                      <td className="py-2.5 pr-3 text-text-muted">{m.articles}</td>
                      <td className="py-2.5 text-right">
                        {canChangeRole(me, m, null) && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={pending}
                            onClick={() =>
                              confirm(`Remove ${m.displayName}? They keep their Lens account and articles, and won't rejoin by domain.`) &&
                              run(() => removeFromInstitution(m.id))
                            }
                          >
                            Remove
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

// ── Departments ────────────────────────────────────────────────────────────────────────────────────────────────────

export function DepartmentsPanel({ departments, limit }: { departments: DepartmentView[]; limit: number | null }) {
  const { pending, error, run } = useAction();
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  return (
    <section className={dashCard}>
      <h3 className={dashHeading}>Departments</h3>
      <p className="mb-4 text-[13px] text-text-muted">
        Editors review the articles of their department. Authors choose their department when they submit.
        {limit !== null && ` Your plan includes ${limit} department${limit === 1 ? "" : "s"}.`}
      </p>
      <form
        className="mb-5 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => addDepartment(name), () => setName(""));
        }}
      >
        <label className="min-w-[240px] flex-1">
          <span className={formLabel}>New department</span>
          <input className={formControl} value={name} onChange={(e) => setName(e.target.value)} placeholder="School of Engineering" required minLength={2} />
        </label>
        <Button type="submit" disabled={pending}>
          Add
        </Button>
      </form>
      <Feedback error={error} />
      {departments.length === 0 ? (
        <EmptyState text="No departments yet." />
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {departments.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              {editing?.id === d.id ? (
                <form
                  className="flex flex-1 gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(() => editDepartment(d.id, editing.name), () => setEditing(null));
                  }}
                >
                  <input className={formControlSm} value={editing.name} onChange={(e) => setEditing({ id: d.id, name: e.target.value })} aria-label="Department name" />
                  <Button size="sm" type="submit" disabled={pending}>
                    Save
                  </Button>
                  <Button size="sm" variant="secondary" type="button" onClick={() => setEditing(null)}>
                    Cancel
                  </Button>
                </form>
              ) : (
                <>
                  <div>
                    <p className="font-semibold text-text-main">{d.name}</p>
                    <p className="text-[12px] text-text-muted">
                      {d.members} members · {d.editors} editors · {d.articles} articles
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setEditing({ id: d.id, name: d.name })}>
                      Rename
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={pending}
                      onClick={() => confirm(`Delete ${d.name}? Its members and articles stay, without a department.`) && run(() => removeDepartment(d.id))}
                    >
                      Delete
                    </Button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ── Domains ────────────────────────────────────────────────────────────────────────────────────────────────────────

const METHOD_LABEL: Record<string, string> = {
  owner_email: "signed-in email",
  dns: "DNS record",
  parent_domain: "under a verified domain",
};

export function DomainsPanel({ domains }: { domains: DomainView[] }) {
  const { pending, error, notice, run } = useAction();
  const [domain, setDomain] = useState("");
  const [student, setStudent] = useState(false);
  return (
    <section className={dashCard}>
      <h3 className={dashHeading}>Email domains</h3>
      <p className="mb-4 text-[13px] text-text-muted">
        Students who sign in with an email on a verified student domain (or a subdomain of it) join your institution on
        their own. A staff domain proves the institution, but staff still join by invitation, so other people on it
        keep their own Lens account without your university. A domain is verified when you add it while signed in with an address exactly on
        it, when it sits under a domain you already verified, or by a DNS TXT record.
      </p>
      <form
        className="mb-5 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => addEmailDomain(domain, student), (r) => {
            setDomain("");
            return r.verified ? "Domain added and verified." : "Domain added. Add the DNS record below, then check it.";
          });
        }}
      >
        <label className="min-w-[220px] flex-1">
          <span className={formLabel}>Domain</span>
          <input className={formControl} value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="student.uni.edu.au" required />
        </label>
        <label className="mb-2.5 flex items-center gap-2 text-[13px] text-text-main">
          <input type="checkbox" checked={student} onChange={(e) => setStudent(e.target.checked)} />
          Student domain
        </label>
        <Button type="submit" disabled={pending}>
          Add domain
        </Button>
      </form>
      <Feedback error={error} notice={notice} />
      <ul className="mt-2 flex flex-col gap-3">
        {domains.map((d) => (
          <li key={d.id} className="rounded-lg border border-line bg-bg-primary px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-text-main">{d.domain}</span>
                {d.verified ? <Pill tone="good">Verified{d.method ? ` · ${METHOD_LABEL[d.method] ?? d.method}` : ""}</Pill> : <Pill tone="warn">Not verified</Pill>}
                {d.studentDomain && <Pill tone="primary">Students</Pill>}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => markStudentDomain(d.id, !d.studentDomain))}>
                  {d.studentDomain ? "Join as staff" : "Join as students"}
                </Button>
                {!d.verified && (
                  <Button size="sm" disabled={pending} onClick={() => run(() => checkDomainDns(d.id), (r) => (r.verified ? "Verified." : "The record wasn't found yet. DNS changes can take a few hours."))}>
                    Check DNS record
                  </Button>
                )}
                <Button size="sm" variant="secondary" disabled={pending} onClick={() => confirm(`Remove ${d.domain}? Existing members stay.`) && run(() => deleteEmailDomain(d.id))}>
                  Remove
                </Button>
              </div>
            </div>
            {!d.verified && (
              <p className="mt-2 text-[12.5px] text-text-muted">
                Add a TXT record on <strong>{d.domain}</strong> with the value <code className="rounded bg-bg-tertiary px-1.5 py-0.5 text-text-main">{d.dnsRecord}</code>
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ── Rules ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export function RulesForm({ rules }: { rules: { studentsNeedApproval: boolean; staffNeedApproval: boolean; showOnPublicLens: boolean } }) {
  const { pending, error, notice, run } = useAction();
  const [state, setState] = useState(rules);
  const toggle = (key: keyof typeof rules, label: string, help: string) => (
    <label className="flex items-start gap-3 rounded-lg border border-line bg-bg-primary px-4 py-3">
      <input type="checkbox" className="mt-1" checked={state[key]} onChange={(e) => setState({ ...state, [key]: e.target.checked })} />
      <span>
        <span className="block font-semibold text-text-main">{label}</span>
        <span className="text-[12.5px] text-text-muted">{help}</span>
      </span>
    </label>
  );
  return (
    <section className={dashCard}>
      <h3 className={dashHeading}>Publishing rules</h3>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => saveRules(state), () => "Saved. New submissions follow these rules.");
        }}
      >
        {toggle("studentsNeedApproval", "Students need approval", "A student's article goes to a department editor (their supervisor) before Lens's automatic checks.")}
        {toggle("staffNeedApproval", "Staff need approval", "Staff articles also go to a department editor first.")}
        {toggle("showOnPublicLens", "Also show articles on public Lens", "Off: articles appear only in the Lens Academic feed. On: they also appear in Lens's public feed and search.")}
        <div>
          <Button type="submit" disabled={pending}>
            Save rules
          </Button>
        </div>
      </form>
      <Feedback error={error} notice={notice} />
    </section>
  );
}

// ── Profile page ───────────────────────────────────────────────────────────────────────────────────────────────────

export function ProfileForm({ profile, publicUrl }: { profile: { about: string; logoUrl: string; website: string }; publicUrl: string }) {
  const { pending, error, notice, run } = useAction();
  const [state, setState] = useState(profile);
  return (
    <section className={dashCard}>
      <h3 className={dashHeading}>Institution profile page</h3>
      <p className="mb-4 text-[13px] text-text-muted">
        Shown to everyone at{" "}
        <Link href={publicUrl} className="text-primary underline" target="_blank">
          {publicUrl}
        </Link>
        , with your published articles.
      </p>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => saveProfile(state), () => "Saved.");
        }}
      >
        <label>
          <span className={formLabel}>About</span>
          <textarea className={cn(formControl, "min-h-[140px]")} maxLength={2000} value={state.about} onChange={(e) => setState({ ...state, about: e.target.value })} />
        </label>
        <label>
          <span className={formLabel}>Logo image address (https)</span>
          <input className={formControl} value={state.logoUrl} onChange={(e) => setState({ ...state, logoUrl: e.target.value })} placeholder="https://uni.edu.au/logo.png" />
        </label>
        <label>
          <span className={formLabel}>Website</span>
          <input className={formControl} value={state.website} onChange={(e) => setState({ ...state, website: e.target.value })} required />
        </label>
        <div>
          <Button type="submit" disabled={pending}>
            Save profile
          </Button>
        </div>
      </form>
      <Feedback error={error} notice={notice} />
    </section>
  );
}

// ── Review queue ───────────────────────────────────────────────────────────────────────────────────────────────────

export function ReviewQueue({ items }: { items: InstitutionReviewItem[] }) {
  const { pending, error, notice, run } = useAction();
  const [changing, setChanging] = useState<string | null>(null);
  const [note, setNote] = useState("");
  return (
    <section className={dashCard}>
      <h3 className={dashHeading}>Waiting for your review ({items.length})</h3>
      <p className="mb-4 text-[13px] text-text-muted">
        Approve an article to send it on to Lens&apos;s automatic checks (AI writing review, originality and AI-content
        scan, legal check) and MYHitch editorial. Ask for changes to send it back to its author with your note.
      </p>
      <Feedback error={error} notice={notice} />
      {items.length === 0 ? (
        <EmptyState text="Nothing is waiting for review." />
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((a) => (
            <li key={a.id} className="rounded-lg border border-line bg-bg-primary px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <Link href={`/article?id=${a.id}`} target="_blank" className="font-semibold text-text-main hover:text-primary">
                    {a.title || "Untitled"}
                  </Link>
                  <p className="text-[12px] text-text-muted">
                    {a.author}
                    {a.authorRole ? ` (${a.authorRole})` : ""}
                    {a.department ? ` · ${a.department}` : ""} · {a.contentType}
                    {a.submittedAt ? ` · submitted ${date(a.submittedAt)}` : ""}
                  </p>
                  {a.summary && <p className="mt-1 line-clamp-2 text-[12.5px] text-text-muted">{a.summary}</p>}
                </div>
                <div className="flex gap-2">
                  <Button size="sm" disabled={pending} onClick={() => run(() => reviewInstitutionArticle(a.id, "approve", ""), () => "Approved. Lens's checks are starting.")}>
                    Approve
                  </Button>
                  <Button size="sm" variant="secondary" disabled={pending} onClick={() => { setChanging(a.id); setNote(""); }}>
                    Request changes
                  </Button>
                </div>
              </div>
              {changing === a.id && (
                <form
                  className="mt-3 flex flex-col gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(() => reviewInstitutionArticle(a.id, "changes", note), () => {
                      setChanging(null);
                      return "Sent back to the author.";
                    });
                  }}
                >
                  <textarea className={cn(formControl, "min-h-[90px]")} required minLength={5} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What should the author change?" aria-label="Note to the author" />
                  <div className="flex gap-2">
                    <Button size="sm" type="submit" disabled={pending}>
                      Send back
                    </Button>
                    <Button size="sm" variant="secondary" type="button" onClick={() => setChanging(null)}>
                      Cancel
                    </Button>
                  </div>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ── Support ────────────────────────────────────────────────────────────────────────────────────────────────────────

const TICKET_TONE = { open: "warn", answered: "primary", closed: "muted" } as const;

export function SupportPanel({ tickets, priority, initialSubject }: { tickets: TicketView[]; priority: boolean; initialSubject: string }) {
  const { pending, error, notice, run } = useAction();
  const [subject, setSubject] = useState(initialSubject);
  const [body, setBody] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  return (
    <>
      <section className={cn(dashCard, "mb-6")}>
        <h3 className={dashHeading}>Open a support ticket</h3>
        <p className="mb-4 text-[13px] text-text-muted">
          MYHitch answers tickets within {priority ? "1 working day (priority)" : "2 working days"}. For a bug or an
          integration problem (single sign-on, repository export) we pass it to engineering.
        </p>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => openSupportTicket(subject, body), () => {
              setSubject("");
              setBody("");
              return "Ticket sent. You'll get a notification when MYHitch replies.";
            });
          }}
        >
          <input className={formControl} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" required minLength={4} maxLength={160} aria-label="Subject" />
          <textarea className={cn(formControl, "min-h-[120px]")} value={body} onChange={(e) => setBody(e.target.value)} placeholder="What do you need help with?" required minLength={10} maxLength={5000} aria-label="Message" />
          <div>
            <Button type="submit" disabled={pending}>
              Send ticket
            </Button>
          </div>
        </form>
        <Feedback error={error} notice={notice} />
      </section>

      <section className={dashCard}>
        <h3 className={dashHeading}>Your tickets</h3>
        {tickets.length === 0 ? (
          <EmptyState text="No tickets yet." />
        ) : (
          <ul className="flex flex-col gap-3">
            {tickets.map((t) => (
              <li key={t.id} className="rounded-lg border border-line bg-bg-primary px-4 py-3">
                <button type="button" className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 text-left" onClick={() => setOpenId(openId === t.id ? null : t.id)} aria-expanded={openId === t.id}>
                  <span className="font-semibold text-text-main">{t.subject}</span>
                  <span className="flex items-center gap-2 text-[12px] text-text-muted">
                    {t.priority === "priority" && <Pill tone="primary">Priority</Pill>}
                    <Pill tone={TICKET_TONE[t.status]}>{t.status}</Pill>
                    {date(t.updatedAt)}
                  </span>
                </button>
                {openId === t.id && (
                  <div className="mt-3 flex flex-col gap-2">
                    {t.messages.map((msg) => (
                      <div key={msg.id} className={cn("rounded-lg px-3 py-2 text-[13px]", msg.fromMyhitch ? "bg-primary-glow" : "bg-bg-tertiary")}>
                        <p className="mb-1 text-[11.5px] font-semibold text-text-muted">
                          {msg.fromMyhitch ? `MYHitch · ${msg.authorName}` : msg.authorName} · <LocalTime iso={new Date(msg.createdAt).toISOString()} />
                        </p>
                        <p className="whitespace-pre-line text-text-main">{msg.body}</p>
                      </div>
                    ))}
                    <form
                      className="flex flex-col gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        run(() => replySupportTicket(t.id, reply), () => setReply(""));
                      }}
                    >
                      <textarea className={cn(formControl, "min-h-[70px]")} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Reply" aria-label="Reply" required />
                      <div className="flex gap-2">
                        <Button size="sm" type="submit" disabled={pending}>
                          Reply
                        </Button>
                        {t.status !== "closed" && (
                          <Button size="sm" variant="secondary" type="button" disabled={pending} onClick={() => run(() => closeSupportTicket(t.id))}>
                            Close ticket
                          </Button>
                        )}
                      </div>
                    </form>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
