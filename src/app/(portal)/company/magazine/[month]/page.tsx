import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { getOwnStudio } from "@/lib/companyMagazine";

import { OwnMagazineStudio } from "./OwnMagazineStudio";

export const metadata = { title: "My Magazine studio | MYHitch Lens" };

/** One issue of the company's own magazine, in the studio. */
export default async function OwnMagazineIssuePage({ params }: { params: Promise<{ month: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  const state = await getOwnStudio(session.user.id, (await params).month);
  if (!state) redirect("/company/magazine");
  return <OwnMagazineStudio key={state.issue.id} state={state} />;
}
