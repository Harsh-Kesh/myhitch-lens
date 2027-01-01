"use client";

import { BusinessPageCanvas } from "@/components/business/BusinessPageCanvas";
import { Flipbook } from "@/components/business/Flipbook";
import type { PublishedIssue } from "@/lib/companyMagazine";
import { magazineFooter } from "@/lib/companyMagazineRules";

/** Reads one issue of a company's own magazine: page 1 is the cover the company designed. */
export function CompanyIssueReader({ issue, startPage }: { issue: PublishedIssue; startPage: number }) {
  const draw = (n: number) => (
    <BusinessPageCanvas design={issue.pages[n - 1]} orgName={issue.name} pageNumber={n} footer={magazineFooter(issue.name, issue.label, issue.pages[n - 1], n - 1)} />
  );
  return (
    <Flipbook
      title={issue.title}
      count={issue.pages.length}
      startPage={startPage}
      address={`/issues/companies/${issue.slug}/${issue.month}`}
      back={{ href: `/issues/companies/${issue.slug}`, label: "Issues" }}
      drawPage={draw}
      drawThumb={draw}
      pageLabel={(n) => (n === 1 ? "Cover" : `Page ${n}`)}
    />
  );
}
