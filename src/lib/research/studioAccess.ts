import "server-only";

import { prisma } from "@/lib/prisma";

/**
 * Who gets the Research Studio. It's a Lens Academic tool: a plain author or reader keeps the author (or reader)
 * workspace they had, without it. In:
 *  - Lens editors and admins;
 *  - anyone Lens Academic is on for (a university's students and staff, and the account that requested it);
 *  - anyone already on a paper (they started one before this rule, or were added as co-author or supervisor), so no
 *    one loses work.
 */
export async function hasResearchPapers(userId: string): Promise<boolean> {
  const [owned, member] = await Promise.all([
    prisma.researchPaper.count({ where: { ownerId: userId }, take: 1 }),
    prisma.paperMember.count({ where: { userId }, take: 1 }),
  ]);
  return owned + member > 0;
}

export function studioOpenFor(input: { role: string; academicEnabled: boolean; hasPapers: boolean }): boolean {
  return input.role === "editor" || input.role === "admin" || input.academicEnabled || input.hasPapers;
}
