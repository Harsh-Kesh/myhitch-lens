"use client";

import Link from "next/link";
import { useActionState, useState } from "react";

import { Button } from "@/components/ui/Button";
import { formControl, formLabel } from "@/components/ui/Form";

import { forgotPassword, setTeamPassword, teamSignIn, type FormState } from "./actions";

function ErrorLine({ state }: { state: FormState }) {
  return state?.error ? (
    <p role="alert" className="text-[12.5px] font-medium text-danger">
      {state.error}
    </p>
  ) : null;
}

export function SignInForm({ next, email: initialEmail }: { next: string; email: string }) {
  const [state, action, pending] = useActionState(teamSignIn, undefined);
  // Kept in state: after a wrong password the form is reset, and the email shouldn't have to be typed again.
  const [email, setEmail] = useState(initialEmail);
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />
      <div>
        <label className={formLabel} htmlFor="email">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={formControl}
        />
      </div>
      <div>
        <div className="flex items-baseline justify-between">
          <label className={formLabel} htmlFor="password">
            Password
          </label>
          <Link href="/team-login/forgot" className="text-[12px] font-semibold text-primary hover:underline">
            Forgot password?
          </Link>
        </div>
        <input id="password" name="password" type="password" autoComplete="current-password" required className={formControl} />
      </div>
      <ErrorLine state={state} />
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Signing in..." : "Sign in"}
      </Button>
    </form>
  );
}

export function ForgotForm() {
  const [state, action, pending] = useActionState(forgotPassword, undefined);
  if (state?.sent) {
    return (
      <div className="flex flex-col gap-4">
        <p className="rounded-lg border border-success/40 bg-success/10 px-4 py-3 text-[13px] text-text-main">
          If that email has a team login, we&apos;ve sent it a link to choose a new password. It works for an hour. Check your
          spam folder if it doesn&apos;t arrive, or ask your company&apos;s owner to send you one.
        </p>
        <Link href="/team-login" className="text-center text-[13px] font-semibold text-primary hover:underline">
          Back to sign in
        </Link>
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-4">
      <div>
        <label className={formLabel} htmlFor="email">
          Email
        </label>
        <input id="email" name="email" type="email" autoComplete="username" required className={formControl} />
      </div>
      <ErrorLine state={state} />
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Sending..." : "Send me a reset link"}
      </Button>
      <Link href="/team-login" className="text-center text-[13px] font-semibold text-primary hover:underline">
        Back to sign in
      </Link>
    </form>
  );
}

export function SetPasswordForm({ token, email, minLength, label }: { token: string; email: string; minLength: number; label: string }) {
  const [state, action, pending] = useActionState(setTeamPassword, undefined);
  const [show, setShow] = useState(false);
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="token" value={token} />
      {/* Lets password managers save it against the right account. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <div>
        <label className={formLabel} htmlFor="password">
          New password
        </label>
        <input
          id="password"
          name="password"
          type={show ? "text" : "password"}
          autoComplete="new-password"
          required
          minLength={minLength}
          maxLength={200}
          className={formControl}
        />
        <p className="mt-1 text-[11.5px] text-text-muted">At least {minLength} characters. A short sentence works well.</p>
      </div>
      <div>
        <label className={formLabel} htmlFor="confirm">
          Type it again
        </label>
        <input id="confirm" name="confirm" type={show ? "text" : "password"} autoComplete="new-password" required maxLength={200} className={formControl} />
      </div>
      <label className="flex items-center gap-2 text-[12.5px] text-text-muted">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="accent-primary" /> Show password
      </label>
      <ErrorLine state={state} />
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? "Saving..." : label}
      </Button>
    </form>
  );
}
