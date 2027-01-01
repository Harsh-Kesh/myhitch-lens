import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { buttonClasses } from "@/components/ui/Button";
import { ViewHeader } from "@/components/ui/ViewHeader";
import { businessSetupFor } from "@/lib/businessMagazine";
import { getOwnMagazine } from "@/lib/companyMagazine";

import { BusinessSetup } from "./BusinessSetup";
import { MagazineHome } from "./MagazineHome";

export const metadata = { title: "Magazine Studio | MYHitch Lens" };

const SUBTITLE = "Your company's own magazine: one issue a month, with as many pages as you like.";

/** A Lens Business company's own magazine: its name, and every issue with where it is. */
export default async function MagazineStudioPage() {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  const state = await getOwnMagazine(session.user.id);
  if (!state) {
    // On Lens Business from their own dashboard, but no company yet: one step to set it up.
    const setup = await businessSetupFor(session.user.id);
    if (!setup) redirect("/author-dashboard");
    return (
      <>
        <ViewHeader title="Magazine Studio" subtitle={SUBTITLE} />
        <div className="rounded-xl border border-line bg-bg-secondary p-8 text-center max-[480px]:p-5">
          <p className="font-heading text-[17px] font-bold text-text-main">Set up your business first</p>
          <p className="mx-auto mt-2 mb-5 max-w-[540px] text-[13.5px] text-text-muted">Your magazine belongs to your business. Tell us its name, then you can start the first issue.</p>
          <BusinessSetup suggestedName={setup.suggestedName} />
        </div>
      </>
    );
  }
  // A team member the owner hasn't given the magazine to.
  if (!state.access.allowed) redirect("/company");

  if (!state.access.onBusiness && !state.issues.length) {
    return (
      <>
        <ViewHeader title="Magazine Studio" subtitle={SUBTITLE} />
        <div className="rounded-xl border border-dashed border-line bg-bg-secondary p-10 text-center">
          <p className="font-heading text-[17px] font-bold text-text-main">Part of Lens Business</p>
          <p className="mx-auto mt-2 max-w-[520px] text-[13.5px] text-text-muted">
            Companies on Lens Business make their own magazine here: a cover and as many pages as they like, every month. MYHitch checks each issue, then the company publishes it.
          </p>
          {state.access.role === "owner" && (
            <Link href="/business" className={buttonClasses("primary", "md", "mt-5")}>
              See Lens Business
            </Link>
          )}
        </div>
      </>
    );
  }
  return <MagazineHome state={state} subtitle={SUBTITLE} />;
}
