import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

/** The frame of the team login pages: logo, a card, and the way to MYHitch sign-in for everyone else. */
export function TeamCard({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-[100svh] items-center justify-center bg-bg-secondary p-6">
      <div className="w-full max-w-[420px]">
        <Link href="/" className="mb-6 flex justify-center">
          <Image src="/images/logo.png" alt="MYHitch Lens" width={260} height={147} priority className="h-14 w-auto object-contain" />
        </Link>
        <div className="rounded-2xl border border-line bg-bg-primary p-8 shadow-card max-[480px]:p-6">
          <h1 className="font-heading text-xl font-bold text-text-main">{title}</h1>
          {subtitle && <p className="mt-1.5 text-[13px] leading-relaxed text-text-muted">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </div>
        <p className="mt-5 text-center text-[12.5px] text-text-muted">
          Company owner, author or reader?{" "}
          <Link href="/auth/login?sso=1" className="font-semibold text-primary hover:underline">
            Sign in with MYHitch
          </Link>
        </p>
      </div>
    </div>
  );
}
