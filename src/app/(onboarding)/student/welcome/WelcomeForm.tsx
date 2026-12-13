"use client";

import { useState, useTransition, type FormEvent } from "react";

import { buttonClasses } from "@/components/ui/Button";

import { finishStudentWelcome } from "./actions";

const field = "rounded-lg border border-line bg-bg-primary px-3 py-2.5 text-[14.5px] text-text-main outline-none focus:border-primary";
const label = "text-[13px] font-semibold text-text-main";

export function WelcomeForm({
  university,
  displayName,
  departments,
  departmentId,
  levels,
  inviteId,
}: {
  university: string;
  displayName: string;
  departments: { id: string; name: string }[];
  departmentId: string | null;
  levels: string[];
  inviteId: string | null;
}) {
  const [name, setName] = useState(displayName);
  const [dept, setDept] = useState(departmentId ?? "");
  const [level, setLevel] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await finishStudentWelcome({ displayName: name, departmentId: dept, studyLevel: level, agreed, inviteId });
      if ("error" in r) setError(r.error);
      // A full load, so the sidebar and badge pick up the new membership.
      else window.location.assign("/student");
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-4 max-[560px]:grid-cols-1">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="w-name" className={label}>
            Your name
          </label>
          <input id="w-name" required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} className={field} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="w-uni" className={label}>
            University
          </label>
          <input id="w-uni" readOnly value={university} className={field + " bg-bg-tertiary text-text-muted"} />
        </div>
        {departments.length ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="w-dept" className={label}>
              School or department
            </label>
            <select id="w-dept" value={dept} onChange={(e) => setDept(e.target.value)} className={field}>
              <option value="">Not sure yet</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="w-level" className={label}>
            Level of study (optional)
          </label>
          <select id="w-level" value={level} onChange={(e) => setLevel(e.target.value)} className={field}>
            <option value="">Choose…</option>
            {levels.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex flex-col gap-2 rounded-xl border border-primary/30 bg-primary-glow/40 p-4">
        <h2 className="font-heading text-[16px] font-bold text-text-main">Your access comes from your university</h2>
        <ul className="list-disc pl-5 text-[13.5px] leading-relaxed text-text-main">
          <li>The Research Studio, paper health reports and a monthly AI allowance</li>
          <li>Your papers are published through {university}</li>
          <li>Nothing to buy while you are a student</li>
        </ul>
      </div>

      <label className="flex cursor-pointer items-start gap-2.5 text-[14px] leading-relaxed text-text-main">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1 size-4 accent-[var(--primary-deep)]" />
        <span>I&apos;ve read {university}&apos;s rules on academic integrity and using AI in my work.</span>
      </label>

      {error ? <p className="rounded-lg border border-danger/40 bg-danger/8 px-3 py-2 text-[13px] font-medium text-danger">{error}</p> : null}

      <button type="submit" disabled={pending || !agreed} className={buttonClasses("primary", "md", "w-full")}>
        {pending ? "Setting up…" : inviteId ? `Join ${university} and open my dashboard` : "Go to my Student Dashboard"}
      </button>
    </form>
  );
}
