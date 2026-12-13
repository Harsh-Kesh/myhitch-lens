import { listDomains } from "@/lib/institutions";

import { DomainsPanel } from "../ConsoleClient";
import { requirePage } from "../context";

export default async function InstitutionDomainsPage() {
  const m = await requirePage("manage_domains");
  return <DomainsPanel domains={await listDomains(m.institution.id)} />;
}
