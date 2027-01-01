"use client";

import { BusinessCover } from "@/components/business/BusinessCover";
import { BusinessPageCanvas } from "@/components/business/BusinessPageCanvas";
import { Flipbook } from "@/components/business/Flipbook";
import type { ReleasedIssue } from "@/lib/businessMagazine";

/** Reads a released Business issue: page 1 is Lens's cover, then one page per company. */
export function BusinessIssueReader({ issue, startPage }: { issue: ReleasedIssue; startPage: number }) {
  const at = (n: number) => issue.pages[n - 2];
  return (
    <Flipbook
      title={issue.title}
      count={issue.pages.length + 1}
      startPage={startPage}
      address={`/issues/business/${issue.month}`}
      back={{ href: "/issues/business", label: "Issues" }}
      drawPage={(n) =>
        n === 1 ? (
          <BusinessCover title={issue.title} label={issue.label} companies={issue.pages.map((p) => p.orgName)} />
        ) : (
          <BusinessPageCanvas design={at(n).design} orgName={at(n).orgName} pageNumber={n} />
        )
      }
      drawThumb={(n) =>
        n === 1 ? <BusinessCover title={issue.title} label={issue.label} companies={issue.pages.length} /> : <BusinessPageCanvas design={at(n).design} orgName={at(n).orgName} />
      }
      pageLabel={(n) => (n === 1 ? "Cover" : at(n).orgName)}
    />
  );
}
