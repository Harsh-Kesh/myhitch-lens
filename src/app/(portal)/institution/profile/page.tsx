import { ProfileForm } from "../ConsoleClient";
import { requirePage } from "../context";

export default async function InstitutionProfilePage() {
  const { institution: i } = await requirePage("manage_profile");
  return <ProfileForm profile={{ about: i.about ?? "", logoUrl: i.logoUrl ?? "", website: i.website }} publicUrl={`/institutions/${i.slug}`} />;
}
