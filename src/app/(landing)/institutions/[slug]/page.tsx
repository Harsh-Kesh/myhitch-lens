import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";

import { buttonClasses } from "@/components/ui/Button";
import { GraduationCapIcon } from "@/components/ui/icons";
import { Container } from "@/components/ui/Primitives";
import { NOT_REJECTED } from "@/lib/nexboardFilter";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

/** An institution's public profile page (Institution Console → Profile page). Not shown before its owner has set it up. */
const load = cache(async (slug: string) => {
  const inst = await prisma.institution.findUnique({
    where: { slug: slug.slice(0, 80) },
    select: {
      id: true,
      name: true,
      slug: true,
      type: true,
      website: true,
      country: true,
      about: true,
      logoUrl: true,
      status: true,
      showOnPublicLens: true,
      ssoConnection: true,
      consortium: { select: { name: true } },
      _count: { select: { members: { where: { removedAt: null } } } },
    },
  });
  if (!inst || inst.status === "pending_owner") return null;
  const [articles, academicOnly, departments] = await Promise.all([
    prisma.article.findMany({
      where: { institutionId: inst.id, status: "published", academicOnly: false, ...NOT_REJECTED },
      orderBy: { publishedAt: "desc" },
      take: 30,
      select: { id: true, title: true, summary: true, publishedAt: true, author: { select: { displayName: true } }, department: { select: { name: true } } },
    }),
    prisma.article.count({ where: { institutionId: inst.id, status: "published", academicOnly: true, ...NOT_REJECTED } }),
    prisma.department.findMany({ where: { institutionId: inst.id }, orderBy: { name: "asc" }, select: { name: true } }),
  ]);
  return { inst, articles, academicOnly, departments };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await load((await params).slug);
  if (!data) return {};
  return { title: `${data.inst.name} on Lens Academic`, description: data.inst.about?.slice(0, 160) || `Research from ${data.inst.name} on MYHitch Lens.` };
}

export default async function InstitutionPublicPage({ params }: Props) {
  const data = await load((await params).slug);
  if (!data) notFound();
  const { inst, articles, academicOnly, departments } = data;
  const active = inst.status === "active" || inst.status === "suspended";

  return (
    <Container className="py-14">
      <header className="mb-10 flex flex-wrap items-center gap-6 border-b border-line pb-8">
        {inst.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- an institution's own logo address, any host
          <img src={inst.logoUrl} alt="" className="size-20 rounded-xl border border-line bg-white object-contain p-2" />
        ) : (
          <span className="flex size-20 items-center justify-center rounded-xl bg-primary-glow text-primary">
            <GraduationCapIcon className="size-9" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="mb-1 text-[12px] font-semibold tracking-wide text-primary uppercase">Lens Academic</p>
          <h1 className="font-heading text-[30px] leading-tight font-bold text-text-main">{inst.name}</h1>
          <p className="mt-1 text-[13.5px] text-text-muted">
            {inst.country}
            {inst.consortium ? ` · ${inst.consortium.name}` : ""}
            {active ? ` · ${inst._count.members} members on Lens` : " · no longer on Lens Academic"}
            {" · "}
            <a href={inst.website} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
              Website
            </a>
          </p>
        </div>
        {active && inst.ssoConnection && (
          <Link href={`/institutions/${inst.slug}/sign-in`} prefetch={false} className={buttonClasses("primary", "sm")}>
            Sign in with {inst.name}
          </Link>
        )}
      </header>

      <div className="grid grid-cols-[2fr_1fr] gap-10 max-[900px]:grid-cols-1">
        <section>
          <h2 className="mb-4 font-heading text-xl font-bold text-text-main">Published research</h2>
          {articles.length === 0 ? (
            <p className="text-[13.5px] text-text-muted">No public articles yet.</p>
          ) : (
            <ul className="flex flex-col gap-4">
              {articles.map((a) => (
                <li key={a.id} className="rounded-xl border border-line bg-bg-secondary p-5">
                  <Link href={`/article?id=${a.id}`} className="font-heading text-[16px] font-bold text-text-main hover:text-primary">
                    {a.title}
                  </Link>
                  <p className="mt-1 text-[12.5px] text-text-muted">
                    {a.author.displayName}
                    {a.department ? ` · ${a.department.name}` : ""}
                    {a.publishedAt ? ` · ${a.publishedAt.toLocaleDateString("en-AU", { timeZone: "Australia/Sydney" })}` : ""}
                  </p>
                  {a.summary && <p className="mt-2 line-clamp-3 text-[13.5px] text-text-muted">{a.summary}</p>}
                </li>
              ))}
            </ul>
          )}
          {academicOnly > 0 && (
            <p className="mt-5 text-[13px] text-text-muted">
              {academicOnly} more article{academicOnly === 1 ? " is" : "s are"} in the Lens Academic feed for universities on Lens.
            </p>
          )}
        </section>
        <aside className="flex flex-col gap-6">
          {inst.about && (
            <section>
              <h2 className="mb-2 font-heading text-[15px] font-bold text-text-main">About</h2>
              <p className="text-[13.5px] leading-relaxed whitespace-pre-line text-text-muted">{inst.about}</p>
            </section>
          )}
          {departments.length > 0 && (
            <section>
              <h2 className="mb-2 font-heading text-[15px] font-bold text-text-main">Departments</h2>
              <ul className="text-[13.5px] text-text-muted">
                {departments.map((d) => (
                  <li key={d.name}>{d.name}</li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </Container>
  );
}
