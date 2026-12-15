"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/cn";

const LINKS = [
  { href: "/research", label: "My papers" },
  { href: "/research/supervisors", label: "Supervisors" },
  { href: "/research/supervising", label: "Supervising" },
  { href: "/research/circles", label: "Review circles" },
  { href: "/research/events", label: "Webinars & challenges" },
  { href: "/research/mentors", label: "Mentors" },
  { href: "/research/career", label: "Portfolio & career" },
  { href: "/research/guides", label: "Guides" },
];

/**
 * The Research Studio's own menu, under the page header. "Supervisors" (find a supervisor, your chats) is for
 * students; "Supervising" is for staff and anyone who supervises a paper.
 */
export function StudioNav({ showSupervising, showSupervisors }: { showSupervising: boolean; showSupervisors: boolean }) {
  const path = usePathname();
  const shown = LINKS.filter((l) => (l.href === "/research/supervising" ? showSupervising : l.href === "/research/supervisors" ? showSupervisors : true));
  return (
    <nav className="mb-5 flex gap-1 overflow-x-auto rounded-xl border border-line/60 bg-bg-secondary p-1.5" aria-label="Research Studio">
      {shown.map((l) => {
        // "/research/supervisors" must not light up "/research/supervising" and the other way round.
        const active = l.href === "/research" ? path === "/research" : path === l.href || path.startsWith(`${l.href}/`);
        return (
          <Link key={l.href} href={l.href} className={cn("shrink-0 rounded-lg px-3.5 py-2 text-[13px] font-semibold transition-colors", active ? "bg-primary text-text-inverse" : "text-text-muted hover:bg-bg-tertiary hover:text-text-main")}>
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
