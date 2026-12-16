import type { Metadata } from "next";

import { LegalDocPage } from "@/components/legal/LegalDocPage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Terms of Service" };

/** The live terms_of_use from MYHitch NexBoard; until there is one, a link to NEXT_PUBLIC_TERMS_URL. */
export default function TermsPage({ searchParams }: { searchParams: Promise<{ version?: string }> }) {
  return <LegalDocPage type="terms_of_use" title="Terms of Service" fallbackUrl={process.env.NEXT_PUBLIC_TERMS_URL} query={searchParams} />;
}
