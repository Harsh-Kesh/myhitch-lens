import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { magazineSummary } from "@/lib/companyMagazine";
import { prisma } from "@/lib/prisma";
import {
  getCompanyOverview,
  listCompanyReviewQueue,
  listMyCompanyArticles,
} from "./actions";
import { CompanyDashboard } from "./CompanyDashboard";

export default async function CompanyPage() {
  // Someone who isn't (or is no longer) in a company goes to their dashboard
  // instead of an error page.
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  const { role } = session.user;
  const member =
    role !== "editor" &&
    role !== "admin" &&
    (await prisma.orgMembership.findFirst({ where: { userId: session.user.id }, select: { id: true } }));
  if (!member) redirect(role === "author" ? "/author-dashboard" : role === "reader" ? "/reader-dashboard" : "/explore");

  const overview = await getCompanyOverview();

  const [articles, reviewQueue, magazine] = await Promise.all([
    overview.can.write ? listMyCompanyArticles() : Promise.resolve([]),
    overview.can.review ? listCompanyReviewQueue() : Promise.resolve([]),
    magazineSummary(session.user.id),
  ]);

  return <CompanyDashboard overview={overview} articles={articles} reviewQueue={reviewQueue} magazine={magazine} authorAccount={role === "author"} />;
}
