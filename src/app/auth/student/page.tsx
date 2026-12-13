import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { universityForLink } from "@/lib/studentSignIn";

import { StudentEmailStep } from "./StudentEmailStep";

export const metadata: Metadata = { title: "Student sign-in" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * Student sign-in, step 1: the student types their student email and Lens finds their university before the MYHitch
 * (Auth0) login. A university's own link (?u=<slug>) names it up front.
 */
export default async function StudentSignInPage({ searchParams }: Props) {
  const session = await auth();
  if (session?.user?.id) redirect("/student");
  const { u } = await searchParams;
  const university = typeof u === "string" ? await universityForLink(u.slice(0, 80)) : null;

  return (
    <div className="flex min-h-[100svh] flex-col items-center justify-center gap-6 bg-bg-secondary p-6 max-[480px]:p-4">
      <div className="flex items-center gap-3">
        <Link href="/">
          <Image src="/images/logo.png" alt="MYHitch Lens" width={260} height={147} priority className="h-14 w-auto object-contain" />
        </Link>
        <span className="rounded-full bg-primary-glow px-2.5 py-1 text-[12px] font-semibold text-primary-deep">Student</span>
      </div>
      <StudentEmailStep university={university} />
    </div>
  );
}
