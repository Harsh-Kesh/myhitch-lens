import Link from "next/link";

import { listPublishedIssues } from "@/lib/companyMagazine";

import { Shelf } from "./Shelf";

export const metadata = { title: "Company magazines | MYHitch Lens" };

/** The magazines companies on Lens Business publish themselves, each shown by its latest issue. */
export default async function CompanyMagazinesPage() {
  const issues = await listPublishedIssues();
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <Link href="/issues" className="text-[13px] font-semibold text-primary hover:underline">
        ← MYHitch Lens Magazine
      </Link>
      <h1 className="mt-2 text-2xl font-bold">Company magazines</h1>
      <p className="mt-1 text-sm opacity-70">Monthly magazines made by the companies on Lens Business, each issue checked by MYHitch.</p>
      {issues.length ? <Shelf issues={issues} by="magazine" /> : <p className="mt-10 rounded-xl border border-dashed p-10 text-center text-sm opacity-70">The first company magazine is on its way.</p>}
    </div>
  );
}
