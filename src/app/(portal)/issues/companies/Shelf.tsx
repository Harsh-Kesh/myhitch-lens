import Link from "next/link";

import { BusinessPageCanvas } from "@/components/business/BusinessPageCanvas";
import type { ShelfIssue } from "@/lib/companyMagazine";

/** Covers of companies' own magazines. `by` says what goes under each one. */
export function Shelf({ issues, by }: { issues: ShelfIssue[]; by: "magazine" | "month" }) {
  return (
    <ul className="mt-8 grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-4">
      {issues.map((i) => (
        <li key={i.href}>
          <Link href={by === "magazine" ? `/issues/companies/${i.slug}` : i.href} className="group block">
            <span className="block overflow-hidden rounded-md shadow-md ring-1 ring-black/5 transition group-hover:-translate-y-1 group-hover:shadow-xl">
              <BusinessPageCanvas design={i.cover} orgName={i.name} footer={null} />
            </span>
            <span className="mt-2 block text-sm font-semibold">{by === "magazine" ? i.name : i.title}</span>
            <span className="block text-xs opacity-60">{by === "magazine" ? `${i.orgName} · latest: ${i.label}` : `${i.label} · ${i.pageCount} pages`}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
