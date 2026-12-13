/**
 * Convert the finished paper's HTML into the article editor's TipTap JSON, so a paper sent to publishing opens in the
 * normal Lens editor. The node names and attributes match src/components/ui/RichEditor.tsx. Browser only
 * (generateJSON needs a DOM).
 */

import { generateJSON, Node } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import TextAlign from "@tiptap/extension-text-align";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";

const MEDIA_ATTRS = {
  src: { default: null as string | null },
  alt: { default: "" },
  caption: { default: "" },
  sourceUrl: { default: "" },
  sourceLabel: { default: "" },
  showSource: { default: false },
  width: { default: 100 },
  align: { default: "center" },
  aspect: { default: null as string | null },
};

/** The article editor's image node; a paper figure becomes one image with its caption. */
const ArticleImage = Node.create({
  name: "image",
  group: "block",
  atom: true,
  addAttributes() {
    return MEDIA_ATTRS;
  },
  parseHTML() {
    return [
      {
        tag: "figure.paper-figure",
        getAttrs: (el) => {
          const img = (el as HTMLElement).querySelector("img");
          if (!img) return false;
          const cap = (el as HTMLElement).querySelector("figcaption");
          return { src: img.getAttribute("src"), alt: img.getAttribute("alt") ?? "", caption: cap?.textContent?.trim() ?? "" };
        },
      },
      { tag: "img[src]", getAttrs: (el) => ({ src: (el as HTMLElement).getAttribute("src"), alt: (el as HTMLElement).getAttribute("alt") ?? "" }) },
    ];
  },
  renderHTML({ HTMLAttributes }) {
    return ["img", HTMLAttributes];
  },
});

export function paperHtmlToArticleJson(html: string): string {
  const json = generateJSON(html, [
    StarterKit.configure({ heading: { levels: [2, 3, 4] }, link: { openOnClick: false } }),
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    Superscript,
    Subscript,
    Table,
    TableRow,
    TableHeader,
    TableCell,
    ArticleImage,
  ]);
  return JSON.stringify(json);
}
