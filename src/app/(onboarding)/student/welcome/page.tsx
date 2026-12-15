import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { logoutUser } from "@/app/auth/actions";
import { auth } from "@/auth";
import { STUDY_LEVELS } from "@/lib/institutionRules";
import { welcomeStateFor } from "@/lib/studentSignIn";

import { WelcomeForm } from "./WelcomeForm";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Welcome to Lens Academic" };

/** The author door: lands on the role's home, never back on the student pages. */
const AS_AUTHOR = "/auth/landing?flow=author";

/**
 * Student sign-in, first time: a short welcome (name, school, level of study, the university's integrity and AI rules)
 * before the Student Dashboard. Also where a student waits for approval, and where an account that matched no
 * university finds out what to do.
 */
export default async function StudentWelcomePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/login?next=/student");
  const state = await welcomeStateFor(session.user.id);
  if (state.kind === "done") redirect("/student");
  if (state.kind === "not_student") redirect("/research");

  return (
    <div className="flex min-h-[100svh] flex-col items-center justify-center gap-6 bg-bg-secondary p-6 max-[480px]:p-4">
      <Link href="/">
        <Image src="/images/logo.png" alt="MYHitch Lens" width={260} height={147} priority className="h-14 w-auto object-contain" />
      </Link>

      {state.kind === "welcome" || state.kind === "invited" ? (
        <Card>
          <div className="flex flex-col gap-1">
            <p className="text-[13px] font-semibold text-success">
              {state.kind === "invited" ? `You're invited · Student at ${state.institution.name}` : `You're in · Student at ${state.institution.name}`}
            </p>
            <h1 className="font-heading text-[28px] font-bold leading-tight text-text-main">Welcome to Lens Academic, {state.displayName.split(/\s+/)[0] || "there"}</h1>
            <p className="text-[14.5px] text-text-muted">One quick step, only the first time.</p>
          </div>
          <WelcomeForm
            university={state.institution.name}
            displayName={state.displayName}
            departments={state.departments}
            departmentId={state.departmentId}
            levels={[...STUDY_LEVELS]}
            inviteId={state.inviteId}
          />
        </Card>
      ) : null}

      {state.kind === "waiting" ? (
        <Card>
          <h1 className="font-heading text-[26px] font-bold text-text-main">Waiting for {state.institution.name} to approve you</h1>
          <p className="text-[14.5px] leading-relaxed text-text-muted">
            Your university checks new students before they start. You&apos;ll get a notification once it approves you, and your Student
            Dashboard opens the next time you sign in.
          </p>
          <SignOut />
        </Card>
      ) : null}

      {state.kind === "none" ? (
        <Card>
          <h1 className="font-heading text-[26px] font-bold text-text-main">We couldn&apos;t match your account to a university</h1>
          <p className="text-[14.5px] leading-relaxed text-text-muted">
            You signed in as <strong className="text-text-main">{state.email}</strong>, which isn&apos;t a student email of a university on Lens Academic, and
            there&apos;s no student invitation for it.
          </p>
          <div className="flex flex-col gap-3">
            <Option href="/academic" title="Ask your university to add you" text="Your lecturer or library can invite this email. Not on Lens Academic yet? Share it with them." />
            <Option href={AS_AUTHOR} title="Continue as an author" text="Use Lens on your own. You can join your university later; your papers come with you." />
          </div>
          <p className="text-[13px] text-text-muted">Signed in with the wrong email?</p>
          <SignOut />
        </Card>
      ) : null}

      {state.kind === "full" ? (
        <Card>
          <h1 className="font-heading text-[26px] font-bold text-text-main">{state.institution.name} has no student places left</h1>
          <p className="text-[14.5px] leading-relaxed text-text-muted">
            Your email belongs to {state.institution.name}, but its Lens Academic plan is full right now. Ask your lecturer or library to free a place or
            invite you, and sign in again once they have.
          </p>
          <Option href={AS_AUTHOR} title="Continue as an author" text="Use Lens on your own meanwhile. Your papers come with you when you join." />
          <SignOut />
        </Card>
      ) : null}

      {state.kind === "closed" ? (
        <Card>
          <h1 className="font-heading text-[26px] font-bold text-text-main">{state.institution.name}&apos;s Lens Academic is paused</h1>
          <p className="text-[14.5px] leading-relaxed text-text-muted">
            Your Student Dashboard opens again once your university&apos;s account is active. Your papers are kept. Your lecturer or library can tell you more.
          </p>
          <Option href={AS_AUTHOR} title="Continue as an author" text="Use Lens on your own meanwhile." />
          <SignOut />
        </Card>
      ) : null}
    </div>
  );
}

function Card({ children }: { children: ReactNode }) {
  return <div className="flex w-full max-w-[640px] flex-col gap-5 rounded-2xl border border-line bg-bg-primary p-8 shadow-card max-[480px]:p-5">{children}</div>;
}

function Option({ href, title, text }: { href: string; title: string; text: string }) {
  return (
    <Link href={href} className="flex flex-col gap-1 rounded-xl border border-line p-4 transition-colors hover:border-primary hover:bg-primary-glow/40">
      <span className="text-[15px] font-semibold text-text-main">{title}</span>
      <span className="text-[13px] leading-snug text-text-muted">{text}</span>
    </Link>
  );
}

function SignOut() {
  return (
    <form action={logoutUser}>
      <button type="submit" className="text-[13.5px] font-semibold text-primary-deep hover:underline">
        Sign out
      </button>
    </form>
  );
}
