"use client";

import { RichContentRenderer } from "@/components/ui/RichEditor";

/** The article's text and pictures as the editor shows them; older plain-text articles keep their line breaks. */
export function SubmissionPreview({ content }: { content: string }) {
  return content.trimStart().startsWith("{") ? <RichContentRenderer content={content} /> : <div className="whitespace-pre-wrap">{content}</div>;
}
