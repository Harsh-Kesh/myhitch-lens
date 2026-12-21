import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { safeNextPath } from "@/lib/portalLinks";

import { TeamCard } from "./TeamCard";
import { SignInForm } from "./TeamForms";

export const metadata = { title: "Team sign in | MYHitch Lens" };

/** A company team member's own sign-in (lib/teamLogin.ts): the email and password they chose from their invitation. */
export default async function TeamLoginPage({ searchParams }: { searchParams: Promise<{ next?: string; email?: string }> }) {
  const { next, email } = await searchParams;
  const session = await auth();
  if (session?.user) redirect(safeNextPath(next) ?? "/company");
  return (
    <TeamCard title="Team sign in" subtitle="For people a company added to its team on MYHitch Lens. Use the email your invitation went to and the password you chose.">
      <SignInForm next={safeNextPath(next) ?? ""} email={typeof email === "string" ? email.slice(0, 320) : ""} />
    </TeamCard>
  );
}
