import { redirect } from "next/navigation";

import { auth } from "@/auth";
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
  const member =
    session.user.role === "corporate" &&
    (await prisma.orgMembership.findFirst({ where: { userId: session.user.id }, select: { id: true } }));
  if (!member) redirect("/author-dashboard");

  const overview = await getCompanyOverview();

  const [articles, reviewQueue] = await Promise.all([
    overview.can.write ? listMyCompanyArticles() : Promise.resolve([]),
    overview.can.review ? listCompanyReviewQueue() : Promise.resolve([]),
  ]);

  return <CompanyDashboard overview={overview} articles={articles} reviewQueue={reviewQueue} />;
}
