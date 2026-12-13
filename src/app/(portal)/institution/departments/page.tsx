import { PLAN_LIMITS } from "@/lib/institutionRules";
import { listDepartments } from "@/lib/institutions";

import { DepartmentsPanel } from "../ConsoleClient";
import { requirePage } from "../context";

export default async function InstitutionDepartmentsPage() {
  const m = await requirePage("manage_departments");
  return <DepartmentsPanel departments={await listDepartments(m.institution.id)} limit={PLAN_LIMITS[m.institution.plan].departments} />;
}
