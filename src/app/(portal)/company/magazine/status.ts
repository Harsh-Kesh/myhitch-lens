import type { OwnIssueRow } from "@/lib/companyMagazine";

/** How an issue's state is shown to its company. */
export const ISSUE_STATE: Record<OwnIssueRow["state"], { label: string; tone: string; help: string }> = {
  draft: { label: "Draft", tone: "bg-bg-tertiary text-text-muted", help: "Not sent yet. Keep working on it, then send it to MYHitch." },
  submitted: { label: "With MYHitch", tone: "bg-amber-100 text-amber-800", help: "MYHitch is checking it. This usually takes a few minutes." },
  changes_requested: { label: "Changes requested", tone: "bg-red-100 text-red-700", help: "MYHitch sent it back. Change what it asks for and send it again." },
  approved: { label: "Approved", tone: "bg-emerald-100 text-emerald-800", help: "MYHitch approved it. Publish it when you're ready." },
  live: { label: "Published", tone: "bg-primary/10 text-primary", help: "Readers see exactly this version." },
};
