import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { invitesForEmail, resolveMembership, type InviteView, type Membership } from "@/lib/institutions";
import { roleCan, type InstitutionAbility } from "@/lib/institutionRules";

export interface ConsoleContext {
  userId: string;
  email: string;
  membership: Membership | null;
  invites: InviteView[];
}

/** Who is looking at the console: their membership (joining by domain first) and their open invitations. Once per request. */
export const consoleContext = cache(async (): Promise<ConsoleContext> => {
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/login");
  const userId = session.user.id;
  const email = (await prisma.user.findUnique({ where: { id: userId }, select: { email: true } }))?.email ?? "";
  const [membership, invites] = await Promise.all([resolveMembership(userId), email ? invitesForEmail(email) : Promise.resolve([])]);
  return { userId, email, membership, invites };
});

/** For a console page: the membership, when its role may use the page; anyone else goes back to the overview. */
export async function requirePage(ability: InstitutionAbility): Promise<Membership> {
  const { membership } = await consoleContext();
  if (!membership || !roleCan(membership.role, ability)) redirect("/institution");
  return membership;
}

export { CONSOLE_TABS, type ConsoleTab } from "@/lib/institutionRules";
