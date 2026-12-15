import Link from "next/link";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { AcademicSampleCard } from "@/components/academic/AcademicSampleCard";
import { buttonClasses } from "@/components/ui/Button";
import { dashCard, dashHeading, EmptyState, StatChip } from "@/components/ui/DashboardKit";
import { BarChartIcon, BookIcon, BriefcaseIcon, GraduationCapIcon, HeartIcon } from "@/components/ui/icons";
import { ViewHeader } from "@/components/ui/ViewHeader";
import { academicAccessFor } from "@/lib/academic";
import { academicFeed, feedInstitutions, myAcademicArticles } from "@/lib/academicFeed";
import { ACADEMIC_SAMPLES } from "@/lib/academicMock";
import { cn } from "@/lib/cn";
import { orcidConfigured } from "@/lib/orcidAuth";
import { prisma } from "@/lib/prisma";
import { contactsForAuthor } from "@/lib/researchContact";
import { purposeLabel } from "@/lib/researchContactPurposes";

import { MarkInterestRead, OrcidForm } from "./AcademicTabClient";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "feed", label: "Feed" },
  { key: "mine", label: "My academic articles" },
  { key: "interest", label: "Industry interest" },
] as const;

type Props = { searchParams: Promise<{ tab?: string; institution?: string }> };

/**
 * Lens Academic in the Lens app: the feed of university research, the author's own academic articles with their
 * impact, and industry's contact requests. Only for accounts it is on for (an institution member, or before the owner
 * has set it up, the requester and accounts on the requested domain); anyone else is shown how to request it.
 */
export default async function LensAcademicPage({ searchParams }: Props) {
  const session = await auth();
  if (!session?.user?.id) redirect("/auth/login");
  const userId = session.user.id;
  const access = await academicAccessFor(userId);
  const { tab: rawTab, institution } = await searchParams;
  const tab = TABS.some((t) => t.key === rawTab) ? (rawTab as (typeof TABS)[number]["key"]) : "feed";

  if (!access.enabled) {
    return (
      <>
        <ViewHeader title="Lens Academic" subtitle="Research publishing for universities, available on request." />
        <div className="mx-auto flex max-w-[560px] flex-col items-center gap-3 rounded-xl border border-dashed border-line bg-bg-secondary p-10 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-primary-glow text-primary">
            <GraduationCapIcon className="size-6" />
          </span>
          <p className="font-heading text-[17px] font-bold text-text-main">Lens Academic isn&apos;t on for your account</p>
          <p className="text-[13.5px] leading-[1.6] text-text-muted">
            It opens once your university requests it and MYHitch approves the request. Then students on your university&apos;s
            student email domain get it by signing in, and staff get it by invitation.
          </p>
          <div className="mt-2 flex flex-wrap justify-center gap-3">
            <Link href="/academic/request" className={buttonClasses("primary", "sm")}>
              Request access
            </Link>
            <Link href="/academic" className={buttonClasses("secondary", "sm")}>
              About Lens Academic
            </Link>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <ViewHeader
        title="Lens Academic"
        subtitle={`Research from universities on Lens. On for you through ${access.institution?.name ?? "your institution"}.`}
        actions={
          access.console ? (
            <Link href="/institution" className={buttonClasses("secondary", "sm")}>
              Institution Console
            </Link>
          ) : undefined
        }
      />
      <nav aria-label="Lens Academic" className="mb-6 flex flex-wrap gap-1.5 border-b border-line pb-3">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.key === "feed" ? "/lens-academic" : `/lens-academic?tab=${t.key}`}
            aria-current={tab === t.key ? "page" : undefined}
            className={cn(
              "rounded-lg px-3 py-1.5 text-[13px] font-medium",
              tab === t.key ? "bg-primary-glow font-semibold text-primary" : "text-text-muted hover:bg-surface-hover hover:text-text-main",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {tab === "feed" && <Feed institution={institution?.slice(0, 80) ?? null} />}
      {tab === "mine" && <Mine userId={userId} member={access.role !== null} />}
      {tab === "interest" && <Interest userId={userId} />}
    </>
  );
}

const DATE = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric" });

async function Feed({ institution }: { institution: string | null }) {
  const [items, institutions] = await Promise.all([academicFeed({ institutionSlug: institution }), feedInstitutions()]);
  if (items.length === 0 && !institution) {
    return (
      <>
        <p className="mb-5 rounded-lg border border-dashed border-line px-4 py-2.5 text-[12.5px] text-text-muted">
          Sample content: these articles show how the feed will look. University articles appear here once they are published.
        </p>
        <div className="grid grid-cols-3 gap-5 max-[1300px]:grid-cols-2 max-[700px]:grid-cols-1">
          {ACADEMIC_SAMPLES.map((item) => (
            <AcademicSampleCard key={item.id} item={item} />
          ))}
        </div>
      </>
    );
  }
  return (
    <>
      {institutions.length > 1 && (
        <div className="mb-5 flex flex-wrap gap-2 text-[12.5px]">
          <Link href="/lens-academic" className={cn("rounded-full border px-3 py-1", !institution ? "border-primary text-primary" : "border-line text-text-muted")}>
            All institutions
          </Link>
          {institutions.map((i) => (
            <Link
              key={i.slug}
              href={`/lens-academic?institution=${encodeURIComponent(i.slug)}`}
              className={cn("rounded-full border px-3 py-1", institution === i.slug ? "border-primary text-primary" : "border-line text-text-muted")}
            >
              {i.name}
            </Link>
          ))}
        </div>
      )}
      {items.length === 0 ? (
        <EmptyState text="No published articles here yet." />
      ) : (
        <div className="grid grid-cols-3 gap-5 max-[1300px]:grid-cols-2 max-[700px]:grid-cols-1">
          {items.map((a) => (
            <article key={a.id} className="flex h-full flex-col gap-3 rounded-xl border border-line bg-bg-secondary p-5 transition-colors hover:border-line-hover">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold tracking-[0.5px] uppercase">
                <span className="rounded-full bg-primary-glow px-2.5 py-1 text-primary">{a.contentType}</span>
                {a.department && <span className="text-text-muted normal-case tracking-normal">{a.department}</span>}
              </div>
              <Link href={`/article?id=${a.id}`} className="font-heading text-[16.5px] leading-[1.35] font-bold text-text-main hover:text-primary">
                {a.title}
              </Link>
              {a.summary && <p className="line-clamp-4 text-[13.5px] leading-[1.6] text-text-muted">{a.summary}</p>}
              <div className="mt-auto flex items-start gap-2.5 border-t border-line pt-3 text-[12.5px] leading-[1.5]">
                <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-glow text-primary">
                  <GraduationCapIcon className="size-3.5" />
                </span>
                <div className="min-w-0">
                  <p className="font-semibold text-text-main">{a.author}</p>
                  <Link href={`/institutions/${a.institutionSlug}`} className="text-text-muted hover:text-primary hover:underline">
                    {a.institutionName}
                  </Link>
                  <p className="text-text-muted">
                    {a.publishedAt ? DATE.format(new Date(a.publishedAt)) : ""} · {a.reads} reads
                  </p>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}

async function Mine({ userId, member }: { userId: string; member: boolean }) {
  const [articles, profile] = await Promise.all([
    myAcademicArticles(userId),
    prisma.profile.findUnique({ where: { userId }, select: { orcidId: true, orcidVerifiedAt: true } }),
  ]);
  const published = articles.filter((a) => a.status === "published");
  const sum = (k: "reads" | "likes" | "contacts") => published.reduce((n, a) => n + a[k], 0);
  return (
    <>
      <div className="mb-6 grid grid-cols-4 gap-4 max-[1100px]:grid-cols-2 max-[520px]:grid-cols-1">
        <StatChip icon={<BookIcon className="size-4" />} value={published.length} label="Published" accent />
        <StatChip icon={<BarChartIcon className="size-4" />} value={sum("reads")} label="Reads" />
        <StatChip icon={<HeartIcon className="size-4" />} value={sum("likes")} label="Likes" />
        <StatChip icon={<BriefcaseIcon className="size-4" />} value={sum("contacts")} label="Industry contacts" />
      </div>
      <section className={cn(dashCard, "mb-6")}>
        <h3 className={dashHeading}>Your articles through your institution</h3>
        {articles.length === 0 ? (
          <EmptyState
            text={member ? "None yet. When you submit, choose to publish through your institution." : "Once you're a member of your institution, articles you publish through it are listed here."}
            cta={
              member ? (
                <Link href="/submit" className={buttonClasses("primary", "sm")}>
                  Write an article
                </Link>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead className="text-[11px] text-text-muted uppercase">
                <tr>
                  <th className="py-2 pr-3">Article</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Reads</th>
                  <th className="py-2 pr-3">Likes</th>
                  <th className="py-2">Contacts</th>
                </tr>
              </thead>
              <tbody>
                {articles.map((a) => (
                  <tr key={a.id} className="border-t border-line align-top">
                    <td className="py-2.5 pr-3">
                      <Link
                        href={a.status === "changes_requested" || a.status === "draft" ? `/submit?draft=${a.id}` : `/article?id=${a.id}`}
                        className="font-semibold text-text-main hover:text-primary"
                      >
                        {a.title}
                      </Link>
                      <span className="block text-[12px] text-text-muted">
                        {a.institutionName}
                        {a.department ? ` · ${a.department}` : ""}
                      </span>
                      {a.reviewNote && <span className="mt-1 block text-[12px] text-warning">Your institution: {a.reviewNote}</span>}
                    </td>
                    <td className="py-2.5 pr-3 text-text-muted">{a.statusText}</td>
                    <td className="py-2.5 pr-3 text-text-muted">{a.reads}</td>
                    <td className="py-2.5 pr-3 text-text-muted">{a.likes}</td>
                    <td className="py-2.5 text-text-muted">{a.contacts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className={dashCard}>
        <h3 className={dashHeading}>Researcher identity</h3>
        <p className="mb-4 text-[13px] text-text-muted">Your ORCID iD shows on your academic articles, linked to your ORCID record.</p>
        <OrcidForm current={profile?.orcidId ?? null} verified={!!profile?.orcidVerifiedAt} orcidSignIn={orcidConfigured()} />
      </section>
    </>
  );
}

async function Interest({ userId }: { userId: string }) {
  const contacts = await contactsForAuthor(userId);
  const unread = contacts.filter((c) => !c.read).length;
  return (
    <section className={dashCard}>
      <MarkInterestRead unread={unread} />
      <h3 className={dashHeading}>Industry interest ({contacts.length})</h3>
      <p className="mb-4 text-[13px] text-text-muted">
        People who read your academic articles and asked to talk: about partnerships, sponsorship, licensing or hiring.
        Your email address isn&apos;t shared with them.
      </p>
      {contacts.length === 0 ? (
        <EmptyState text="No contact requests yet." />
      ) : (
        <ul className="flex flex-col gap-3">
          {contacts.map((c) => (
            <li key={c.id} className="rounded-lg border border-line bg-bg-primary px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-text-main">
                  {c.from}
                  {c.organisation ? <span className="font-normal text-text-muted"> · {c.organisation}</span> : null}
                  {!c.read && <span className="ml-2 rounded-full bg-primary-glow px-2 py-0.5 text-[10.5px] text-primary">New</span>}
                </p>
                <span className="text-[12px] text-text-muted">{DATE.format(new Date(c.createdAt))}</span>
              </div>
              <p className="text-[12px] text-text-muted">
                {purposeLabel(c.purpose)} · about{" "}
                <Link href={`/article?id=${c.articleId}`} className="text-primary hover:underline">
                  {c.articleTitle}
                </Link>
              </p>
              <p className="mt-2 text-[13.5px] whitespace-pre-line text-text-main">{c.message}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
