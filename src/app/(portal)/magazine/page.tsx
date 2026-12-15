import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { issueOf, issueOffsetFrom, listIssueArticles } from "@/lib/magazine";
import { MagazineCuration } from "./MagazineCuration";

/** Editor/admin: see how each monthly 128-page issue fills up and pick the lead article for each plan's pages. */
export default async function MagazinePage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const session = await auth();
  if (!session?.user) return null;
  if (!["editor", "admin"].includes(session.user.role)) redirect("/explore");

  const { month } = await searchParams;
  // Months from the current issue: a whole number within ten years either way (a huge ?month= used to crash the page).
  const parsed = month ? Number(month) : 0;
  const offset = Number.isInteger(parsed) ? Math.max(-120, Math.min(120, parsed)) : 0;
  const issue = issueOffsetFrom(new Date(), offset);
  const currentIssue = issueOf(new Date());
  const articles = await listIssueArticles(issue);

  return (
    <MagazineCuration
      issue={issue}
      articles={articles}
      monthOffset={offset}
      isCurrentIssue={issue.issueId === currentIssue.issueId}
    />
  );
}
