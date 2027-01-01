"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Button, buttonClasses } from "@/components/ui/Button";
import { dashCard } from "@/components/ui/DashboardKit";
import { formControlSm } from "@/components/ui/Form";
import { COVER_TEMPLATES, TEMPLATES, type PageDesign } from "@/lib/businessPageDesign";
import { cn } from "@/lib/cn";
import type { OwnStudioState, SavedIssue } from "@/lib/companyMagazine";
import { issueProblems, magazineFooter, MAX_OWN_PAGES, MAX_TITLE, pageName } from "@/lib/companyMagazineRules";

import { PageStudio, type StudioAnswer } from "../../magazine-page/MagazineStudio";
import { publishMagazineIssue, withdrawMagazineIssue } from "../actions";
import { UploadPages } from "./UploadPages";

/** The studio for one issue of the company's own magazine: the same page editor as the shared magazine's, plus a cover, a title, uploads and publishing. */
export function OwnMagazineStudio({ state }: { state: OwnStudioState }) {
  const router = useRouter();
  const { access, magazine, issue, last } = state;
  const [title, setTitle] = useState(issue.title);
  const [savedTitle, setSavedTitle] = useState(issue.title);
  // The version this browser is working from, so a colleague's newer one is never overwritten unseen.
  const base = useRef(issue.version);

  const live = issue.state === "live";
  const waiting = issue.status === "submitted";
  useEffect(() => {
    if (!waiting) return;
    const t = window.setInterval(() => router.refresh(), 15_000);
    return () => window.clearInterval(t);
  }, [waiting, router]);

  async function put(pages: PageDesign[], send: boolean): Promise<StudioAnswer> {
    try {
      const res = await fetch(`/api/company/magazine/${issue.id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ title, pages, base: base.current, send }) });
      const data = (await res.json().catch(() => null)) as { error: string } | (SavedIssue & { ok: true; notice?: string | null }) | null;
      if (!data) return { error: "Lens didn't answer. Please try again." };
      if ("error" in data) return data;
      base.current = data.version;
      setTitle(data.title);
      setSavedTitle(data.title);
      return data;
    } catch {
      return { error: "The connection dropped. Your work is still here; please try again." };
    }
  }
  const moved = (r: { error: string } | { ok: true }, status: "draft" | "approved"): StudioAnswer => ("error" in r ? r : { ok: true, status });

  return (
    <PageStudio
      kit={{
        title: magazine.name,
        subtitle: `${issue.label} issue. The first page is the cover; add as many pages as you like. MYHitch checks the issue before you publish it.`,
        orgName: magazine.name,
        maxPages: MAX_OWN_PAGES,
        backupKey: `lens-own-magazine:${issue.id}`,
        canEdit: access.canEdit,
        lockedNote: "You can look at this issue. It can be changed while your company is on Lens Business.",
        page: issue,
        statusText: {
          draft: { help: issue.online ? "Saved, not sent yet. Readers still see the version you published before." : undefined },
          submitted: { help: "MYHitch is checking this issue, usually within a few minutes. Changing it takes it back to draft." },
          changes_requested: { help: "MYHitch asked for changes. Update the issue and send it again." },
          approved: live
            ? { label: "Published", help: "Readers see exactly this version. If you change it, MYHitch checks the new version before you can publish it." }
            : { help: issue.canPublishNow ? "Approved. Publish it when you're ready. Changing it means MYHitch checks it again." : `Approved. You can publish it from the first day of ${issue.label}.` },
        },
        save: (pages) => put(pages, false),
        send: (pages) => put(pages, true),
        withdraw: async () => moved(await withdrawMagazineIssue(issue.id), "draft"),
        sentMessage: (n) => `Your issue (${n} pages) was sent to MYHitch for review.`,
        problems: (pages) => issueProblems(title, pages),
        problemsOnTop: true,
        extraDirty: title.trim() !== savedTitle,
        pageName,
        footer: (page, i) => magazineFooter(magazine.name, issue.label, page, i),
        templates: (cur) => (cur === 0 ? COVER_TEMPLATES : TEMPLATES),
        last,
        actions: ({ status, dirty, pending, run }) =>
          status === "approved" && !live && !dirty && issue.canPublishNow ? (
            <Button size="sm" disabled={pending} className="bg-emerald-600 hover:bg-emerald-700" onClick={() => run(async () => moved(await publishMagazineIssue(issue.id), "approved"), "Published. Readers can open it now.")}>
              {issue.publishedAt ? "Publish new version" : "Publish"}
            </Button>
          ) : null,
        top: (
          <div className={cn(dashCard, "mb-4 flex flex-wrap items-end gap-3 p-4 max-[480px]:p-4")}>
            <label className="flex min-w-[240px] flex-1 flex-col gap-1">
              <span className="text-[11px] font-semibold text-text-muted uppercase">Issue title</span>
              <input className={formControlSm} value={title} maxLength={MAX_TITLE} disabled={!access.canEdit} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <Link href="/company/magazine" className={buttonClasses("secondary", "sm")}>
              ← All issues
            </Link>
            {issue.online && (
              <Link href={issue.href} className={buttonClasses("secondary", "sm")}>
                Read it
              </Link>
            )}
          </div>
        ),
        upload: ({ cur, count, place }) => <UploadPages cur={cur} count={count} place={place} />,
      }}
    />
  );
}
