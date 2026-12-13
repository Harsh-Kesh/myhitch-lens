"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button, buttonClasses } from "@/components/ui/Button";
import { formControl, formLabel } from "@/components/ui/Form";
import { cn } from "@/lib/cn";
import { LICENSE_OPTIONS } from "@/lib/licenses";
import { docOfView, metaOfView, paperDocumentHtml } from "@/lib/research/document";
import type { PaperView } from "@/lib/research/papers";
import { templateById } from "@/lib/research/templates";

import { savePaperSettingsAction, sendToPublishingAction } from "../../actions";
import { Alert, fmtDate, Muted, Panel, Pill, useAction } from "../../ui";
import type { LocalDoc } from "../Workspace";

/** Licence, embargo, and sending the paper to Lens publishing (as an article draft in the normal flow). */
export function PublishTab({ view, isAuthorAccount, flush, doc }: { view: PaperView; isAuthorAccount: boolean; flush: () => Promise<boolean>; doc: LocalDoc }) {
  const router = useRouter();
  const canPublish = view.abilities.includes("publish");
  const [license, setLicense] = useState(view.license);
  const [embargo, setEmbargo] = useState(view.embargoUntil?.slice(0, 10) ?? "");
  const settings = useAction();
  const send = useAction();
  const template = templateById(view.paperType);
  const hasSupervisor = view.members.some((m) => m.role !== "coauthor");
  const [now] = useState(() => Date.now());
  const embargoed = view.embargoUntil ? new Date(view.embargoUntil).getTime() > now : false;
  const published = view.article?.status === "published";

  const checks = [
    { ok: !!doc.title.trim(), text: "The paper has a title" },
    { ok: !!view.aiDeclaredAt, text: "AI use declaration completed" },
    { ok: !hasSupervisor || view.status === "approved" || view.status === "sent", text: hasSupervisor ? "Approved by your supervisor" : "No supervisor on this paper (no approval needed)" },
    { ok: !embargoed, text: embargoed ? `Embargoed until ${fmtDate(view.embargoUntil)}` : "No embargo in force" },
    { ok: isAuthorAccount, text: isAuthorAccount ? "Your account can publish on Lens" : "Publishing needs an author account (Profile → become an author)" },
  ];
  const ready = checks.every((c) => c.ok);

  const sendIt = async () => {
    await flush();
    const { paperHtmlToArticleJson } = await import("@/lib/research/articleJson");
    const html = paperDocumentHtml(docOfView({ ...view, ...doc }), metaOfView(view), { titlePage: false, mathAs: "text", headingLevel: 2 });
    const json = paperHtmlToArticleJson(html);
    const r = await send.run(() => sendToPublishingAction(view.id, json), { refresh: false });
    if (r?.ok) router.push(`/submit?draft=${r.articleId}`);
  };

  return (
    <div className="grid gap-5">
      <Panel title="Licence and embargo">
        <div className="grid grid-cols-2 gap-4 max-[640px]:grid-cols-1">
          <div>
            <label className={formLabel} htmlFor="license">
              Licence
            </label>
            <select id="license" className={formControl} value={license} disabled={!canPublish} onChange={(e) => setLicense(e.target.value)}>
              {LICENSE_OPTIONS.map((o) => (
                <option key={o.code} value={o.code}>
                  {o.label}
                </option>
              ))}
            </select>
            <Muted className="mt-1">CC BY lets anyone share and build on your work with credit, which most open-access journals use.</Muted>
          </div>
          <div>
            <label className={formLabel} htmlFor="embargo">
              Embargo until (optional)
            </label>
            <input id="embargo" type="date" className={formControl} value={embargo} disabled={!canPublish} onChange={(e) => setEmbargo(e.target.value)} />
            <Muted className="mt-1">E.g. while a thesis is examined or a patent is filed. The paper can&apos;t be sent to publishing before this date.</Muted>
          </div>
        </div>
        {canPublish && (
          <Button className="mt-3" size="sm" disabled={settings.pending} onClick={() => void settings.run(() => savePaperSettingsAction(view.id, { license, embargoUntil: embargo || null }), { done: "Saved." })}>
            Save
          </Button>
        )}
        <Alert error={settings.error} notice={settings.notice} />
      </Panel>

      <Panel title="Publish on Lens" actions={<Pill tone="muted">Content type: {template.contentType}</Pill>}>
        {view.article ? (
          <div className="mb-4 rounded-lg border border-line/70 p-3 text-[13px]">
            <p className="text-text-main">
              Sent to publishing as an article. Status: <strong>{view.article.status.replace(/_/g, " ")}</strong>
              {view.article.publishedAt ? `, published ${fmtDate(view.article.publishedAt)}` : ""}.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {canPublish && !published && (
                <Link className={buttonClasses("secondary", "sm")} href={`/submit?draft=${view.article.id}`}>
                  Open the article draft
                </Link>
              )}
              {published && (
                <>
                  <Link className={buttonClasses("secondary", "sm")} href={`/article?id=${view.article.id}`}>
                    View article
                  </Link>
                  <a className={buttonClasses("primary", "sm")} href={`/research-print/certificate/${view.id}`} target="_blank" rel="noopener">
                    Certificate of publication
                  </a>
                </>
              )}
            </div>
          </div>
        ) : null}
        <ul className="mb-4 grid gap-1.5 text-[13px]">
          {checks.map((c) => (
            <li key={c.text} className="flex items-center gap-2">
              <span className={cn("flex size-5 items-center justify-center rounded-full text-[11px] font-bold", c.ok ? "bg-[rgba(5,150,105,0.12)] text-success" : "bg-[rgba(220,38,38,0.1)] text-danger")}>{c.ok ? "✓" : "✗"}</span>
              <span className="text-text-main">{c.text}</span>
            </li>
          ))}
        </ul>
        <Muted className="mb-3">
          The paper becomes a Lens article draft with its references, figures, footnotes and AI declaration. You then choose its category and tags and submit it as usual: your institution&apos;s rules and Lens&apos;s checks apply. Run the health report first: a high readiness score makes editorial review faster.
        </Muted>
        {canPublish && !published && (
          <Button disabled={!ready || send.pending} onClick={() => void sendIt()}>
            {send.pending ? "Preparing…" : view.article ? "Update the article draft" : "Send to publishing"}
          </Button>
        )}
        <Alert error={send.error} />
      </Panel>
    </div>
  );
}
