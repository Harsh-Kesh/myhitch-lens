import "server-only";

import { prisma } from "@/lib/prisma";

/**
 * The session re-reads the account's role on every request (cached for 20 s, see auth.ts), and a suspended
 * editor/admin is signed out. A suspended member keeps a read-only session so they can see why and appeal, so
 * every action that writes re-checks suspension against the database directly.
 */
export async function isSuspended(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { suspended: true } });
  return !!user?.suspended;
}

/** The message a suspended member sees when they try to change something. */
export const SUSPENDED_MESSAGE = "Your account is suspended, so you can't make changes. Check your notifications for the reason and how to appeal.";
