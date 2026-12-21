import { notFound } from "next/navigation";

import { getReleasedIssue } from "@/lib/businessMagazine";

import { BusinessIssueReader } from "./BusinessIssueReader";

type Props = { params: Promise<{ month: string }>; searchParams: Promise<{ page?: string }> };

export async function generateMetadata({ params }: Props) {
  const issue = await getReleasedIssue((await params).month);
  return { title: issue ? `${issue.title} | MYHitch Lens` : "Business magazine | MYHitch Lens" };
}

/** One released Business magazine issue, as a flipbook: Lens's cover, then each company's page. */
export default async function BusinessIssuePage({ params, searchParams }: Props) {
  const [{ month }, { page }] = await Promise.all([params, searchParams]);
  const issue = await getReleasedIssue(month);
  if (!issue) notFound();
  return <BusinessIssueReader issue={issue} startPage={Math.max(1, Number(page) || 1)} />;
}
