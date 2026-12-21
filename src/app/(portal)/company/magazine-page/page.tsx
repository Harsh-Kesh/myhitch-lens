import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { buttonClasses } from "@/components/ui/Button";
import { ViewHeader } from "@/components/ui/ViewHeader";
import { getStudioState } from "@/lib/businessMagazine";

import { MagazineStudio } from "./MagazineStudio";

export const metadata = { title: "Magazine Page Studio | MYHitch Lens" };

/** A Lens Business company's own page in the Business magazine: designed here, approved by MYHitch. */
export default async function MagazinePageStudio() {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  const state = await getStudioState(session.user.id);
  if (!state) redirect("/author-dashboard");

  if (!state.access.onBusiness) {
    return (
      <>
        <ViewHeader title="Magazine Page Studio" subtitle="Your company's own, fully designed page in the MYHitch Lens Business magazine." />
        <div className="rounded-xl border border-dashed border-line bg-bg-secondary p-10 text-center">
          <p className="font-heading text-[17px] font-bold text-text-main">Part of Lens Business</p>
          <p className="mx-auto mt-2 max-w-[520px] text-[13.5px] text-text-muted">
            Each month MYHitch releases the Lens Business magazine. Companies on Lens Business get their own page in it and design
            it here, any way they like: colours, fonts, images, text and buttons.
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
