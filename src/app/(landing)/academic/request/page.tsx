import type { Metadata } from "next";
import Link from "next/link";

import { auth } from "@/auth";
import { PageHero, HeroAccent } from "@/components/ui/Primitives";
import { academicAccessFor, myLatestAcademicRequest } from "@/lib/academic";
import { AcademicRequestForm } from "./AcademicRequestForm";

export const metadata: Metadata = {
  title: "Request Lens Academic | MYHitch Lens",
  description: "Universities and research institutions can request Lens Academic, MYHitch Lens's verified space for academic publishing.",
};

export const dynamic = "force-dynamic";

const STATUS_TEXT = {
  pending: "is being reviewed by the MYHitch team.",
  approved: "was approved.",
  rejected: "was not approved.",
} as const;

/** The Lens Academic request form. Open to everyone; a signed-in visitor also sees where their last request stands. */
export default async function AcademicRequestPage() {
  const session = await auth().catch(() => null);
  const userId = session?.user?.id ?? null;
  const [access, latest] = userId ? await Promise.all([academicAccessFor(userId), myLatestAcademicRequest(userId)]) : [null, null];

  return (
    <>
      <PageHero
        badge="Lens Academic"
        title={
          <>
            Request <HeroAccent>Lens Academic</HeroAccent>
          </>
        }
        subtitle="For Australian universities and academic institutions. Tell us about yours: MYHitch reviews every request, then turns Lens Academic on for your institution."
      />
      <main className="py-15">
        <div className="mx-auto flex max-w-[820px] flex-col gap-6 px-6 max-[480px]:px-5">
          {access?.enabled ? (
            <div className="rounded-xl border border-primary/40 bg-primary-glow px-5 py-4 text-[14px] text-text-main">
              Lens Academic is already on for your account through <strong>{access.institution?.name}</strong>.{" "}
              <Link href="/lens-academic" className="font-semibold text-primary hover:underline">
                Open the Lens Academic feed
              </Link>
            </div>
          ) : latest ? (
            <div className="rounded-xl border border-line bg-bg-secondary px-5 py-4 text-[14px] text-text-main">
              Your request for <strong>{latest.institutionName}</strong> {STATUS_TEXT[latest.status]}
              {latest.status === "rejected" && latest.decisionNote ? ` ${latest.decisionNote}` : ""}
            </div>
          ) : null}
          <AcademicRequestForm defaultEmail={session?.user?.email ?? undefined} />
          <p className="text-center text-[13px] text-text-muted">
            Want to know more first?{" "}
            <Link href="/academic" className="font-semibold text-primary hover:underline">
              About Lens Academic
            </Link>
          </p>
        </div>
      </main>
    </>
  );
}
