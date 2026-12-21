import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { buttonClasses } from "@/components/ui/Button";
import { ViewHeader } from "@/components/ui/ViewHeader";
import { businessSetupFor, getStudioState } from "@/lib/businessMagazine";

import { BusinessSetup } from "./BusinessSetup";
import { MagazineStudio } from "./MagazineStudio";

export const metadata = { title: "Magazine Page Studio | MYHitch Lens" };

/** A Lens Business company's own page in the Business magazine: designed here, approved by MYHitch. */
export default async function MagazinePageStudio() {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  const state = await getStudioState(session.user.id);
  if (!state) {
    // On Lens Business from their own dashboard, but no company yet: one step to set it up.
    const setup = await businessSetupFor(session.user.id);
    if (!setup) redirect("/author-dashboard");
    return (
      <>
        <ViewHeader title="Magazine Page Studio" subtitle="Up to 4 fully designed pages of your own in the monthly MYHitch Lens Business magazine." />
        <div className="rounded-xl border border-line bg-bg-secondary p-8 text-center max-[480px]:p-5">
          <p className="font-heading text-[17px] font-bold text-text-main">Set up your magazine page</p>
          <p className="mx-auto mt-2 mb-5 max-w-[540px] text-[13.5px] text-text-muted">
            Lens Business gives your business up to 4 pages of its own in every monthly issue. Design them any way you like: place
            text and pictures anywhere, then send them to MYHitch for approval. First, tell us the business name to show on it.
          </p>
          <BusinessSetup suggestedName={setup.suggestedName} />
        </div>
      </>
    );
  }

  // A team member the owner hasn't given the magazine page to.
  if (!state.access.allowed) redirect("/company");

  if (!state.access.onBusiness) {
    return (
      <>
        <ViewHeader title="Magazine Page Studio" subtitle="Your company's own, fully designed pages in the MYHitch Lens Business magazine." />
        <div className="rounded-xl border border-dashed border-line bg-bg-secondary p-10 text-center">
          <p className="font-heading text-[17px] font-bold text-text-main">Part of Lens Business</p>
          <p className="mx-auto mt-2 max-w-[520px] text-[13.5px] text-text-muted">
            Each month MYHitch releases the Lens Business magazine. Companies on Lens Business get up to 4 pages of their own in it and
            design them here, any way they like: colours, fonts, images, text and buttons.
          </p>
          {state.access.role === "owner" ? (
            <Link href="/business" className={buttonClasses("primary", "md", "mt-5")}>
              See Lens Business
            </Link>
          ) : (
            <p className="mt-4 text-[12.5px] text-text-muted">Ask your company&apos;s owner about Lens Business.</p>
          )}
        </div>
      </>
    );
  }

  return <MagazineStudio state={state} />;
}
