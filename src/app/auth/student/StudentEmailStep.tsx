"use client";

import Link from "next/link";
import { useState, useTransition, type FormEvent, type ReactNode } from "react";

import { buttonClasses } from "@/components/ui/Button";
import type { StudentEmailMatch } from "@/lib/institutionRules";

import { findStudentUniversity } from "./actions";

/** The MYHitch login, told this is a student signing in; lands on the Student Dashboard (or its welcome). */
function studentLoginHref(connection: string | null): string {
  const q = new URLSearchParams({ next: "/student", flow: "student" });
  if (connection) q.set("connection", connection);
  return `/auth/login?${q.toString()}`;
}

const card = "flex w-full max-w-[520px] flex-col gap-5 rounded-2xl border border-line bg-bg-primary p-8 shadow-card max-[480px]:p-5";

export function StudentEmailStep({ university }: { university: { name: string; slug: string } | null }) {
  const [email, setEmail] = useState("");
  const [match, setMatch] = useState<StudentEmailMatch | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = email.trim();
    if (!value) return;
    start(async () => {
      try {
        setMatch(await findStudentUniversity(value));
      } catch {
        setMatch({ kind: "invalid" });
      }
    });
  };
  const reset = () => {
    setMatch(null);
    setEmail("");
  };

  if (match?.kind === "none" || match?.kind === "personal") return <NotFound email={email.trim()} personal={match.kind === "personal"} onBack={reset} />;

  // A university's own link names it: an email of another university, or of none, isn't theirs.
  const otherUniversity = university && match?.kind === "student" && match.slug !== university.slug;

  return (
    <div className={card}>
      <div className="flex flex-col gap-1">
        <Link href="/auth/choose" className="text-[13px] font-medium text-primary-deep hover:underline">
          ← Back
        </Link>
        <h1 className="font-heading text-[26px] font-bold text-text-main">Student sign-in</h1>
        <p className="text-[14.5px] leading-relaxed text-text-muted">
          {university ? `Use the email ${university.name} gave you.` : "Use the email your university gave you."}
        </p>
      </div>

      {university && !match ? (
        <a
          href={studentLoginHref(null)}
          className="flex w-full flex-col gap-1 rounded-xl border border-primary/40 bg-primary-glow/30 p-4 text-left transition-colors hover:border-primary"
        >
          <span className="text-[15px] font-semibold text-text-main">{university.name} added me</span>
          <span className="text-[13px] leading-snug text-text-muted">
            Got an email from {university.name} about Lens? Sign in with that email and the password you set.
          </span>
        </a>
      ) : null}

      <form onSubmit={submit} className="flex flex-col gap-3">
        <label htmlFor="student-email" className="text-[13.5px] font-semibold text-text-main">
          Student email
        </label>
        <input
          id="student-email"
          type="email"
          autoComplete="email"
          required
          maxLength={320}
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (match) setMatch(null);
          }}
          placeholder="you@student.university.edu.au"
          className="rounded-lg border border-line bg-bg-primary px-3.5 py-3 text-[15px] text-text-main outline-none focus:border-primary"
        />
        {match?.kind === "invalid" ? <p className="text-[13px] font-medium text-danger">Enter a valid email address.</p> : null}
        {!match || match.kind === "invalid" ? (
          <button type="submit" disabled={pending} className={buttonClasses("primary", "md", "w-full")}>
            {pending ? "Checking…" : "Continue"}
          </button>
        ) : null}
      </form>

      {match?.kind === "student" && !otherUniversity ? (
        <>
          <div className="flex items-center gap-3 rounded-xl border border-success/30 bg-success/8 px-4 py-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-bg-primary font-heading text-[13px] font-bold text-success">
              {initials(match.name)}
            </span>
            <span className="flex flex-col">
              <span className="text-[15px] font-semibold text-text-main">{match.name}</span>
              <span className="text-[13px] text-text-muted">Your university is on Lens Academic. Access is free through it.</span>
            </span>
          </div>
          <a href={studentLoginHref(match.connection)} className={buttonClasses("primary", "md", "w-full text-center")}>
            Continue to sign in
          </a>
          <p className="text-[12.5px] leading-relaxed text-text-muted">
            We only use your email to find your university. You sign in on the next screen with MYHitch
            {match.connection ? ", or with your university's own login" : ""}.
          </p>
        </>
      ) : null}

      {otherUniversity && match?.kind === "student" ? (
        <Notice>
          That email belongs to {match.name}, not {university?.name}.{" "}
          <a href={studentLoginHref(match.connection)} className="font-semibold text-primary-deep hover:underline">
            Continue with {match.name}
          </a>{" "}
          or{" "}
          <button type="button" onClick={reset} className="font-semibold text-primary-deep hover:underline">
            use another email
          </button>
          .
        </Notice>
      ) : null}

      {match?.kind === "staff" ? (
        <Notice>
          That&apos;s a staff email at {match.name}. Staff sign in the normal way:{" "}
          <a href="/auth/login?mode=signin" className="font-semibold text-primary-deep hover:underline">
            sign in with MYHitch
          </a>
          . Students, use your student email.{" "}
          <a href={studentLoginHref(null)} className="font-semibold text-primary-deep hover:underline">
            Invited as a student? Sign in here
          </a>
          .
        </Notice>
      ) : null}

      {match?.kind === "paused" ? (
        <Notice>
          {match.name}&apos;s access to Lens Academic is paused right now. Please try again later, or ask your university.
        </Notice>
      ) : null}
    </div>
  );
}

function NotFound({ email, personal, onBack }: { email: string; personal: boolean; onBack: () => void }) {
  return (
    <div className={card}>
      <div className="flex flex-col gap-2">
        <button type="button" onClick={onBack} className="self-start text-[13px] font-medium text-primary-deep hover:underline">
          ← Try another email
        </button>
        <h1 className="font-heading text-[26px] font-bold text-text-main">
          {personal ? "Is this your student email?" : "We couldn't find your university"}
        </h1>
        <p className="text-[14.5px] leading-relaxed text-text-muted">
          {personal ? (
            <>
              <strong className="text-text-main">{email}</strong> is a personal email. It only works if your university invited it.
            </>
          ) : (
            <>
              <strong className="text-text-main">{email}</strong> isn&apos;t linked to a university on Lens Academic.
            </>
          )}
        </p>
      </div>
      <Option href={studentLoginHref(null)} title="I have an invitation" text="Your university invited or added this email. Continue to sign in." />
      <Option onClick={onBack} title="Use your student email" text="The one your university gave you, often ending in .edu.au." />
      <Option
        href="/academic"
        title="Ask your university to add you"
        text="Already on Lens Academic? Your lecturer or library can invite you. Not yet? Share Lens Academic with them."
      />
      <Option href="/auth/login?mode=signin&flow=business" title="Continue as an author instead" text="Write for the magazine on your own: sign-up asks for your business details. You can join your university later." />
    </div>
  );
}

function Option({ title, text, href, onClick }: { title: string; text: string; href?: string; onClick?: () => void }) {
  const cls = "flex w-full flex-col gap-1 rounded-xl border border-line p-4 text-left transition-colors hover:border-primary hover:bg-primary-glow/40";
  const body = (
    <>
      <span className="text-[15px] font-semibold text-text-main">{title}</span>
      <span className="text-[13px] leading-snug text-text-muted">{text}</span>
    </>
  );
  return href ? (
    <a href={href} className={cls}>
      {body}
    </a>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {body}
    </button>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-line bg-bg-tertiary px-4 py-3 text-[13.5px] leading-relaxed text-text-main">{children}</p>;
}

function initials(name: string): string {
  const words = name.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w) && !/^(of|the|and)$/i.test(w));
  return (words.slice(0, 2).map((w) => w[0]).join("") || name.slice(0, 2)).toUpperCase();
}
