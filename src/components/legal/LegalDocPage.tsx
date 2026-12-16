import { Container } from "@/components/ui/Primitives";
import { appliesLater, documentVersion, liveDocument } from "@/lib/legalDocs";
import { renderMarkdown } from "@/lib/legalDocRules";

/**
 * A legal page: the live version MYHitch NexBoard sent for [type] (Lens's own, else the group's), with its version and
 * effective date. Until one is live it links to [fallbackUrl] (MYHitch's main site), or says it is not published yet.
 * `?version=N` shows that version instead, such as one that applies later (the link in the notice users are emailed).
 */
export async function LegalDocPage({ type, title, fallbackUrl, query }: { type: string; title: string; fallbackUrl?: string; query?: Promise<{ version?: string }> }) {
  const asked = Number((await query)?.version);
  const doc = await (Number.isInteger(asked) && asked > 0 ? documentVersion(type, asked).then((d) => d ?? liveDocument(type)) : liveDocument(type)).catch((e) => {
    console.error("[legal] document could not be read", type, e instanceof Error ? e.message : e);
    return null;
  });
  const fallback = fallbackUrl && /^https:\/\//.test(fallbackUrl) ? fallbackUrl : null;
  const day = (d: Date) => d.toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Sydney" });
  return (
    <main className="py-24">
      <Container className="max-w-3xl">
        {doc ? (
          <article>
            <p className="text-[12.5px] text-text-muted">
              Version {doc.version} · {appliesLater(doc) ? "applies from" : "in effect from"} {day(doc.effectiveFrom)}
            </p>
            {/* Rendered from NexBoard's Markdown with raw HTML switched off (legalDocRules.renderMarkdown). */}
            <div className="legal-doc mt-4 space-y-4 text-[15px] leading-relaxed text-text-main" dangerouslySetInnerHTML={{ __html: renderMarkdown(doc.body) }} />
          </article>
        ) : (
          <section>
            <h1 className="font-heading text-3xl font-bold text-text-main">{title}</h1>
            <p className="mt-4 text-[15px] text-text-muted">
              {fallback ? (
                <>
                  The {title} for MYHitch Lens is on MYHitch&apos;s main site: <a href={fallback} className="font-semibold text-primary underline">read the {title}</a>.
                </>
              ) : (
                <>The {title} for MYHitch Lens is not published here yet.</>
              )}
            </p>
          </section>
        )}
      </Container>
    </main>
  );
}
