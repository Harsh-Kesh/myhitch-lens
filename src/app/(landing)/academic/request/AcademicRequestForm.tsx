"use client";

import { useActionState, useRef, useState, type ReactNode } from "react";

import { Button, ButtonLink } from "@/components/ui/Button";
import { formControl, formLabel, workspacePanel } from "@/components/ui/Form";
import { CheckCircleIcon } from "@/components/ui/icons";
import { ACADEMIC_USES, INSTITUTION_TYPES, type FieldErrors } from "@/lib/academicRequest";
import { cn } from "@/lib/cn";
import { submitAcademicRequest, type FormValues, type RequestState } from "./actions";
import { CountryField } from "./CountryField";
import { InstitutionPicker, type InstitutionMatch } from "./InstitutionPicker";

const sectionTitle = "mb-4 font-heading text-[17px] font-bold text-text-main";

function Field({
  name,
  label,
  hint,
  error,
  required,
  children,
  className,
}: {
  name: string;
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col", className)}>
      <label htmlFor={name} className={formLabel}>
        {label}
        {required && <span className="text-primary"> *</span>}
      </label>
      {children}
      {error ? (
        <p id={`${name}-error`} className="mt-1.5 text-[12.5px] text-red-600">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-[12px] text-text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export function AcademicRequestForm({ defaultEmail }: { defaultEmail?: string }) {
  const [state, action, pending] = useActionState<RequestState, FormData>(submitAcademicRequest, { status: "idle" });
  const [institutionType, setInstitutionType] = useState("university");
  const [picked, setPicked] = useState<InstitutionMatch | null>(null);
  const websiteRef = useRef<HTMLInputElement>(null);
  const domainRef = useRef<HTMLInputElement>(null);
  /** What choosing an institution filled in, so choosing another replaces it but never what was typed by hand. */
  const filled = useRef<{ website?: string; domain?: string }>({});

  function onPick(match: InstitutionMatch | null) {
    setPicked(match);
    if (!match) return;
    const fill = (el: HTMLInputElement | null, value: string | null, key: "website" | "domain") => {
      if (!el || !value) return;
      if (el.value.trim() === "" || el.value === filled.current[key]) {
        el.value = value;
        filled.current[key] = value;
      }
    };
    fill(websiteRef.current, match.website, "website");
    fill(domainRef.current, match.domain, "domain");
  }

  if (state.status === "sent") {
    return (
      <div className={cn(workspacePanel, "flex flex-col items-center gap-3 py-12 text-center")}>
        <CheckCircleIcon className="size-10 text-primary" />
        <h2 className="font-heading text-[22px] font-bold text-text-main">Request received</h2>
        <p className="max-w-[520px] text-[14.5px] leading-[1.7] text-text-muted">
          {`Thanks${state.institution ? `, we've got the request for ${state.institution}` : ""}. The MYHitch team will review it and email ${state.email || "you"} once it is decided. When it is approved, ${state.email || "the contact email"} gets the Owner invitation: the owner signs in with a MYHitch business profile (your institution's details), then invites your staff. Students join with their student email.`}
        </p>
        <ButtonLink href="/academic" variant="secondary" className="mt-2">
          Back to Lens Academic
        </ButtonLink>
      </div>
    );
  }

  const errors: FieldErrors = state.status === "error" ? (state.errors ?? {}) : {};
  const values: FormValues = state.status === "error" ? state.values : {};
  const v = (k: string) => (typeof values[k] === "string" ? (values[k] as string) : "");
  const chosenUses = Array.isArray(values.uses) ? values.uses : [];
  const err = (k: keyof FieldErrors) => errors[k];
  const control = (k: keyof FieldErrors) => cn(formControl, err(k) && "border-red-500 focus:border-red-500 focus:ring-red-500/20");
  const aria = (k: keyof FieldErrors) => (err(k) ? { "aria-invalid": true, "aria-describedby": `${k}-error` } : {});
  // A form action resets the form; a new key after each answer puts back what was typed.
  const formKey = state.status === "error" ? `${state.message}|${JSON.stringify(values)}` : "new";

  return (
    <form key={formKey} action={action} noValidate className={cn(workspacePanel, "flex flex-col gap-8")}>
      {state.status === "error" && (
        <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-[13.5px] text-red-700">
          {state.message}
        </div>
      )}

      {/* hidden from people; a bot that fills every field gives itself away */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 overflow-hidden">
        <label htmlFor="company_fax">Fax</label>
        <input id="company_fax" name="company_fax" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      <section>
        <h2 className={sectionTitle}>Institution</h2>
        <div className="grid grid-cols-2 gap-5 max-[640px]:grid-cols-1">
          <Field
            name="institutionName"
            label="Institution name"
            required
            error={err("institutionName")}
            hint={
              picked
                ? `Matched in the Research Organization Registry: ror.org/${picked.id}`
                : "Type the name, then choose it from the list (Australian institutions, from ror.org)."
            }
            className="col-span-2 max-[640px]:col-span-1"
          >
            <InstitutionPicker
              type={institutionType}
              defaultName={v("institutionName")}
              defaultRorId={v("rorId")}
              invalid={Boolean(err("institutionName"))}
              describedBy={err("institutionName") ? "institutionName-error" : undefined}
              onPick={onPick}
            />
          </Field>
          <Field name="institutionType" label="Type" required error={err("institutionType")}>
            <select
              id="institutionType"
              name="institutionType"
              className={control("institutionType")}
              value={institutionType}
              onChange={(e) => setInstitutionType(e.target.value)}
              {...aria("institutionType")}
            >
              {INSTITUTION_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <Field name="country" label="Country" required error={err("country")} hint="Lens Academic is open to Australian institutions for now.">
            <CountryField />
          </Field>
          <Field name="website" label="Website" required error={err("website")}>
            <input ref={websiteRef} id="website" name="website" className={control("website")} defaultValue={v("website")} placeholder="https://www.scu.edu.au" maxLength={200} required {...aria("website")} />
          </Field>
          <Field name="emailDomain" label="Staff email domain" required error={err("emailDomain")} hint="Proves your institution. Staff join by the owner's invitation, not by this domain alone.">
            <input ref={domainRef} id="emailDomain" name="emailDomain" className={control("emailDomain")} defaultValue={v("emailDomain")} placeholder="scu.edu.au" maxLength={253} required {...aria("emailDomain")} />
          </Field>
          <Field name="department" label="Faculty or department" hint="Optional: leave blank if the request is for the whole institution." className="col-span-2 max-[640px]:col-span-1">
            <input id="department" name="department" className={formControl} defaultValue={v("department")} placeholder="Research Office" maxLength={150} />
          </Field>
          <Field name="academicStaff" label="Academic staff (approx.)" error={err("academicStaff")}>
            <input id="academicStaff" name="academicStaff" inputMode="numeric" className={control("academicStaff")} defaultValue={v("academicStaff")} placeholder="1200" maxLength={12} {...aria("academicStaff")} />
          </Field>
          <Field name="students" label="Students (approx.)" error={err("students")}>
            <input id="students" name="students" inputMode="numeric" className={control("students")} defaultValue={v("students")} placeholder="18000" maxLength={12} {...aria("students")} />
          </Field>
        </div>
      </section>

      <section>
        <h2 className={sectionTitle}>Your details</h2>
        <div className="grid grid-cols-2 gap-5 max-[640px]:grid-cols-1">
          <Field name="contactName" label="Full name" required error={err("contactName")}>
            <input id="contactName" name="contactName" autoComplete="name" className={control("contactName")} defaultValue={v("contactName")} placeholder="Dr. Jane Smith" maxLength={120} required {...aria("contactName")} />
          </Field>
          <Field name="contactRole" label="Role" required error={err("contactRole")}>
            <input id="contactRole" name="contactRole" autoComplete="organization-title" className={control("contactRole")} defaultValue={v("contactRole")} placeholder="Head of Research Office" maxLength={120} required {...aria("contactRole")} />
          </Field>
          <Field name="contactEmail" label="University email" required error={err("contactEmail")} hint="Must be on the staff email domain above.">
            <input id="contactEmail" name="contactEmail" type="email" autoComplete="email" className={control("contactEmail")} defaultValue={v("contactEmail") || defaultEmail || ""} placeholder="jane.smith@scu.edu.au" maxLength={254} required {...aria("contactEmail")} />
          </Field>
          <Field name="contactPhone" label="Phone" error={err("contactPhone")}>
            <input id="contactPhone" name="contactPhone" type="tel" autoComplete="tel" className={control("contactPhone")} defaultValue={v("contactPhone")} placeholder="+61 2 0000 0000" maxLength={40} {...aria("contactPhone")} />
          </Field>
        </div>
      </section>

      <section>
        <h2 className={sectionTitle}>How you&apos;ll use Lens Academic</h2>
        <fieldset aria-describedby={err("uses") ? "uses-error" : undefined}>
          <legend className="sr-only">Planned uses</legend>
          <div className="grid grid-cols-2 gap-3 max-[640px]:grid-cols-1">
            {ACADEMIC_USES.map((u) => (
              <label key={u.value} className="flex cursor-pointer items-center gap-3 rounded-lg border border-line bg-bg-primary px-4 py-3 text-[13.5px] text-text-main has-[:checked]:border-primary has-[:checked]:bg-primary-glow">
                <input type="checkbox" name="uses" value={u.value} defaultChecked={chosenUses.includes(u.value)} className="size-4 accent-[var(--primary)]" />
                {u.label}
              </label>
            ))}
          </div>
          {err("uses") && (
            <p id="uses-error" className="mt-1.5 text-[12.5px] text-red-600">
              {err("uses")}
            </p>
          )}
        </fieldset>
        <div className="mt-5">
          <Field name="message" label="Anything else we should know?">
            <textarea id="message" name="message" rows={4} className={formControl} defaultValue={v("message")} placeholder="Which faculties will start first, journals you run, timelines..." maxLength={2000} />
          </Field>
        </div>
      </section>

      <div className="flex flex-col gap-4 border-t border-line pt-6">
        <label className="flex items-start gap-3 text-[13.5px] leading-[1.6] text-text-main">
          <input type="checkbox" name="consent" defaultChecked={values.consent === "on"} className="mt-1 size-4 accent-[var(--primary)]" aria-describedby={err("consent") ? "consent-error" : undefined} />
          <span>
            I&apos;m authorised to request Lens Academic for this institution, and I agree to MYHitch contacting me about this request.
          </span>
        </label>
        {err("consent") && (
          <p id="consent-error" className="-mt-2 text-[12.5px] text-red-600">
            {err("consent")}
          </p>
        )}
        <Button type="submit" disabled={pending} className="self-start max-[640px]:w-full">
          {pending ? "Sending..." : "Send request"}
        </Button>
      </div>
    </form>
  );
}
