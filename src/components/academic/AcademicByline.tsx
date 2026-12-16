"use client";

import Link from "next/link";
import { useState, useTransition } from "react";

import { contactResearcher } from "@/app/(portal)/article/actions";
import { Button } from "@/components/ui/Button";
import { formControl, formLabel } from "@/components/ui/Form";
import { GraduationCapIcon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/Modal";
import type { ArticleDetail } from "@/lib/articles";
import { orcidUrl } from "@/lib/orcid";
import { CONTACT_PURPOSES } from "@/lib/researchContactPurposes";

/**
 * Lens Academic details under an article's byline: the author's institution (the affiliation badge), the department,
 * the ORCID iD and DOI, and a "contact the researcher" button for readers. Renders nothing for other articles.
 */
export function AcademicByline({ article, published }: { article: ArticleDetail; published: boolean }) {
  const inst = article.academic ?? article.authorAffiliation;
  if (!inst && !article.authorOrcid) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] text-text-muted">
      {inst && (
        <Link
          href={`/institutions/${inst.institutionSlug}`}
          className="inline-flex items-center gap-1 rounded-full bg-primary-glow px-2.5 py-0.5 font-semibold text-primary hover:underline"
          title="Verified affiliation through Lens Academic"
        >
          <GraduationCapIcon className="size-3.5" />
          {inst.institutionName}
        </Link>
      )}
      {article.academic?.departmentName && <span>{article.academic.departmentName}</span>}
      {article.authorOrcid && (
        <a href={orcidUrl(article.authorOrcid.id)} target="_blank" rel="noopener noreferrer" className="hover:text-primary hover:underline">
          ORCID {article.authorOrcid.id}
          {article.authorOrcid.verified ? " ✓" : ""}
        </a>
      )}
      {article.academic?.doi && (
        <a href={`https://doi.org/${article.academic.doi}`} target="_blank" rel="noopener noreferrer" className="hover:text-primary hover:underline">
          DOI {article.academic.doi}
        </a>
      )}
      {inst && published && !article.isOwnArticle && <ContactResearcher articleId={article.id} author={article.author} />}
    </div>
  );
}

function ContactResearcher({ articleId, author }: { articleId: string; author: string }) {
  const [open, setOpen] = useState(false);
  const [purpose, setPurpose] = useState<string>("partnership");
  const [organisation, setOrganisation] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="cursor-pointer font-semibold text-primary hover:underline">
        {sent ? "Request sent" : "Contact the researcher"}
      </button>
      {open && (
        <Modal onClose={() => setOpen(false)} className="max-w-[520px]">
          <h3 className="mb-1 font-heading text-lg font-bold text-text-main">Contact {author}</h3>
          <p className="mb-4 text-[13px] text-text-muted">
            Your message goes to the researcher in Lens with your name. Your email address isn&apos;t shared; they reply if
            they&apos;re interested.
          </p>
          {sent ? (
            <p role="status" className="text-[13.5px] text-success">
              Sent. {author} will see it in Lens Academic.
            </p>
          ) : (
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                setError(null);
                start(async () => {
                  const r = await contactResearcher({ articleId, purpose, organisation, message });
                  if ("error" in r) setError(r.error);
                  else setSent(true);
                });
              }}
            >
              <label>
                <span className={formLabel}>About</span>
                <select className={formControl} value={purpose} onChange={(e) => setPurpose(e.target.value)}>
                  {CONTACT_PURPOSES.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className={formLabel}>Organisation (optional)</span>
                <input className={formControl} value={organisation} maxLength={160} onChange={(e) => setOrganisation(e.target.value)} />
              </label>
              <label>
                <span className={formLabel}>Message</span>
                <textarea className={`${formControl} min-h-[120px]`} required minLength={20} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} />
              </label>
              {error && (
                <p role="alert" className="text-[13px] text-danger">
                  {error}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={pending}>
                  Send
                </Button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
