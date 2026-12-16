import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { ROLE_HOME } from "@/lib/roleHome";
import { landingPath, signInFlow } from "@/lib/signInFlow";
import { isStudentAccount } from "@/lib/studentSignIn";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * Post-SSO landing: sends the freshly signed-in user to their role's home, or a student to the student pages. `flow`
 * is the sign-in door they chose (author, business), carried here by /auth/callback; without one, a student account
 * (see isStudentAccount) goes to /student, e.g. after the email-verification link.
 */
export default async function AuthLandingPage({ searchParams }: Props) {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  const { flow: rawFlow } = await searchParams;
  const flow = signInFlow(typeof rawFlow === "string" ? rawFlow : null);
  const roleHome = ROLE_HOME[session.user.role] ?? "/explore";
  const student = !flow && session.user.id ? await isStudentAccount(session.user.id) : false;
  redirect(landingPath(flow, student, roleHome));
}
