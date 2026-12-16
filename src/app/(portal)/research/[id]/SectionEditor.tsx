"use client";

import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { useEffect, useRef } from "react";

import { cn } from "@/lib/cn";

/**
 * One section's text. Plain academic formatting only: figures, citations, footnotes and equations are written as
 * tokens ([@key], [^note], $x$, [[fig:label]]) that the preview and exports render, so the text stays portable.
 */
export function SectionEditor({
  html,
  placeholder,
  editable,
  onChange,
  onFocus,
}: {
  html: string;
  placeholder: string;
  editable: boolean;
  onChange: (html: string) => void;
  onFocus: (editor: Editor) => void;
}) {
  const changeRef = useRef(onChange);
  const focusRef = useRef(onFocus);
  useEffect(() => {
    changeRef.current = onChange;
    focusRef.current = onFocus;
  });

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [3, 4] }, codeBlock: false, link: { openOnClick: false, autolink: true } }),
      Placeholder.configure({ placeholder }),
      Subscript,
      Superscript,
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
    ],
    content: html || "",
    editable,
    immediatelyRender: false,
    onUpdate: ({ editor: ed }) => changeRef.current(ed.isEmpty ? "" : ed.getHTML()),
    onFocus: ({ editor: ed }) => focusRef.current(ed),
    editorProps: {
      attributes: {
        class: "research-prose min-h-[140px] px-4 py-3 text-[14.5px] leading-[1.75] text-text-main outline-none",
      },
    },
  });

  useEffect(() => {
    editor?.setEditable(editable);
  }, [editor, editable]);

  return <EditorContent editor={editor} className={cn("rounded-lg border border-line bg-bg-primary focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15")} />;
}

const btn = "inline-flex h-8 min-w-8 items-center justify-center rounded-md px-2 text-[12.5px] font-semibold text-text-main transition-colors hover:bg-bg-tertiary disabled:opacity-40";
const on = "bg-primary-glow text-primary";

/** The formatting bar for whichever section has focus. */
export function FormatBar({ editor, extra }: { editor: Editor | null; extra?: React.ReactNode }) {
  const disabled = !editor || !editor.isEditable;
  const is = (name: string, attrs?: Record<string, unknown>) => !!editor?.isActive(name, attrs);
  const chain = () => editor!.chain().focus();
  const link = () => {
    if (!editor) return;
    const prev = (editor.getAttributes("link").href as string | undefined) ?? "";
    const url = window.prompt("Link address (https://…)", prev);
    if (url === null) return;
    if (!url.trim()) chain().unsetLink().run();
    else if (/^https?:\/\//i.test(url.trim())) chain().extendMarkRange("link").setLink({ href: url.trim() }).run();
  };
  return (
    <div className="flex flex-wrap items-center gap-0.5" role="toolbar" aria-label="Formatting">
      <button type="button" className={cn(btn, is("bold") && on)} disabled={disabled} onClick={() => chain().toggleBold().run()} aria-label="Bold">
        B
      </button>
      <button type="button" className={cn(btn, "italic", is("italic") && on)} disabled={disabled} onClick={() => chain().toggleItalic().run()} aria-label="Italic">
        I
      </button>
      <button type="button" className={cn(btn, "underline", is("underline") && on)} disabled={disabled} onClick={() => chain().toggleUnderline().run()} aria-label="Underline">
        U
      </button>
      <button type="button" className={cn(btn, is("subscript") && on)} disabled={disabled} onClick={() => chain().toggleSubscript().run()} aria-label="Subscript">
        x<sub>2</sub>
      </button>
      <button type="button" className={cn(btn, is("superscript") && on)} disabled={disabled} onClick={() => chain().toggleSuperscript().run()} aria-label="Superscript">
        x<sup>2</sup>
      </button>
      <span className="mx-1 h-5 w-px bg-line" />
      <button type="button" className={cn(btn, is("heading", { level: 3 }) && on)} disabled={disabled} onClick={() => chain().toggleHeading({ level: 3 }).run()} aria-label="Subheading">
        H
      </button>
      <button type="button" className={cn(btn, is("bulletList") && on)} disabled={disabled} onClick={() => chain().toggleBulletList().run()} aria-label="Bulleted list">
        • List
      </button>
      <button type="button" className={cn(btn, is("orderedList") && on)} disabled={disabled} onClick={() => chain().toggleOrderedList().run()} aria-label="Numbered list">
        1. List
      </button>
      <button type="button" className={cn(btn, is("blockquote") && on)} disabled={disabled} onClick={() => chain().toggleBlockquote().run()} aria-label="Quote">
        “ ”
      </button>
      <button type="button" className={cn(btn, is("link") && on)} disabled={disabled} onClick={link} aria-label="Link">
        Link
      </button>
      <button type="button" className={btn} disabled={disabled} onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} aria-label="Insert table">
        Table
      </button>
      {is("table") && (
        <>
          <button type="button" className={btn} onClick={() => chain().addRowAfter().run()}>
            +Row
          </button>
          <button type="button" className={btn} onClick={() => chain().addColumnAfter().run()}>
            +Col
          </button>
          <button type="button" className={btn} onClick={() => chain().deleteTable().run()}>
            Del table
          </button>
        </>
      )}
      {extra}
    </div>
  );
}
