"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";

import { auth } from "@/auth";
import { isSuspended, SUSPENDED_MESSAGE } from "@/lib/authGuards";
import {
  acceptInvite,
  addDomain,
  changeMemberRole,
  createDepartment,
  declineInvite,
  deleteDepartment,
  inviteMember,
  removeDomain,
  removeMember,
  renameDepartment,
  resolveMembership,
  revokeInvite,
  setMemberDepartment,
  setStudentDomain,
  updateProfile,
  updateRules,
  verifyDomainByDns,
  type Membership,
  type Result,
} from "@/lib/institutions";
import { isInstitutionRole, roleCan, type InstitutionAbility } from "@/lib/institutionRules";
import { checkQuotaAlerts, decideInstitutionReview } from "@/lib/academicSubmission";
import { startReview } from "@/lib/articleReview";
import { closeAsMember, openTicket, replyAsMember } from "@/lib/institutionSupport";
import { adminEndSupervision, adminReassignSupervision } from "@/lib/research/supervisionAdmin";
import {
  approveStudent,
  createStudentAccounts,
  declineStudent,
  inviteStudents,
  setStudentJoinApproval,
  type BulkInviteResult,
  type CreateAccountsResult,
} from "@/lib/studentSignIn";

/**
 * The Institution Console's actions. Every one re-checks who is asking: the signed-in account's institution membership
 * and what its role may do (lib/institutionRules.ts). User.role is not involved, so members keep their own dashboards.
 */

export type ActionResult = { ok: true; verified?: boolean } | { error: string };

const done = (r: Result<{ verified?: boolean }>): ActionResult => {
  if (!r.ok) return { error: r.error };
  revalidatePath("/institution", "layout");
  return { ok: true, ...("verified" in r ? { verified: r.verified } : {}) };
};

async function signedIn(): Promise<string> {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Not signed in.");
  return session.user.id;
}

async function member(ability: InstitutionAbility): Promise<Membership | { error: string }> {
  const userId = await signedIn();
  if (await isSuspended(userId)) return { error: SUSPENDED_MESSAGE };
  const m = await resolveMembership(userId);
  if (!m) return { error: "You're not a member of an institution." };
  if (!roleCan(m.role, ability)) return { error: "Your role can't do that." };
  return m;
}

const str = (v: unknown, max = 500) => (typeof v === "string" ? v.slice(0, max) : "");

// ── Invitations ────────────────────────────────────────────────────────────────────────────────────────────────────

export async function acceptInstitutionInvite(inviteId: string): Promise<ActionResult> {
  const userId = await signedIn();
  if (await isSuspended(userId)) return { error: SUSPENDED_MESSAGE };
  const r = await acceptInvite(userId, str(inviteId, 100));
  if (r.ok) revalidatePath("/", "layout");
  return done(r);
}

export async function declineInstitutionInvite(inviteId: string): Promise<ActionResult> {
  return done(await declineInvite(await signedIn(), str(inviteId, 100)));
}

export async function inviteToInstitution(input: { email: string; role: string; departmentId: string | null }): Promise<ActionResult> {
  const m = await member("manage_members");
  if ("error" in m) return m;
  if (!isInstitutionRole(input.role)) return { error: "Choose a role." };
  return done(await inviteMember(m, { email: str(input.email, 320), role: input.role, departmentId: input.departmentId ? str(input.departmentId, 100) : null }));
}

export async function withdrawInvite(inviteId: string): Promise<ActionResult> {
  const m = await member("manage_members");
  if ("error" in m) return m;
  return done(await revokeInvite(m, str(inviteId, 100)));
}

// ── Supervision (owners and admins) ──────────────────────────────────────────────────────────────────────────────────

export async function endSupervisionAsAdmin(requestId: string): Promise<ActionResult> {
  const m = await member("manage_members");
  if ("error" in m) return m;
  return done(await adminEndSupervision({ userId: m.userId, institutionId: m.institution.id }, str(requestId, 100)));
}

export async function reassignSupervisionAsAdmin(requestId: string, lecturerId: string): Promise<ActionResult> {
  const m = await member("manage_members");
  if ("error" in m) return m;
  return done(await adminReassignSupervision({ userId: m.userId, institutionId: m.institution.id }, str(requestId, 100), str(lecturerId, 100)));
}

// ── Members ────────────────────────────────────────────────────────────────────────────────────────────────────────

export async function changeRole(memberId: string, role: string): Promise<ActionResult> {
  const m = await member("manage_members");
  if ("error" in m) return m;
  if (!isInstitutionRole(role)) return { error: "Choose a role." };
  return done(await changeMemberRole(m, str(memberId, 100), role));
}

export async function changeDepartment(memberId: string, departmentId: string | null): Promise<ActionResult> {
  const m = await member("manage_members");
  if ("error" in m) return m;
  return done(await setMemberDepartment(m, str(memberId, 100), departmentId ? str(departmentId, 100) : null));
}

export async function removeFromInstitution(memberId: string): Promise<ActionResult> {
  const m = await member("manage_members");
  if ("error" in m) return m;
  return done(await removeMember(m, str(memberId, 100)));
}

// ── Departments ────────────────────────────────────────────────────────────────────────────────────────────────────

export async function addDepartment(name: string): Promise<ActionResult> {
  const m = await member("manage_departments");
  if ("error" in m) return m;
  return done(await createDepartment(m, str(name, 200)));
}

export async function editDepartment(departmentId: string, name: string): Promise<ActionResult> {
  const m = await member("manage_departments");
  if ("error" in m) return m;
  return done(await renameDepartment(m, str(departmentId, 100), str(name, 200)));
}

export async function removeDepartment(departmentId: string): Promise<ActionResult> {
  const m = await member("manage_departments");
  if ("error" in m) return m;
  return done(await deleteDepartment(m, str(departmentId, 100)));
}

// ── Domains ────────────────────────────────────────────────────────────────────────────────────────────────────────

export async function addEmailDomain(domain: string, studentDomain: boolean): Promise<ActionResult> {
  const m = await member("manage_domains");
  if ("error" in m) return m;
  return done(await addDomain(m, str(domain, 260), !!studentDomain));
}

export async function checkDomainDns(domainId: string): Promise<ActionResult> {
  const m = await member("manage_domains");
  if ("error" in m) return m;
  return done(await verifyDomainByDns(m, str(domainId, 100)));
}

export async function markStudentDomain(domainId: string, studentDomain: boolean): Promise<ActionResult> {
  const m = await member("manage_domains");
  if ("error" in m) return m;
  return done(await setStudentDomain(m, str(domainId, 100), !!studentDomain));
}

export async function deleteEmailDomain(domainId: string): Promise<ActionResult> {
  const m = await member("manage_domains");
  if ("error" in m) return m;
  return done(await removeDomain(m, str(domainId, 100)));
}

// ── Rules and profile ──────────────────────────────────────────────────────────────────────────────────────────────

export async function saveRules(rules: { studentsNeedApproval: boolean; staffNeedApproval: boolean; showOnPublicLens: boolean }): Promise<ActionResult> {
  const m = await member("manage_rules");
  if ("error" in m) return m;
  return done(await updateRules(m, rules));
}

export async function saveProfile(input: { about: string; logoUrl: string; website: string }): Promise<ActionResult> {
  const m = await member("manage_profile");
  if ("error" in m) return m;
  return done(await updateProfile(m, { about: str(input.about, 4000), logoUrl: str(input.logoUrl, 1000), website: str(input.website, 1000) }));
}

// ── The university's review ───────────────────────────────────────────────────────────────────────────────────────

/** Approve (on to Lens's automatic checks) or ask for changes (back to the author with the note). */
export async function reviewInstitutionArticle(articleId: string, decision: "approve" | "changes", note: string): Promise<ActionResult> {
  const m = await member("review");
  if ("error" in m) return m;
  if (decision !== "approve" && decision !== "changes") return { error: "Choose approve or request changes." };
  const r = await decideInstitutionReview(m, str(articleId, 100), decision, str(note, 2000));
  if (!r.ok) return { error: r.error };
  if (r.startChecks) {
    const id = str(articleId, 100);
    after(async () => {
      await startReview(id);
      await checkQuotaAlerts(m.institution.id);
    });
  }
  revalidatePath("/institution", "layout");
  revalidatePath("/editorial");
  return { ok: true };
}

// ── Support tickets ───────────────────────────────────────────────────────────────────────────────────────────────

export async function openSupportTicket(subject: string, body: string): Promise<ActionResult> {
  const m = await member("support");
  if ("error" in m) return m;
  return done(await openTicket(m, str(subject, 400), str(body, 6000)));
}

export async function replySupportTicket(ticketId: string, body: string): Promise<ActionResult> {
  const m = await member("support");
  if ("error" in m) return m;
  return done(await replyAsMember(m, str(ticketId, 100), str(body, 6000)));
}

export async function closeSupportTicket(ticketId: string): Promise<ActionResult> {
  const m = await member("support");
  if ("error" in m) return m;
  return done(await closeAsMember(m, str(ticketId, 100)));
}

// ── Students: sign-in, approval, bulk invites ─────────────────────────────────────────────────────────────────────

export async function approvePendingStudent(memberId: string): Promise<ActionResult> {
  const m = await member("manage_members");
  if ("error" in m) return m;
  return done(await approveStudent(m, str(memberId, 100)));
}

export async function declinePendingStudent(memberId: string): Promise<ActionResult> {
  const m = await member("manage_members");
  if ("error" in m) return m;
  return done(await declineStudent(m, str(memberId, 100)));
}

export async function saveStudentJoinApproval(on: boolean): Promise<ActionResult> {
  const m = await member("manage_rules");
  if ("error" in m) return m;
  return done(await setStudentJoinApproval(m, on === true));
}

export async function inviteStudentList(text: string, departmentId: string | null): Promise<({ ok: true } & BulkInviteResult) | { error: string }> {
  const m = await member("manage_members");
  if ("error" in m) return m;
  const r = await inviteStudents(m, str(text, 200_000), departmentId ? str(departmentId, 100) : null);
  if (!r.ok) return { error: r.error };
  revalidatePath("/institution", "layout");
  return { ok: true, sent: r.sent, skipped: r.skipped, invalid: r.invalid, extra: r.extra };
}

/** Console › Students: the portal creates the accounts and emails each student a "Set your password" link. */
export async function createStudentAccountList(text: string, departmentId: string | null): Promise<({ ok: true } & CreateAccountsResult) | { error: string }> {
  const m = await member("manage_members");
  if ("error" in m) return m;
  const r = await createStudentAccounts(m, str(text, 200_000), departmentId ? str(departmentId, 100) : null);
  if (!r.ok) return { error: r.error };
  revalidatePath("/institution", "layout");
  return { ok: true, emailed: r.emailed, existing: r.existing, notCreated: r.notCreated, skipped: r.skipped, invalid: r.invalid, extra: r.extra };
}
