"use server";

import { auth } from "@/auth";
import { createAcademicRequest } from "@/lib/academic";
import { parseAcademicRequest, type FieldErrors } from "@/lib/academicRequest";

/** What was typed, sent back with an error so the form can show it again (a form action resets the form). */
export type FormValues = Record<string, string | string[]>;

function valuesOf(formData: FormData): FormValues {
  const out: FormValues = {};
  for (const [k, v] of formData.entries()) {
    if (k.startsWith("$ACTION") || typeof v !== "string") continue;
    if (k === "uses") out.uses = [...((out.uses as string[] | undefined) ?? []), v];
    else out[k] = v.slice(0, 2000);
  }
  return out;
}

export type RequestState =
  | { status: "idle" }
  | { status: "error"; message: string; errors?: FieldErrors; values: FormValues }
  | { status: "sent"; institution: string; email: string };

/**
 * Saves a Lens Academic request as pending, for MYHitch NexBoard to review. Open to visitors who are not signed in (a
 * university may not have a Lens account yet); when someone is signed in, the request is linked to their account so
 * approval turns Lens Academic on for them as well. The contact email becomes the Owner (lib/institutions.ts).
 */
export async function submitAcademicRequest(_prev: RequestState, formData: FormData): Promise<RequestState> {
  // A field people never see: forms filled in by bots usually fill it.
  if (String(formData.get("company_fax") ?? "") !== "") return { status: "sent", institution: "", email: "" };

  const parsed = parseAcademicRequest({
    institutionName: formData.get("institutionName"),
    institutionType: formData.get("institutionType"),
    website: formData.get("website"),
    emailDomain: formData.get("emailDomain"),
    country: formData.get("country"),
    department: formData.get("department"),
    contactName: formData.get("contactName"),
    contactRole: formData.get("contactRole"),
    contactEmail: formData.get("contactEmail"),
    contactPhone: formData.get("contactPhone"),
    academicStaff: formData.get("academicStaff"),
    students: formData.get("students"),
    uses: formData.getAll("uses"),
    message: formData.get("message"),
    consent: formData.get("consent") === "on",
  });
  const values = valuesOf(formData);
  if (!parsed.ok) return { status: "error", message: "Some details need fixing. Check the highlighted fields.", errors: parsed.errors, values };

  const session = await auth().catch(() => null);
  try {
    const result = await createAcademicRequest(parsed.value, session?.user?.id ?? null);
    if (result.ok) return { status: "sent", institution: parsed.value.institutionName, email: parsed.value.contactEmail };
    if (result.reason === "already_approved")
      return { status: "error", message: `Lens Academic is already on for ${parsed.value.emailDomain} (${result.institution}). Sign in with your university email to use it.`, values };
    if (result.reason === "already_pending")
      return { status: "error", message: `We already have a request for ${parsed.value.emailDomain} (${result.institution}) and are reviewing it. We'll be in touch soon.`, values };
    return { status: "error", message: "Too many requests from this email today. Please try again tomorrow.", values };
  } catch (e) {
    console.error("Lens Academic request failed", e);
    return { status: "error", message: "We couldn't send your request just now. Please try again in a minute.", values };
  }
}
