"use server";

import type { StudentEmailMatch } from "@/lib/institutionRules";
import { lookupStudentEmail } from "@/lib/studentSignIn";

/**
 * The student email step: which university, if any, a typed email belongs to. Public (before sign-in), so it answers
 * only from verified university domains and never says whether an account or an invitation exists.
 */
export async function findStudentUniversity(email: unknown): Promise<StudentEmailMatch> {
  if (typeof email !== "string" || email.length > 320) return { kind: "invalid" };
  return lookupStudentEmail(email.trim());
}
