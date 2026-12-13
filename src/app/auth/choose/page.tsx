import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { auth } from "@/auth";
import { BriefcaseIcon, FileTextIcon, GraduationCapIcon, UsersIcon } from "@/components/ui/icons";

export const metadata: Metadata = { title: "Sign in" };

/**
 * The Sign In button's page: one door per role. Students go to the student email step; the others go to the MYHitch
 * login with their `flow` (lib/signInFlow.ts), so only a business gets the portal's full sign-up. Automatic
 * redirects to /auth/login (expired sessions, protected pages, retries) don't pass through here.
 */
export default async function ChooseSignInPage() {
  const session = await auth();
  if (session?.user?.id) redirect("/auth/landing");

  return (
    <div className="flex min-h-[100svh] flex-col items-center justify-center gap-6 bg-bg-secondary p-6 max-[480px]:p-4">
      <Link href="/">
        <Image src="/images/logo.png" alt="MYHitch Lens" width={260} height={147} priority className="h-14 w-auto object-contain" />
      </Link>
      <div className="flex w-full max-w-[520px] flex-col gap-4 rounded-2xl border border-line bg-bg-primary p-8 shadow-card max-[480px]:p-5">
        <div className="text-center">
          <h1 className="font-heading text-2xl font-bold text-text-main">Sign in to Lens</h1>
          <p className="mt-1 text-[14px] text-text-muted">Choose how you use Lens.</p>
        </div>
        <Choice
          href="/auth/student"
          highlight
          icon={<GraduationCapIcon className="size-6" />}
          title="I'm a student"
          text="Sign in with your student email. Your university gives you access."
        />
        <Choice
          href="/auth/login?mode=signin&flow=author"
          icon={<FileTextIcon className="size-6" />}
          title="Author or reader"
          text="Write, publish and read on Lens. A quick sign-up: no business details."
        />
        <Choice
          href="/auth/login?mode=signin&flow=member&next=/institution"
          icon={<UsersIcon className="size-6" />}
          title="University staff"
          text="Owners, admins, editors and staff. Opens your Institution Console."
        />
        <Choice
          href="/auth/login?mode=signin&flow=business"
          icon={<BriefcaseIcon className="size-6" />}
          title="Business"
          text="A company account. Sign-up asks for your business details and a package."
        />
        <p className="text-center text-[12.5px] leading-relaxed text-text-muted">
          One MYHitch login for all of them. Lens never sees your password.
        </p>
      </div>
    </div>
  );
}

function Choice({ href, icon, title, text, highlight = false }: { href: string; icon: ReactNode; title: string; text: string; highlight?: boolean }) {
  return (
    <Link
      href={href}
      className={
        "flex items-center gap-4 rounded-xl border p-4 transition-colors hover:border-primary hover:bg-primary-glow/40 " +
        (highlight ? "border-primary bg-primary-glow/30" : "border-line")
      }
    >
      <span
        className={
          "flex size-12 shrink-0 items-center justify-center rounded-xl " + (highlight ? "bg-primary-deep text-text-inverse" : "bg-bg-tertiary text-text-main")
        }
      >
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="font-heading text-[17px] font-bold text-text-main">{title}</span>
        <span className="text-[13px] leading-snug text-text-muted">{text}</span>
      </span>
      <span aria-hidden="true" className="text-lg text-primary">
        ›
      </span>
    </Link>
  );
}
