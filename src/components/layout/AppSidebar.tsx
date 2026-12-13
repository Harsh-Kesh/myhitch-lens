"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { buttonClasses } from "@/components/ui/Button";
import {
  ArrowLeftIcon,
  BarChartIcon,
  BookIcon,
  BriefcaseIcon,
  CloseIcon,
  ColumnsIcon,
  FolderIcon,
  GlobeIcon,
  GraduationCapIcon,
  CreditCardIcon,
  FileTextIcon,
  MenuIcon,
  PencilIcon,
  PowerIcon,
  SettingsIcon,
  ShieldIcon,
  UsersIcon,
  CheckSquareIcon,
  MailIcon,
} from "@/components/ui/icons";
import { useLensValue } from "@/hooks/useLensValue";
import { getUserName, getUserRole, ROLE_NAMES } from "@/lib/lensStore";
import { logoutUser } from "@/app/auth/actions";
import { cn } from "@/lib/cn";
import { consoleTabsFor, ROLE_LABELS, type InstitutionRoleName } from "@/lib/institutionRules";
import type { UserRole } from "@/lib/types";
import type { NotificationView } from "@/lib/notifications";
import { NotificationBell } from "./NotificationBell";

const navIcon = "size-4 shrink-0";

interface NavLink {
  href: string;
  label: string;
  icon: ReactNode;
  /** Roles allowed to see the link; omit for "everyone". */
  roles?: UserRole[];
  /** Renders the editorial queue counter badge. */
  showQueueCount?: boolean;
  /** Only shown when the plan includes the Exchange Hub (sponsored articles). */
  needsExchange?: boolean;
  /** Only shown when MYHitch NexBoard has turned Lens Academic on for the account. */
  needsAcademic?: boolean;
}

const NAV_LINKS: NavLink[] = [
  {
    href: "/reader-dashboard",
    label: "Reader Dashboard",
    icon: <UsersIcon className={navIcon} />,
    roles: ["reader"],
  },
  {
    href: "/author-dashboard",
    label: "Author Dashboard",
    icon: <UsersIcon className={navIcon} />,
    roles: ["author"],
  },
  {
    href: "/company",
    label: "Company Dashboard",
    icon: <BriefcaseIcon className={navIcon} />,
    roles: ["corporate"],
  },
  { href: "/explore", label: "Search Articles", icon: <BookIcon className={navIcon} /> },
  { href: "/categories", label: "Categories", icon: <FolderIcon className={navIcon} /> },
  // on request: only for accounts whose university MYHitch NexBoard approved
  {
    href: "/lens-academic",
    label: "Lens Academic",
    icon: <GraduationCapIcon className={navIcon} />,
    needsAcademic: true,
  },
  // the designed monthly issues, laid out in NexBoard's Magazine studio
  { href: "/issues", label: "Magazine", icon: <BookIcon className={navIcon} /> },
  {
    href: "/submit",
    label: "Write Article",
    icon: <PencilIcon className={navIcon} />,
    roles: ["author"],
  },
  // Independent Article Exchange: an article on its own page, never placed in the magazine
  {
    href: "/submit/standalone",
    label: "Standalone Article",
    icon: <PencilIcon className={navIcon} />,
    roles: ["author"],
  },
  {
    href: "/submit-article",
    label: "Submit Article",
    icon: <PencilIcon className={navIcon} />,
    roles: ["author"],
  },
  {
    href: "/editorial",
    label: "Editorial Queue",
    icon: <ColumnsIcon className={navIcon} />,
    roles: ["editor", "admin"],
    showQueueCount: true,
  },
  {
    href: "/trust-safety",
    label: "Trust & Safety",
    icon: <ShieldIcon className={navIcon} />,
    roles: ["editor", "admin"],
  },
  {
    href: "/magazine",
    label: "Magazine Curation",
    icon: <BookIcon className={navIcon} />,
    roles: ["editor", "admin"],
  },
  {
    href: "/exchange",
    label: "Exchange Hub",
    icon: <BriefcaseIcon className={navIcon} />,
    roles: ["author", "admin"],
    needsExchange: true,
  },
  {
    href: "/analytics",
    label: "Analytics Hub",
    icon: <BarChartIcon className={navIcon} />,
    roles: ["author", "editor", "admin", "corporate"],
  },
  {
    href: "/governance",
    label: "Governance Center",
    icon: <ShieldIcon className={navIcon} />,
    roles: ["reader", "author"],
  },
  {
    href: "/integrations",
    label: "Integrations API",
    icon: <PowerIcon className={navIcon} />,
    roles: ["editor", "admin"],
  },
  { href: "/profile", label: "My Profile", icon: <SettingsIcon className={navIcon} /> },
];

/** Icons for the Institution Console's pages in the sidebar's Institution menu. */
const CONSOLE_ICONS: Record<string, ReactNode> = {
  "/institution": <ColumnsIcon className={navIcon} />,
  "/institution/review": <CheckSquareIcon className={navIcon} />,
  "/institution/members": <UsersIcon className={navIcon} />,
  "/institution/departments": <FolderIcon className={navIcon} />,
  "/institution/domains": <GlobeIcon className={navIcon} />,
  "/institution/rules": <ShieldIcon className={navIcon} />,
  "/institution/profile": <FileTextIcon className={navIcon} />,
  "/institution/analytics": <BarChartIcon className={navIcon} />,
  "/institution/plan": <CreditCardIcon className={navIcon} />,
  "/institution/support": <MailIcon className={navIcon} />,
};

/** Where each account's own workspace starts, and what the switch calls it. */
const HOME: Record<UserRole, { href: string; label: string }> = {
  reader: { href: "/reader-dashboard", label: "Reader" },
  author: { href: "/author-dashboard", label: "Author" },
  corporate: { href: "/company", label: "Company" },
  editor: { href: "/editorial", label: "Lens" },
  admin: { href: "/editorial", label: "Lens" },
};

const LAST_PAGE_KEY = { own: "lens.workspace.own", institution: "lens.workspace.institution" } as const;

const isInstitutionPath = (p: string) => p === "/institution" || p.startsWith("/institution/");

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
    avatarBg: "linear-gradient(135deg, #2da4df 0%, #0056b3 100%)",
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

/**
 * `.app-sidebar` - a direct port of `injectSidebarMenu()`, which used to build
 * this markup as an HTML string on every page load. Role and name are seeded
 * from the real session and then read from localStorage after mount so
 * server and client render alike; the pending-review count is always the
 * real, server-fetched value (editor/admin only).
 *
 * On phones and small tablets the column slides in over the workspace instead
 * of stacking above it - nine nav links, the role simulator and the profile
 * widget would otherwise push every view a full screen down the page.
 */
export function AppSidebar({
  role: sessionRole,
  showExchange = true,
  showAcademic = false,
  showInstitution = false,
  institution = null,
  name: sessionName,
  avatarUrl = null,
  pendingReviewCount = 0,
  notifications = [],
  unreadCount = 0,
}: {
  role: UserRole;
  /** False when the user's plan has no Exchange Hub (sponsored articles). */
  showExchange?: boolean;
  /** True when Lens Academic is on for the account (an approved university request). */
  showAcademic?: boolean;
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
  const name = useLensValue(getUserName, sessionName || ROLE_NAMES[sessionRole]);
  const queueCount = pendingReviewCount;

  /**
   * Navigating dismisses the drawer; so does growing past the breakpoint, where
   * the column is permanently visible anyway. Storing the route the drawer was
   * opened on makes the first of those a derivation rather than a reset.
   */
  const [openedPath, setOpenedPath] = useState<string | null>(null);
  const isDrawerOpen = openedPath === pathname;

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
  const [lastPage, setLastPage] = useState<{ own: string | null; institution: string | null }>({ own: null, institution: null });
  useEffect(() => {
    if (!showInstitution) return;
    const side = isInstitutionPath(pathname) ? "institution" : "own";
    try {
      sessionStorage.setItem(LAST_PAGE_KEY[side], pathname);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads this tab's storage once per navigation
      setLastPage({ own: sessionStorage.getItem(LAST_PAGE_KEY.own), institution: sessionStorage.getItem(LAST_PAGE_KEY.institution) });
    } catch {
      /* storage blocked: the switch opens each side's first page */
    }
  }, [pathname, showInstitution]);

  const presentation = ROLE_PRESENTATION[role];
  const home = HOME[role];
  const visibleLinks: NavLink[] = inInstitution
    ? consoleTabsFor(institution?.role ?? null).map((t) => ({ href: t.href, label: t.label, icon: CONSOLE_ICONS[t.href] ?? <GraduationCapIcon className={navIcon} /> }))
    : NAV_LINKS.filter(
        (link) => (!link.roles || link.roles.includes(role)) && (!link.needsExchange || showExchange) && (!link.needsAcademic || showAcademic),
      );
  const badge = inInstitution
    ? institution?.role
      ? `${ROLE_LABELS[institution.role]} · ${institution.name}`
      : "Institution invitation"
    : presentation.badge;

  return (
    <>
      {/* Mobile-only workspace bar. It owns the drawer toggle and keeps the
          brand reachable while the column is off-canvas. */}
      <div className="sticky top-0 z-40 hidden items-center justify-between gap-3 border-b border-line bg-bg-secondary px-4 py-3 max-[768px]:flex">
        <Link href="/explore" className="inline-flex items-center">
          <Image
            src="/images/logo.png"
            alt="MYHitch Lens"
            width={180}
            height={102}
            priority
            className="h-9 w-auto object-contain align-middle"
          />
        </Link>
        <div className="flex min-w-0 items-center gap-3">
          <span className="truncate text-[13px] font-semibold text-text-muted">
            {name}
          </span>
          <NotificationBell notifications={notifications} unreadCount={unreadCount} />
          <button
            type="button"
            onClick={() => setOpenedPath((open) => (open === pathname ? null : pathname))}
            aria-label={isDrawerOpen ? "Close workspace menu" : "Open workspace menu"}
            aria-expanded={isDrawerOpen}
            className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line bg-bg-tertiary p-2 text-text-main transition-all duration-200 hover:border-line-hover hover:bg-surface-hover"
          >
            {isDrawerOpen ? (
              <CloseIcon className="size-5" />
            ) : (
              <MenuIcon className="size-5" />
            )}
          </button>
        </div>
      </div>

      {/* Scrim */}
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
          "flex w-[280px] shrink-0 flex-col overflow-y-auto border-r border-line bg-bg-secondary px-4 py-6",
          "max-[768px]:fixed max-[768px]:inset-y-0 max-[768px]:left-0 max-[768px]:z-50 max-[768px]:w-[min(300px,85vw)] max-[768px]:shadow-card max-[768px]:transition-transform max-[768px]:duration-300 max-[768px]:ease-[cubic-bezier(0.4,0,0.2,1)]",
          isDrawerOpen
            ? "max-[768px]:translate-x-0"
            : "max-[768px]:-translate-x-full",
        )}
      >
        <Link
          href="/explore"
          className="mb-5 flex cursor-pointer items-center justify-center border-b border-line px-4 pb-4"
        >
          <Image
            src="/images/logo.png"
            alt="MYHitch Lens"
            width={200}
            height={113}
            priority
            className="h-12 w-auto object-contain align-middle"
          />
        </Link>

        {/* `.user-profile-widget` */}
        <div className="mb-5 flex items-center gap-3 rounded-lg border border-line bg-bg-primary p-3">
          {avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- user-uploaded content, may be an external Supabase Storage URL
            <img src={avatarUrl} alt={name} className="size-9 shrink-0 rounded-full object-cover" />
          ) : (
            <div
              className="flex size-9 shrink-0 items-center justify-center rounded-full text-base font-bold text-white"
              style={{ background: presentation.avatarBg }}
            >
              {presentation.avatarChar}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h5 className="truncate font-heading text-[13.5px] font-semibold text-text-main">
              {name}
            </h5>
            <span className="block truncate text-[10px] font-bold text-primary uppercase" title={badge}>
              {badge}
            </span>
          </div>
          <NotificationBell notifications={notifications} unreadCount={unreadCount} />
        </div>

        {showInstitution && (
          <div role="group" aria-label="Workspace" className="mb-4 grid grid-cols-2 gap-1 rounded-lg border border-line bg-bg-primary p-1">
            {[
              { key: "own", label: home.label, href: lastPage.own ?? home.href, active: !inInstitution, icon: <UsersIcon className="size-3.5" /> },
              { key: "institution", label: "Institution", href: lastPage.institution ?? "/institution", active: inInstitution, icon: <GraduationCapIcon className="size-3.5" /> },
            ].map((s) => (
              <Link
                key={s.key}
                href={s.href}
                aria-current={s.active ? "page" : undefined}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[12.5px] font-semibold transition-colors",
                  s.active ? "bg-primary text-text-inverse shadow-sm" : "text-text-muted hover:bg-surface-hover hover:text-text-main",
                )}
              >
                {s.icon}
                {s.label}
              </Link>
            ))}
          </div>
        )}

        {/* `.sidebar-nav` */}
        <nav aria-label={inInstitution ? "Institution Console" : "Lens"} className="flex flex-1 flex-col gap-1">
          {inInstitution && institution && (
            <p className="mb-1 truncate px-3.5 text-[11px] font-bold tracking-wide text-text-muted uppercase">{institution.name}</p>
          )}
          {visibleLinks.map((link) => {
            const isActive = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-all duration-200",
                  isActive
                    ? "border-l-[3px] border-primary bg-primary-glow font-semibold text-text-main"
                    : "text-text-muted hover:bg-surface-hover hover:text-text-main",
                )}
              >
                {link.icon}
                <span>{link.label}</span>
                {link.showQueueCount && queueCount > 0 && (
                  <span className="ml-auto rounded-full bg-accent px-2 py-0.5 text-[11px] font-bold text-white">
                    {queueCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* `.sidebar-footer` — account + navigation actions grouped at the bottom */}
        <div className="mt-auto flex flex-col gap-2 border-t border-line pt-4">
          <form action={logoutUser}>
            <button
              type="submit"
              className={buttonClasses("secondary", "md", "w-full")}
            >
              <PowerIcon className="size-3.5 align-middle" /> Log Out
            </button>
          </form>
          <Link
            href="/"
            className="flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-[13px] font-medium text-text-muted transition-colors hover:text-text-main"
          >
            <ArrowLeftIcon className="size-3.5 align-middle" /> Back to Landing
          </Link>
        </div>
      </aside>
    </>
  );
}
