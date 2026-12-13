import { RulesForm } from "../ConsoleClient";
import { requirePage } from "../context";

export default async function InstitutionRulesPage() {
  const { institution: i } = await requirePage("manage_rules");
  return (
    <RulesForm
      rules={{ studentsNeedApproval: i.studentsNeedApproval, staffNeedApproval: i.staffNeedApproval, showOnPublicLens: i.showOnPublicLens }}
    />
  );
}
