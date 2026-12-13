/** What an industry contact request is about (lib/researchContact.ts). Client-safe. */
export const CONTACT_PURPOSES = [
  { value: "partnership", label: "Research partnership" },
  { value: "sponsorship", label: "Sponsorship or funding" },
  { value: "licensing", label: "Licensing the work" },
  { value: "hiring", label: "Hiring or consulting" },
  { value: "other", label: "Something else" },
] as const;

export type ContactPurpose = (typeof CONTACT_PURPOSES)[number]["value"];

export const isContactPurpose = (v: unknown): v is ContactPurpose => CONTACT_PURPOSES.some((p) => p.value === v);

export const purposeLabel = (v: string) => CONTACT_PURPOSES.find((p) => p.value === v)?.label ?? v;
