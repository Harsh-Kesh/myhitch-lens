import Link from "next/link";

import { buttonClasses } from "@/components/ui/Button";
import { readLink } from "@/lib/teamLogin";
import { PASSWORD_MIN } from "@/lib/teamLoginRules";

import { TeamCard } from "../TeamCard";
import { SetPasswordForm } from "../TeamForms";

export const metadata = { title: "Set your password | MYHitch Lens" };

/** The page behind the one-time link in a team invitation (first password) or a reset email (new password). */
export default async function SetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  const link = await readLink(token);
  if (!link || typeof token !== "string") {
    return (
      <TeamCard title="This link doesn't work any more" subtitle="It has expired or was already used. Each link works once.">
        <div className="flex flex-col gap-3">
          <Link href="/team-login/forgot" className={buttonClasses("primary", "md", "w-full")}>
            Send me a new link
          </Link>
          <Link href="/team-login" className={buttonClasses("secondary", "md", "w-full")}>
            Sign in
          </Link>
          <p className="text-center text-[12px] text-text-muted">Never set a password? Ask your company&apos;s owner for a new invitation link.</p>
        </div>
      </TeamCard>
    );
  }
  const setup = link.purpose === "setup";
  return (
    <TeamCard
      title={setup ? `Welcome to ${link.company}'s team` : "Choose a new password"}
      subtitle={
        setup ? (
          <>
            Hi {link.displayName}. Choose a password for <span className="font-semibold text-text-main">{link.email}</span>. You&apos;ll
            use them to sign in to MYHitch Lens.
          </>
        ) : (
          <>
            For your {link.company} team login, <span className="font-semibold text-text-main">{link.email}</span>.
          </>
        )
      }
    >
      <SetPasswordForm token={token} email={link.email} minLength={PASSWORD_MIN} label={setup ? "Set password and sign in" : "Save and sign in"} />
    </TeamCard>
  );
}
