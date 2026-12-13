"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { formControl, formLabel } from "@/components/ui/Form";

import { savePortfolioAction } from "../actions";
import { Alert, useAction } from "../ui";

export function PortfolioSettings({ portfolioPublic, education, username }: { portfolioPublic: boolean; education: string; username: string }) {
  const [pub, setPub] = useState(portfolioPublic);
  const [edu, setEdu] = useState(education);
  const act = useAction();
  return (
    <div>
      <label className="flex items-center gap-2 text-[13px] text-text-main">
        <input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} /> Make my portfolio page public
      </label>
      <p className="mt-1 text-[11.5px] text-text-muted">Shows your name, bio, skills, education, institution, published papers, awards and Contributor Score. Never your email.</p>
      <label className={`${formLabel} mt-3`} htmlFor="education">
        Education
      </label>
      <input id="education" className={formControl} value={edu} maxLength={300} onChange={(e) => setEdu(e.target.value)} placeholder="BSc (Psychology), University of Sydney, 2024–" />
      <Button className="mt-2" size="sm" disabled={act.pending} onClick={() => void act.run(() => savePortfolioAction({ portfolioPublic: pub, education: edu }), { done: "Saved." })}>
        Save
      </Button>
      {portfolioPublic && username && (
        <p className="mt-2 text-[12.5px]">
          <Link href={`/students/${username}`} className="font-semibold text-primary" target="_blank">
            View your public page →
          </Link>
        </p>
      )}
      <Alert error={act.error} notice={act.notice} />
    </div>
  );
}
