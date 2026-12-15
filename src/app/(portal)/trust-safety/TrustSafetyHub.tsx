"use client";

import { useState, type ComponentProps } from "react";

import { ClockIcon, ShieldIcon } from "@/components/ui/icons";
import { ViewHeader } from "@/components/ui/ViewHeader";
import { cn } from "@/lib/cn";
import type { CommentReportRow } from "@/lib/comments";
import type { StaffAuditRow } from "@/lib/staffAudit";
import { ModerationQueue } from "../moderation/ModerationQueue";
import { CommentReportsQueue } from "./CommentReportsQueue";
import { EditorialAppealsQueue, type EditorialAppealRow } from "./EditorialAppealsQueue";
import { StaffActivityLog } from "./StaffActivityLog";

type ModerationProps = ComponentProps<typeof ModerationQueue>;
export type HubTab = "moderation" | "appeals" | "comments" | "activity";

export function TrustSafetyHub({
  reports,
  appeals,
  editorialAppeals,
  categories,
  totals,
  commentReports,
  activity,
  initialTab = "moderation",
}: {
  reports: ModerationProps["reports"];
  appeals: ModerationProps["appeals"];
  editorialAppeals: EditorialAppealRow[];
  categories: { id: string; name: string }[];
  /** How many wait in all; each list holds only the oldest page of them. */
  totals: { reports: number; appeals: number; editorialAppeals: number };
  commentReports: CommentReportRow[];
  activity: { rows: StaffAuditRow[]; nextBefore: string | null; isFirstPage?: boolean };
  initialTab?: HubTab;
}) {
  const [tab, setTab] = useState<HubTab>(initialTab);
  const openReportsAndAppeals = totals.reports + totals.appeals;
  const shownOfTotal = reports.length < totals.reports || appeals.length < totals.appeals || editorialAppeals.length < totals.editorialAppeals;

  return (
    <>
      <ViewHeader
        title="Trust & Safety"
        subtitle="Copyright moderation, editorial appeals, reported comments and a log of every staff decision, in one place."
      />

      <div className="mb-5 flex gap-1 border-b border-line">
        {(
          [
            ["moderation", "Copyright Moderation", ShieldIcon, openReportsAndAppeals],
            ["appeals", "Editorial Appeals", ClockIcon, totals.editorialAppeals],
            ["comments", "Reported Comments", ShieldIcon, commentReports.length],
            ["activity", "Staff Activity", ClockIcon, 0],
          ] as const
        ).map(([key, label, Icon, count]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={cn(
              "flex cursor-pointer items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors",
              tab === key
                ? "border-primary text-primary"
                : "border-transparent text-text-muted hover:text-text-main",
            )}
          >
            <Icon className="size-4" />
            {label}
            {count > 0 && (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[10.5px] font-bold",
                  tab === key ? "bg-primary-glow text-primary" : "bg-bg-tertiary text-text-muted",
                )}
              >
                {count}
              </span>
            )}
          </button>
        ))}
      </div>

      {shownOfTotal && (tab === "moderation" || tab === "appeals") && (
        <p className="mb-4 rounded-md border border-line bg-bg-tertiary px-3 py-2 text-[12.5px] text-text-muted">
          Showing the oldest 100 of each queue. Decide these and the next ones appear.
        </p>
      )}
      {tab === "moderation" && <ModerationQueue reports={reports} appeals={appeals} hideHeader />}
      {tab === "appeals" && <EditorialAppealsQueue appeals={editorialAppeals} categories={categories} />}
      {tab === "comments" && <CommentReportsQueue rows={commentReports} />}
      {tab === "activity" && <StaffActivityLog rows={activity.rows} nextBefore={activity.nextBefore} isFirstPage={activity.isFirstPage ?? true} />}
    </>
  );
}
