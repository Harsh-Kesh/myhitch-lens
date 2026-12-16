import type { Metadata } from "next";

import { LegalDocPage } from "@/components/legal/LegalDocPage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Privacy Policy" };

/** The live privacy_policy from MYHitch NexBoard; until there is one, a link to NEXT_PUBLIC_PRIVACY_URL. */
export default function PrivacyPage({ searchParams }: { searchParams: Promise<{ version?: string }> }) {
  return <LegalDocPage type="privacy_policy" title="Privacy Policy" fallbackUrl={process.env.NEXT_PUBLIC_PRIVACY_URL} query={searchParams} />;
}
