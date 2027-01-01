import { notFound } from "next/navigation";

import { getPublishedIssue } from "@/lib/companyMagazine";

import { CompanyIssueReader } from "./CompanyIssueReader";

type Props = { params: Promise<{ slug: string; month: string }>; searchParams: Promise<{ page?: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug, month } = await params;
  const issue = await getPublishedIssue(slug, month);
  return { title: issue ? `${issue.title} | MYHitch Lens` : "Company magazine | MYHitch Lens" };
}

/** One published issue of a company's own magazine, as a flipbook: the version MYHitch approved. */
export default async function CompanyIssuePage({ params, searchParams }: Props) {
  const [{ slug, month }, { page }] = await Promise.all([params, searchParams]);
  const issue = await getPublishedIssue(slug, month);
  if (!issue) notFound();
  return <CompanyIssueReader issue={issue} startPage={Math.max(1, Number(page) || 1)} />;
}
