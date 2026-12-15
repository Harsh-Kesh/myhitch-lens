import { planLimits } from "@/lib/academicPlans";
import { listDepartments, listInvites, listMembers, placesInUse } from "@/lib/institutions";

import { MembersPanel } from "../ConsoleClient";
import { requirePage } from "../context";

export default async function InstitutionMembersPage() {
  const PLAN_LIMITS = await planLimits();
  const m = await requirePage("manage_members");
  const [members, invites, departments, used] = await Promise.all([
    listMembers(m.institution.id),
    listInvites(m.institution.id),
    listDepartments(m.institution.id),
    placesInUse(m.institution.id),
  ]);
  return (
    <MembersPanel
      members={members}
      invites={invites.filter((i) => i.role !== "owner" || members.every((x) => x.role !== "owner"))}
      departments={departments.map((d) => ({ id: d.id, name: d.name }))}
      me={{ userId: m.userId, role: m.role }}
      places={{ used, limit: PLAN_LIMITS[m.institution.plan].members }}
    />
  );
}
