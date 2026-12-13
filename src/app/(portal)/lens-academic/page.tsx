import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { AcademicSampleCard } from "@/components/academic/AcademicSampleCard";
import { buttonClasses } from "@/components/ui/Button";
import { GraduationCapIcon } from "@/components/ui/icons";
import { ViewHeader } from "@/components/ui/ViewHeader";
import { academicAccessFor } from "@/lib/academic";
import { ACADEMIC_SAMPLES } from "@/lib/academicMock";

export const dynamic = "force-dynamic";

/**
 * The Lens Academic feed. Only for accounts MYHitch NexBoard has turned it on for (an approved institution request);
 * anyone else is shown how to request it. Sample content until university articles are published.
 */
export default async function LensAcademicPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/login");
  const access = await academicAccessFor(session.user.id);

  if (!access.enabled) {
    return (
      <>
        <ViewHeader title="Lens Academic" subtitle="Research publishing for universities, available on request." />
        <div className="mx-auto flex max-w-[560px] flex-col items-center gap-3 rounded-xl border border-dashed border-line bg-bg-secondary p-10 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-primary-glow text-primary">
            <GraduationCapIcon className="size-6" />
          </span>
          <p className="font-heading text-[17px] font-bold text-text-main">Lens Academic isn&apos;t on for your account</p>
          <p className="text-[13.5px] leading-[1.6] text-text-muted">
            It opens once your university requests it and MYHitch approves the request. Then every account on your
            university&apos;s email domain gets it.
          </p>
          <div className="mt-2 flex flex-wrap justify-center gap-3">
            <Link href="/academic/request" className={buttonClasses("primary", "sm")}>
              Request access
            </Link>
            <Link href="/academic" className={buttonClasses("secondary", "sm")}>
              About Lens Academic
            </Link>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <ViewHeader
        title="Lens Academic"
        subtitle={`Research from universities on Lens. On for you through ${access.institution?.name ?? "your institution"}.`}
      />
      <p className="mb-5 rounded-lg border border-dashed border-line px-4 py-2.5 text-[12.5px] text-text-muted">
        Sample content: these articles show how the feed will look. University articles appear here once they are published.
      </p>
      <div className="grid grid-cols-3 gap-5 max-[1300px]:grid-cols-2 max-[700px]:grid-cols-1">
        {ACADEMIC_SAMPLES.map((item) => (
          <AcademicSampleCard key={item.id} item={item} />
        ))}
      </div>
    </>
  );
}
