import { notFound } from "next/navigation";

import { SubmissionPreview } from "./SubmissionPreview";
import { previewAllowed } from "@/lib/nexboardBusiness";
import { submissionPreview } from "@/lib/nexboardPublishing";

export const dynamic = "force-dynamic";
export const metadata = { title: "Submitted article | MYHitch Lens", robots: { index: false, follow: false } };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ exp?: string; sig?: string }> };

/**
 * A read-only view of a submitted article for MYHitch NexBoard's reviewers (NexBoard plan 13zz74). Opened only through a
 * link NexBoard signs with the shared key; anything else is "not found".
 */
export default async function ArticlePreviewPage({ params, searchParams }: Props) {
  const [{ id }, { exp, sig }] = await Promise.all([params, searchParams]);
  if (!previewAllowed(id, exp, sig, undefined, "article")) notFound();
  const a = await submissionPreview(id);
  if (!a) notFound();
  return (
    <main className="mx-auto flex max-w-[860px] flex-col gap-5 px-4 py-8">
      <header>
        <p className="text-[12px] font-semibold tracking-wider text-text-muted uppercase">MYHitch Lens · submitted article, read only</p>
        <h1 className="mt-1 font-heading text-2xl font-bold text-text-main">{a.title}</h1>
        <p className="mt-1 text-[13px] text-text-muted">
          {a.author.displayName}
          {a.category ? ` · ${a.category.name}` : ""} · {a.contentType}
          {a.format === "standalone" ? " · its own page, not in the magazine" : ""}
        </p>
        {a.summary && <p className="mt-3 text-[15px] leading-[1.6] text-text-main">{a.summary}</p>}
      </header>
      <article className="rounded-xl border border-line bg-bg-secondary p-8 text-[15px] leading-[1.75] max-[640px]:p-5">
        <SubmissionPreview content={a.content} />
      </article>
    </main>
  );
}
