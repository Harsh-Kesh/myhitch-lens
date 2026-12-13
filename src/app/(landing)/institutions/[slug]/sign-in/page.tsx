import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { isSsoConnection } from "@/lib/institutionRules";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

/**
 * "Sign in with <university>": sends the browser to Lens login with the university's single sign-on connection
 * (set by MYHitch in NexBoard), so the MYHitch portal can go straight to the university's login. Without one, or for
 * an institution that isn't open, it is the normal login. Already signed in: straight to Lens Academic.
 */
export default async function InstitutionSignIn({ params }: Props) {
  const { slug } = await params;
  const session = await auth();
  if (session?.user?.id) redirect("/lens-academic");
  const inst = await prisma.institution.findUnique({ where: { slug: slug.slice(0, 80) }, select: { status: true, ssoConnection: true } });
  const q = new URLSearchParams({ next: "/lens-academic" });
  if (inst && (inst.status === "active" || inst.status === "suspended") && isSsoConnection(inst.ssoConnection)) q.set("connection", inst.ssoConnection);
  redirect(`/auth/login?${q.toString()}`);
}
