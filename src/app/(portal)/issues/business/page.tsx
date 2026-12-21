import Link from "next/link";

import { BusinessCover } from "@/components/business/BusinessCover";
import { listReleasedIssues } from "@/lib/businessMagazine";

export const metadata = { title: "Lens Business magazine | MYHitch Lens" };

/** Every released MYHitch Lens Business magazine issue, newest first. */
export default async function BusinessIssuesPage() {
  const issues = await listReleasedIssues();
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <Link href="/issues" className="text-[13px] font-semibold text-primary hover:underline">
        ← MYHitch Lens Magazine
      </Link>
      <h1 className="mt-2 text-2xl font-bold">MYHitch Lens Business</h1>
      <p className="mt-1 text-sm opacity-70">A monthly magazine of pages designed by the companies on Lens Business, reviewed by MYHitch.</p>
      {!issues.length ? (
        <p className="mt-10 rounded-xl border border-dashed p-10 text-center text-sm opacity-70">The first Business issue is on its way.</p>
      ) : (
        <ul className="mt-8 grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-4">
          {issues.map((i) => (
            <li key={i.month}>
              <Link href={`/issues/business/${i.month}`} className="group block">
                <span className="block overflow-hidden rounded-md shadow-md ring-1 ring-black/5 transition group-hover:-translate-y-1 group-hover:shadow-xl">
                  <BusinessCover title={i.title} label={i.label} companies={i.pages} />
                </span>
                <span className="mt-2 block text-sm font-semibold">{i.title}</span>
                <span className="block text-xs opacity-60">
                  {i.label} · {i.pages} {i.pages === 1 ? "company" : "companies"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
