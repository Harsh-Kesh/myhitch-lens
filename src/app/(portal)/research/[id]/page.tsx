import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { auth } from "@/auth";
import { copyleaksConfigured } from "@/lib/copyleaks";
import { prisma } from "@/lib/prisma";
import { aiAllowanceFor } from "@/lib/research/allowance";
import { myCircles } from "@/lib/research/community";
import { reportHistory } from "@/lib/research/healthRun";
import { loadPaper, supervisorOptions } from "@/lib/research/papers";

import { Workspace } from "./Workspace";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Paper · Research Studio" };

/** The paper workspace: writing, references, AI assistant, health report, supervision, publishing. */
export default async function PaperPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/login");
  const userId = session.user.id;
  const view = await loadPaper(userId, id);
  if (!view) notFound();

  const manage = view.abilities.includes("manage_people");
  const [allowance, supervisors, circles, history, user] = await Promise.all([
    aiAllowanceFor(userId),
    manage ? supervisorOptions(userId) : Promise.resolve([]),
    manage ? myCircles(userId) : Promise.resolve([]),
    view.myRole === "peer" ? Promise.resolve([]) : reportHistory(userId, id),
    prisma.user.findUnique({ where: { id: userId }, select: { role: true } }),
  ]);

  return (
    <Workspace
      view={view}
      allowance={allowance}
      supervisors={supervisors}
      circles={circles.map((c) => ({ id: c.id, name: c.name }))}
      isAuthorAccount={user?.role === "author"}
      reportHistory={history}
      aiConfigured={Boolean(process.env.ANTHROPIC_API_KEY)}
      originalityConfigured={copyleaksConfigured()}
      initialTab={typeof query.tab === "string" ? query.tab : undefined}
    />
  );
}
