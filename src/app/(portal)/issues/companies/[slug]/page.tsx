import Link from "next/link";
import { notFound } from "next/navigation";

import { listPublishedIssues } from "@/lib/companyMagazine";

import { Shelf } from "../Shelf";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const [latest] = await listPublishedIssues((await params).slug);
  return { title: `${latest?.name ?? "Company magazine"} | MYHitch Lens` };
}

/** Every published issue of one company's magazine, newest first. */
export default async function CompanyMagazinePage({ params }: Props) {
  const issues = await listPublishedIssues((await params).slug);
  if (!issues.length) notFound();
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <Link href="/issues/companies" className="text-[13px] font-semibold text-primary hover:underline">
        ← Company magazines
      </Link>
      <h1 className="mt-2 text-2xl font-bold">{issues[0].name}</h1>
      <p className="mt-1 text-sm opacity-70">By {issues[0].orgName}</p>
      <Shelf issues={issues} by="month" />
    </div>
  );
}
