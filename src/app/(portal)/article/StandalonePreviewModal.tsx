"use client";

import type { ArticleDetail } from "@/lib/articles";
import { readingMinutes } from "@/lib/articleTemplates";
import type { TemplateView } from "@/lib/templateDocument";
import { StandaloneArticle } from "./StandaloneArticle";

/** Standalone: the article as its published page will show it. */
export function StandalonePreviewModal({
  title,
  content,
  excerpt,
  author,
  authorVerified,
  category,
  templateView,
  language,
  wordCount,
  viewerIsAuthor = true,
  onClose,
}: {
  title: string;
  content: string;
  excerpt: string;
  author: string;
  authorVerified: boolean;
  category: string;
  /** The article's own template version: the preview shows its look. */
  templateView: TemplateView | null;
  language: string;
  wordCount: number;
  /** The author sees the author's commercial box; an editor sees what readers will see. */
  viewerIsAuthor?: boolean;
  onClose: () => void;
}) {
  const preview: ArticleDetail = {
    id: "preview",
    slug: "preview",
    title: title || "Untitled article",
    category,
    content: content || "{}",
    author,
    authorId: "",
    authorRank: "",
    authorVerified,
    license: "",
    followerCount: 0,
    isOwnArticle: viewerIsAuthor,
    followingAuthor: false,
    likes: 0,
    liked: false,
    bookmarked: false,
    shares: 0,
    comments: [],
    commentsTotal: 0,
    seo: null,
    format: "standalone",
    template: templateView?.id ?? null,
    templateVersion: templateView?.version ?? null,
    templateView,
    summary: excerpt,
    contentType: "",
    language,
    publishedAt: null,
    readTimeMin: readingMinutes(wordCount),
    sponsor: null,
    academic: null,
    authorAffiliation: null,
    authorOrcid: null,
  };
  const noop = () => {};
  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/50" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Article preview"
        className="fixed inset-4 z-50 flex flex-col overflow-hidden rounded-2xl border border-line bg-bg-primary shadow-card md:inset-x-[8%] md:inset-y-6 lg:inset-x-[12%]"
      >
        <div className="flex items-center justify-between border-b border-line bg-bg-tertiary px-4 py-2.5">
          <span className="px-3 py-1.5 text-[13px] font-semibold text-text-main">Article Page Preview</span>
          <button
            type="button"
            aria-label="Close preview"
            onClick={onClose}
            className="flex size-8 cursor-pointer items-center justify-center rounded-full text-text-muted hover:bg-surface-hover hover:text-text-main"
          >
            &times;
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-8 max-[640px]:p-3">
          <StandaloneArticle article={preview} pending onLike={noop} onBookmark={noop} onShare={noop} />
        </div>
      </div>
    </>
  );
}
