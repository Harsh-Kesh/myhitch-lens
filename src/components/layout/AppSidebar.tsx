"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import {
  ArrowLeftIcon,
  BarChartIcon,
  BookIcon,
  BriefcaseIcon,
  CheckSquareIcon,
  CloseIcon,
  ColumnsIcon,
  CreditCardIcon,
  FileTextIcon,
  FolderIcon,
  GlobeIcon,
  GraduationCapIcon,
  MailIcon,
  MenuIcon,
  PencilIcon,
  PowerIcon,
  SearchCircleIcon,
  SettingsIcon,
  ShieldIcon,
  UsersIcon,
} from "@/components/ui/icons";
import { useLensValue } from "@/hooks/useLensValue";
import { getUserName, getUserRole, ROLE_NAMES } from "@/lib/lensStore";
import { logoutUser } from "@/app/auth/actions";
import { cn } from "@/lib/cn";
import {
  consoleTabsFor,
  ROLE_LABELS,
  type InstitutionRoleName,
} from "@/lib/institutionRules";
import type { UserRole } from "@/lib/types";
import type { NotificationView } from "@/lib/notifications";
import { NotificationBell } from "./NotificationBell";

/*
 * The portal shell: sidebar, top bar and the content canvas. Its look follows the Berry admin design (MIT, CodedThemes:
 * a white sidebar with grouped menus, an 80px top bar, the page on a rounded tinted canvas), in the Lens theme.
 */

const navIcon = "size-[18px] shrink-0";

interface NavLink {
  href: string;
  label: string;
  icon: ReactNode;
  /** The sidebar section the link sits in. */
  group: string;
  /** Roles allowed to see the link; omit for "everyone". */
  roles?: UserRole[];
  /** Renders the editorial queue counter badge. */
  showQueueCount?: boolean;
  /** Only shown when the plan includes the Exchange Hub (sponsored articles). */
  needsExchange?: boolean;
  /** Only shown to company members and Lens Business subscribers (lib/businessMagazine.ts showsMagazineStudio). */
  needsMagazineStudio?: boolean;
  /** Only shown to company members (an author or reader can own a company too). */
  needsCompany?: boolean;
  /** For a company team member ("corporate"), only when the owner gave them the team analytics. */
  corporateNeedsAnalytics?: boolean;
  /** For a company team member ("corporate"), only when they look after the Business magazine page. */
  corporateNeedsMagazineStudio?: boolean;
  /** Only shown when MYHitch NexBoard has turned Lens Academic on for the account. */
  needsAcademic?: boolean;
  /** Only for Lens Academic accounts and people already on a paper (lib/research/studioAccess.ts). */
  needsStudio?: boolean;
  /**
   * A university's students: "only" shows the link just to them, "hide" hides it from them. Students get the student
   * pages, research and reading; publishing, selling and author analytics stay with authors.
   */
  students?: "only" | "hide";
}

const NAV_LINKS: NavLink[] = [
  {
    href: "/student",
    label: "Student Dashboard",
    icon: <GraduationCapIcon className={navIcon} />,
    group: "Dashboard",
    students: "only",
  },
  {
    href: "/reader-dashboard",
    label: "Reader Dashboard",
    icon: <UsersIcon className={navIcon} />,
    group: "Dashboard",
    roles: ["reader"],
    students: "hide",
  },
  {
    href: "/author-dashboard",
    label: "Author Dashboard",
    icon: <UsersIcon className={navIcon} />,
    group: "Dashboard",
    roles: ["author"],
    students: "hide",
  },
  {
    href: "/company",
    label: "Company Dashboard",
    icon: <BriefcaseIcon className={navIcon} />,
    group: "Dashboard",
    roles: ["corporate", "author", "reader"],
    needsCompany: true,
  },
  // Lens Business: the company's own page in the monthly Business magazine (lib/businessMagazine.ts)
  {
    href: "/company/magazine-page",
    label: "Magazine Page Studio",
    icon: <PencilIcon className={navIcon} />,
    group: "Dashboard",
    roles: ["corporate", "author", "reader"],
    needsMagazineStudio: true,
  },
  // Lens Business: the company's own monthly magazine (lib/companyMagazine.ts)
  {
    href: "/company/magazine",
    label: "My Magazine",
    icon: <BookIcon className={navIcon} />,
    group: "Dashboard",
    roles: ["corporate", "author", "reader"],
    needsMagazineStudio: true,
  },
  {
    href: "/explore",
    label: "Search Articles",
    icon: <BookIcon className={navIcon} />,
    group: "Discover",
  },
  {
    href: "/categories",
    label: "Categories",
    icon: <FolderIcon className={navIcon} />,
    group: "Discover",
  },
  // on request: only for accounts whose university MYHitch NexBoard approved
  {
    href: "/lens-academic",
    label: "Lens Academic",
    icon: <GraduationCapIcon className={navIcon} />,
    group: "Discover",
    needsAcademic: true,
  },
  // the designed monthly issues, laid out in NexBoard's Magazine studio
  {
    href: "/issues",
    label: "Magazine",
    icon: <BookIcon className={navIcon} />,
    group: "Discover",
  },
  // Student Research Studio: papers, references, AI research assistant, health report, supervisors
  {
    href: "/research",
    label: "Research Studio",
    icon: <GraduationCapIcon className={navIcon} />,
    group: "Write",
    roles: ["reader", "author"],
    needsStudio: true,
  },
  {
    href: "/submit",
    label: "Write Article",
    icon: <PencilIcon className={navIcon} />,
    group: "Write",
    roles: ["author"],
    students: "hide",
  },
  // Independent Article Exchange: an article on its own page, never placed in the magazine
  {
    href: "/submit/standalone",
    label: "Standalone Article",
    icon: <PencilIcon className={navIcon} />,
    group: "Write",
    roles: ["author"],
    students: "hide",
  },
  // Also where a company's Business magazine pages sent to MYHitch are tracked, so team members who look after the
  // magazine page get it too.
  {
    href: "/submit-article",
    label: "Submit Article",
    icon: <PencilIcon className={navIcon} />,
    group: "Write",
    roles: ["author", "corporate"],
    corporateNeedsMagazineStudio: true,
    students: "hide",
  },
  {
    href: "/advertise",
    label: "Advertise",
    icon: <BriefcaseIcon className={navIcon} />,
    group: "Write",
    roles: ["reader", "author", "corporate"],
    students: "hide",
  },
  {
    href: "/exchange",
    label: "Exchange Hub",
    icon: <BriefcaseIcon className={navIcon} />,
    group: "Write",
    roles: ["author", "admin"],
    needsExchange: true,
    students: "hide",
  },
  {
    href: "/editorial",
    label: "Editorial Queue",
    icon: <ColumnsIcon className={navIcon} />,
    group: "Editorial",
    roles: ["editor", "admin"],
    showQueueCount: true,
  },
  {
    href: "/editorial/ads",
    label: "Ad Bookings",
    icon: <BriefcaseIcon className={navIcon} />,
    group: "Editorial",
    roles: ["editor", "admin"],
  },
  {
    href: "/trust-safety",
    label: "Trust & Safety",
    icon: <ShieldIcon className={navIcon} />,
    group: "Editorial",
    roles: ["editor", "admin"],
  },
  {
    href: "/magazine",
    label: "Magazine Curation",
    icon: <BookIcon className={navIcon} />,
    group: "Editorial",
    roles: ["editor", "admin"],
  },
  {
    href: "/magazine/business",
    label: "Business Magazine",
    icon: <BriefcaseIcon className={navIcon} />,
    group: "Editorial",
    roles: ["editor", "admin"],
  },
  {
    href: "/magazine/business/companies",
    label: "Company Magazines",
    icon: <BookIcon className={navIcon} />,
    group: "Editorial",
    roles: ["editor", "admin"],
  },
  {
    href: "/analytics",
    label: "Analytics Hub",
    icon: <BarChartIcon className={navIcon} />,
    group: "Insights",
    roles: ["author", "editor", "admin", "corporate"],
    corporateNeedsAnalytics: true,
    students: "hide",
  },
  {
    href: "/integrations",
    label: "Integrations API",
    icon: <PowerIcon className={navIcon} />,
    group: "Insights",
    roles: ["editor", "admin"],
  },
  {
    href: "/governance",
    label: "Governance Center",
    icon: <ShieldIcon className={navIcon} />,
    group: "Account",
    roles: ["reader", "author"],
    students: "hide",
  },
  {
    href: "/profile",
    label: "My Profile",
    icon: <SettingsIcon className={navIcon} />,
    group: "Account",
  },
];

/** Icons and sections for the Institution Console's pages in the sidebar's Institution menu. */
const CONSOLE_NAV: Record<string, { icon: ReactNode; group: string }> = {
  "/institution": {
    icon: <ColumnsIcon className={navIcon} />,
    group: "Institution",
  },
  "/institution/review": {
    icon: <CheckSquareIcon className={navIcon} />,
    group: "Institution",
  },
  "/institution/members": {
    icon: <UsersIcon className={navIcon} />,
    group: "Manage",
  },
  "/institution/departments": {
    icon: <FolderIcon className={navIcon} />,
    group: "Manage",
  },
  "/institution/domains": {
    icon: <GlobeIcon className={navIcon} />,
    group: "Manage",
  },
  "/institution/rules": {
    icon: <ShieldIcon className={navIcon} />,
    group: "Manage",
  },
  "/institution/profile": {
    icon: <FileTextIcon className={navIcon} />,
    group: "Manage",
  },
  "/institution/students": {
    icon: <GraduationCapIcon className={navIcon} />,
    group: "Insights",
  },
  "/institution/analytics": {
    icon: <BarChartIcon className={navIcon} />,
    group: "Insights",
  },
  "/institution/plan": {
    icon: <CreditCardIcon className={navIcon} />,
    group: "Insights",
  },
  "/institution/support": {
    icon: <MailIcon className={navIcon} />,
    group: "Help",
  },
};

/** Where each account's own workspace starts, and what the switch calls it. */
const HOME: Record<UserRole, { href: string; label: string }> = {
  reader: { href: "/reader-dashboard", label: "Reader" },
  author: { href: "/author-dashboard", label: "Author" },
  corporate: { href: "/company", label: "Company" },
  editor: { href: "/editorial", label: "Lens" },
  admin: { href: "/editorial", label: "Lens" },
};

const LAST_PAGE_KEY = {
  own: "lens.workspace.own",
  institution: "lens.workspace.institution",
} as const;
const COLLAPSED_KEY = "lens.sidebar.collapsed";

const isInstitutionPath = (p: string) =>
  p === "/institution" || p.startsWith("/institution/");

const ROLE_PRESENTATION: Record<
  UserRole,
  { avatarChar: string; avatarBg: string; badge: string }
> = {
  reader: {
    avatarChar: "M",
    avatarBg: "linear-gradient(135deg, #74b9ff 0%, #0077b6 100%)",
    badge: "Reader Mode",
  },
  author: {
    avatarChar: "S",
    avatarBg: "linear-gradient(135deg, #28abdf 0%, #020c3f 100%)",
    badge: "Author (Vetted)",
  },
  editor: {
    avatarChar: "E",
    avatarBg: "linear-gradient(135deg, #0f2b5c 0%, #0077b6 100%)",
    badge: "Editor Portal",
  },
  admin: {
    avatarChar: "A",
    avatarBg: "linear-gradient(135deg, #1e293b 0%, #0f2b5c 100%)",
    badge: "Admin Console",
  },
  corporate: {
    avatarChar: "C",
    avatarBg: "linear-gradient(135deg, #7c3aed 0%, #4c1d95 100%)",
    badge: "Company Account",
  },
};

/**
 * Everything below this width gets the off-canvas treatment. Phrased the way
 * Tailwind v4 compiles `max-[768px]:` - exclusive of the breakpoint - so the
 * JS and the CSS agree on which side of 768px we are on.
 */
const MOBILE_QUERY = "not all and (min-width: 768px)";

/** The square tinted icon button of the top bar. */
const barButton =
  "size-[38px] shrink-0 cursor-pointer items-center justify-center rounded-lg bg-primary-glow text-primary transition-colors hover:bg-primary hover:text-text-inverse";

function Avatar({
  url,
  name,
  char,
  bg,
  size,
}: {
  url: string | null;
  name: string;
  char: string;
  bg: string;
  size: string;
}) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element -- user-uploaded content, may be an external Supabase Storage URL
    <img
      src={url}
      alt={name}
      className={cn(size, "shrink-0 rounded-full object-cover")}
    />
  ) : (
    <span
      className={cn(
        size,
        "flex shrink-0 items-center justify-center rounded-full text-sm font-bold text-white",
      )}
      style={{ background: bg }}
    >
      {char}
    </span>
  );
}

/**
 * The portal around every signed-in page. Role and name are seeded from the real session and then read from
 * localStorage after mount, so server and client render alike; the pending-review count is always the real,
 * server-fetched value (editor/admin only). On phones and small tablets the sidebar slides in over the page.
 */
export function PortalShell({
  children,
  role: sessionRole,
  showExchange = true,
  showMagazineStudio = false,
  showCompany = false,
  showTeamAnalytics = false,
  showAcademic = false,
  showStudio = false,
  showInstitution = false,
  institution = null,
  name: sessionName,
  avatarUrl = null,
  pendingReviewCount = 0,
  notifications = [],
  unreadCount = 0,
}: {
  children: ReactNode;
  role: UserRole;
  /** False when the user's plan has no Exchange Hub (sponsored articles). */
  showExchange?: boolean;
  /** True for company members and Lens Business subscribers: the Business magazine page studio. */
  showMagazineStudio?: boolean;
  /** True for company members: the Company Dashboard (team, seats and the company's review queue). */
  showCompany?: boolean;
  /** True for a company's owner and the team members the owner gave the team analytics. */
  showTeamAnalytics?: boolean;
  /** True when Lens Academic is on for the account (an approved university request). */
  showAcademic?: boolean;
  /** True when the account gets the Research Studio (lib/research/studioAccess.ts). */
  showStudio?: boolean;
  /** True for an institution's owners, admins and editors, and for anyone with an institution invitation. */
  showInstitution?: boolean;
  /** The institution and the account's role in it, for the Institution side of the workspace switch. */
  institution?: { name: string; role: InstitutionRoleName | null } | null;
  name: string;
  /** Real uploaded profile photo, if the user has set one — see /profile. */
  avatarUrl?: string | null;
  /** Real count of articles awaiting editorial review — editor/admin only. */
  pendingReviewCount?: number;
  notifications?: NotificationView[];
  unreadCount?: number;
}) {
  const pathname = usePathname();

  // Fall back to the real, server-known session values (not a hardcoded
  // role) so a fresh load/hydration never briefly renders the wrong role's
  // nav before the localStorage sync effect catches up.
  const role = useLensValue(getUserRole, sessionRole);
  const name = useLensValue(
    getUserName,
    sessionName || ROLE_NAMES[sessionRole],
  );
  const queueCount = pendingReviewCount;

  /**
   * Navigating dismisses the drawer; so does growing past the breakpoint, where
   * the column is permanently visible anyway. Storing the route the drawer was
   * opened on makes the first of those a derivation rather than a reset.
   */
  const [openedPath, setOpenedPath] = useState<string | null>(null);
  const isDrawerOpen = openedPath === pathname;

  /** Desktop only: the sidebar narrowed to its icons (the top bar's menu button), remembered on this browser. */
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the saved preference once after mount
      setCollapsed(localStorage.getItem(COLLAPSED_KEY) === "1");
    } catch {
      /* storage blocked: start expanded */
    }
  }, []);
  function toggleCollapsed() {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSED_KEY, c ? "0" : "1");
      } catch {
        /* storage blocked: the choice lasts for this page only */
      }
      return !c;
    });
  }

  useEffect(() => {
    const query = window.matchMedia(MOBILE_QUERY);
    const handleChange = () => {
      if (!query.matches) setOpenedPath(null);
    };
    query.addEventListener("change", handleChange);
    return () => query.removeEventListener("change", handleChange);
  }, []);

  useEffect(() => {
    if (!isDrawerOpen) return;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isDrawerOpen]);

  /**
   * Two workspaces for people who run an institution: their own (author, reader...) and the Institution Console.
   * The switch shows one menu at a time; each side reopens on the page last visited there (this tab only).
   */
  const inInstitution = showInstitution && isInstitutionPath(pathname);
  const [lastPage, setLastPage] = useState<{
    own: string | null;
    institution: string | null;
  }>({ own: null, institution: null });
  useEffect(() => {
    if (!showInstitution) return;
    const side = isInstitutionPath(pathname) ? "institution" : "own";
    try {
      sessionStorage.setItem(LAST_PAGE_KEY[side], pathname);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads this tab's storage once per navigation
      setLastPage({
        own: sessionStorage.getItem(LAST_PAGE_KEY.own),
        institution: sessionStorage.getItem(LAST_PAGE_KEY.institution),
      });
    } catch {
      /* storage blocked: the switch opens each side's first page */
    }
  }, [pathname, showInstitution]);

  const presentation = ROLE_PRESENTATION[role];
  // A university's student: the Student Dashboard is their home, and nothing is sold to them here.
  const isStudent = institution?.role === "student";
  const home = isStudent ? { href: "/student", label: "Student" } : HOME[role];
  const visibleLinks: NavLink[] = inInstitution
    ? consoleTabsFor(institution?.role ?? null).map((t) => ({
        href: t.href,
        label: t.label,
        icon: CONSOLE_NAV[t.href]?.icon ?? (
          <GraduationCapIcon className={navIcon} />
        ),
        group: CONSOLE_NAV[t.href]?.group ?? "Institution",
      }))
    : NAV_LINKS.filter(
        (link) =>
          (!link.roles || link.roles.includes(role)) &&
          (!link.needsExchange || showExchange) &&
          (!link.needsMagazineStudio || showMagazineStudio) &&
          (!link.needsCompany || showCompany) &&
          (!link.corporateNeedsAnalytics || role !== "corporate" || showTeamAnalytics) &&
          (!link.corporateNeedsMagazineStudio || role !== "corporate" || showMagazineStudio) &&
          (!link.needsAcademic || showAcademic) &&
          (!link.needsStudio || showStudio) &&
          (link.students === "only" ? isStudent : link.students === "hide" ? !isStudent : true),
      );
  const groups: { title: string; links: NavLink[] }[] = [];
  for (const link of visibleLinks) {
    const last = groups[groups.length - 1];
    if (last && last.title === link.group) last.links.push(link);
    else groups.push({ title: link.group, links: [link] });
  }
  const badge = inInstitution
    ? institution?.role
      ? `${ROLE_LABELS[institution.role]} · ${institution.name}`
      : "Institution invitation"
    : isStudent
      ? `Student · ${institution?.name ?? ""}`
      : presentation.badge;

  // collapsed applies on desktop only; the phone drawer always shows labels
  const narrow = collapsed && !isDrawerOpen;
  const hideWhenNarrow = narrow ? "min-[768px]:hidden" : "";

  return (
    <div className="fixed inset-0 z-1000 flex h-screen overflow-hidden bg-bg-secondary max-[768px]:relative max-[768px]:h-auto max-[768px]:min-h-screen max-[768px]:flex-col max-[768px]:overflow-visible">
      {/* Scrim behind the phone drawer */}
      <div
        onClick={() => setOpenedPath(null)}
        aria-hidden
        className={cn(
          "fixed inset-0 z-40 hidden bg-black/50 transition-opacity duration-300 max-[768px]:block",
          isDrawerOpen ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />

      <aside
        className={cn(
          "flex shrink-0 flex-col overflow-hidden bg-bg-secondary transition-[width] duration-300",
          narrow ? "w-[88px]" : "w-[268px]",
          "max-[768px]:fixed max-[768px]:inset-y-0 max-[768px]:left-0 max-[768px]:z-50 max-[768px]:w-[min(290px,85vw)] max-[768px]:shadow-card max-[768px]:transition-transform max-[768px]:duration-300 max-[768px]:ease-[cubic-bezier(0.4,0,0.2,1)]",
          isDrawerOpen
            ? "max-[768px]:translate-x-0"
            : "max-[768px]:-translate-x-full",
        )}
      >
        {/* The logo stays put; only the menu below it scrolls. */}
        <div className="flex h-[80px] shrink-0 items-center justify-between gap-2 px-5">
          <Link
            href="/explore"
            className="flex min-w-0 items-center"
            title="MYHitch Lens"
          >
            <Image
              src="/images/logo.png"
              alt="MYHitch Lens"
              width={200}
              height={113}
              priority
              className={cn(
                "w-auto object-contain object-left",
                narrow ? "h-8 max-w-[56px] min-[768px]:object-center" : "h-11",
              )}
            />
          </Link>
          <button
            type="button"
            onClick={() => setOpenedPath(null)}
            aria-label="Close workspace menu"
            className={cn(barButton, "hidden max-[768px]:inline-flex")}
          >
            <CloseIcon className="size-5" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-4 pb-5">
          {showInstitution && (
            <div
              role="group"
              aria-label="Workspace"
              className={cn(
                "mb-2 grid gap-1 rounded-xl bg-canvas p-1",
                narrow ? "grid-cols-1" : "grid-cols-2",
              )}
            >
              {[
                {
                  key: "own",
                  label: home.label,
                  href: lastPage.own ?? home.href,
                  active: !inInstitution,
                  icon: <UsersIcon className="size-3.5" />,
                },
                {
                  key: "institution",
                  label: "Institution",
                  href: lastPage.institution ?? "/institution",
                  active: inInstitution,
                  icon: <GraduationCapIcon className="size-3.5" />,
                },
              ].map((s) => (
                <Link
                  key={s.key}
                  href={s.href}
                  title={s.label}
                  aria-current={s.active ? "page" : undefined}
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[12.5px] font-semibold transition-colors",
                    s.active
                      ? "bg-primary text-text-inverse shadow-sm"
                      : "text-text-muted hover:bg-bg-secondary hover:text-primary",
                  )}
                >
                  {s.icon}
                  <span className={hideWhenNarrow}>{s.label}</span>
                </Link>
              ))}
            </div>
          )}

          {/* Grouped menu, as in the Berry sidebar */}
          <nav
            aria-label={inInstitution ? "Institution Console" : "Lens"}
            className="flex flex-1 flex-col"
          >
            {inInstitution && institution && (
              <p
                className={cn(
                  "mt-2 truncate px-3 text-[11px] font-bold tracking-wide text-primary uppercase",
                  hideWhenNarrow,
                )}
                title={institution.name}
              >
                {institution.name}
              </p>
            )}
            {groups.map((g, i) => (
              <div
                key={`${g.title}-${i}`}
                className={cn(
                  "flex flex-col gap-1",
                  i > 0 && "mt-1 border-t border-line/70 pt-1",
                )}
              >
                <p
                  className={cn(
                    "px-3 pt-3 pb-1 font-heading text-[13px] font-semibold text-text-main",
                    hideWhenNarrow,
                  )}
                >
                  {g.title}
                </p>
                {g.links.map((link) => {
                  const isActive = pathname === link.href;
                  return (
                    <Link
                      key={link.href}
                      href={link.href}
                      title={narrow ? link.label : undefined}
                      aria-current={isActive ? "page" : undefined}
                      className={cn(
                        "relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] transition-colors duration-200",
                        narrow && "min-[768px]:justify-center min-[768px]:px-0",
                        isActive
                          ? "bg-primary-glow font-semibold text-primary"
                          : "font-medium text-text-muted hover:bg-primary-glow/50 hover:text-primary",
                      )}
                    >
                      {link.icon}
                      <span
                        className={cn(
                          "truncate",
                          narrow && "min-[768px]:sr-only",
                        )}
                      >
                        {link.label}
                      </span>
                      {link.showQueueCount && queueCount > 0 && (
                        <span
                          className={cn(
                            "ml-auto rounded-full bg-accent px-2 py-0.5 text-[11px] font-bold text-white",
                            narrow &&
                              "min-[768px]:absolute min-[768px]:top-0.5 min-[768px]:right-1 min-[768px]:px-1.5",
                          )}
                        >
                          {queueCount}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>

          {/* Account actions at the bottom */}
          <div className="mt-6 flex flex-col gap-1 border-t border-line/70 pt-4">
            <form action={logoutUser}>
              <button
                type="submit"
                title="Log Out"
                className={cn(
                  "flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] font-medium text-text-muted transition-colors hover:bg-[rgba(220,38,38,0.08)] hover:text-danger",
                  narrow && "min-[768px]:justify-center min-[768px]:px-0",
                )}
              >
                <PowerIcon className={navIcon} />
                <span className={cn(narrow && "min-[768px]:sr-only")}>
                  Log Out
                </span>
              </button>
            </form>
            <Link
              href="/"
              title="Back to Landing"
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium text-text-muted transition-colors hover:bg-primary-glow/50 hover:text-primary",
                narrow && "min-[768px]:justify-center min-[768px]:px-0",
              )}
            >
              <ArrowLeftIcon className="size-4 shrink-0" />
              <span className={cn(narrow && "min-[768px]:sr-only")}>
                Back to Landing
              </span>
            </Link>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col max-[768px]:min-h-screen">
        {/* Top bar */}
        <header className="sticky top-0 z-30 flex h-[80px] shrink-0 items-center gap-3 bg-bg-secondary px-5 max-[768px]:h-[68px] max-[768px]:border-b max-[768px]:border-line max-[768px]:px-4">
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? "Expand the menu" : "Collapse the menu"}
            aria-pressed={collapsed}
            className={cn(barButton, "inline-flex max-[768px]:hidden")}
          >
            <MenuIcon className="size-5" />
          </button>
          <button
            type="button"
            onClick={() =>
              setOpenedPath((open) => (open === pathname ? null : pathname))
            }
            aria-label={
              isDrawerOpen ? "Close workspace menu" : "Open workspace menu"
            }
            aria-expanded={isDrawerOpen}
            className={cn(barButton, "hidden max-[768px]:inline-flex")}
          >
            <MenuIcon className="size-5" />
          </button>
          <Link
            href="/explore"
            className="hidden items-center max-[768px]:inline-flex"
          >
            <Image
              src="/images/logo.png"
              alt="MYHitch Lens"
              width={180}
              height={102}
              className="h-9 w-auto object-contain"
            />
          </Link>
          <Link
            href="/explore"
            className="ml-1 flex h-[42px] w-[300px] items-center gap-2.5 rounded-lg border border-line bg-bg-secondary px-3.5 text-[13.5px] text-text-muted transition-colors hover:border-primary hover:text-primary max-[1024px]:w-[220px] max-[768px]:hidden"
          >
            <SearchCircleIcon className="size-[18px] shrink-0" />
            Search articles
          </Link>

          <div className="ml-auto flex items-center gap-3">
            <NotificationBell
              notifications={notifications}
              unreadCount={unreadCount}
            />
            <Link
              href="/profile"
              title={`${name} · ${badge}`}
              className="flex h-[48px] items-center gap-2.5 rounded-full bg-canvas py-1 pr-3 pl-1.5 transition-colors hover:bg-primary-glow max-[480px]:pr-1.5"
            >
              <Avatar
                url={avatarUrl}
                name={name}
                char={presentation.avatarChar}
                bg={presentation.avatarBg}
                size="size-[36px]"
              />
              <span className="min-w-0 leading-tight max-[640px]:hidden">
                <span className="block max-w-[170px] truncate font-heading text-[13.5px] font-semibold text-text-main">
                  {name}
                </span>
                <span className="block max-w-[170px] truncate text-[10px] font-bold text-primary uppercase">
                  {badge}
                </span>
              </span>
              <SettingsIcon className="size-[18px] shrink-0 text-primary max-[480px]:hidden" />
            </Link>
          </div>
        </header>

        {/* The page, on the rounded canvas */}
        <main className="mr-5 mb-5 min-w-0 flex-1 overflow-y-auto rounded-2xl bg-canvas px-8 py-7 max-[1200px]:px-6 max-[768px]:m-0 max-[768px]:overflow-y-visible max-[768px]:rounded-none max-[768px]:p-4 max-[480px]:px-3">
          {children}
        </main>
      </div>
    </div>
  );
}
