"use client";

import { useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/Button";
import { formControlSm } from "@/components/ui/Form";
import {
  COLOUR_SCHEMES,
  DEFAULT_STYLE,
  FONT_PAIRS,
  FONTS,
  LIMITS,
  SOCIAL_LABELS,
  TEMPLATES,
  type Align,
  type Block,
  type BlockStyle,
  type FontKey,
  type PageDesign,
  type PageTheme,
  type SocialNetwork,
} from "@/lib/businessPageDesign";
import { cn } from "@/lib/cn";

import { AiImageText, AiRewrite } from "./AiRewrite";

/**
 * The panels of the Magazine Page Studio: one editor per block type, the box (layout) editor every block shares,
 * the page style editor and the template picker. Plain controlled components: each hands its change back up.
 */

// ---------------------------------------------------------------------------
// Small controls
// ---------------------------------------------------------------------------

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] font-semibold text-text-muted uppercase">{label}</span>
      {children}
      {hint && <span className="text-[11px] text-text-muted">{hint}</span>}
    </label>
  );
}

export function TextInput({ value, onChange, placeholder, max }: { value: string; onChange: (v: string) => void; placeholder?: string; max?: number }) {
  return <input className={formControlSm} value={value} placeholder={placeholder} maxLength={max} onChange={(e) => onChange(e.target.value)} />;
}

export function TextArea({
  value,
  onChange,
  rows = 4,
  max,
  placeholder,
  ai = false,
}: {
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  max?: number;
  placeholder?: string;
  /** Offer "✨ AI" rewrites under the box. */
  ai?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const box = <textarea ref={ref} className={cn(formControlSm, "resize-y font-body")} rows={rows} value={value} maxLength={max} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />;
  if (!ai) return box;
  return (
    <div className="flex flex-col gap-1">
      {box}
      <div className="flex justify-end">
        <AiRewrite value={value} onChange={onChange} max={max ?? 2000} textRef={ref} side="right" />
      </div>
    </div>
  );
}

/** A text box with Bold, Italic and Link buttons; the page shows **bold**, *italic* and [text](https://…). */
export function RichTextArea({ value, onChange, rows = 5, max }: { value: string; onChange: (v: string) => void; rows?: number; max: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);

  function insert(before: string, after: string, placeholder: string, selectAfter = false) {
    const el = ref.current;
    if (!el) return;
    const a = el.selectionStart;
    const b = el.selectionEnd;
    const picked = value.slice(a, b) || placeholder;
    const next = value.slice(0, a) + before + picked + after + value.slice(b);
    if (next.length > max) return;
    onChange(next);
    // Select the words (or, for a link, the address) so the next keystroke replaces them.
    const start = selectAfter ? a + before.length + picked.length + 2 : a + before.length;
    const end = selectAfter ? a + before.length + picked.length + after.length - 1 : start + picked.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start, end);
    });
  }

  const btn = "flex h-7 min-w-7 cursor-pointer items-center justify-center rounded border border-line bg-bg-primary px-2 text-[12px] text-text-main hover:border-primary hover:text-primary";
  return (
    <div className="flex flex-col gap-1">
      <div className="relative flex items-center gap-1">
        <button type="button" className={cn(btn, "font-bold")} title="Bold (wraps the selected words in **)" onClick={() => insert("**", "**", "bold words")}>
          B
        </button>
        <button type="button" className={cn(btn, "italic")} title="Italic (wraps the selected words in *)" onClick={() => insert("*", "*", "italic words")}>
          I
        </button>
        <button type="button" className={btn} title="Link: [words](https://…)" onClick={() => insert("[", "](https://)", "link words", true)}>
          Link
        </button>
        <AiRewrite value={value} onChange={onChange} max={max} textRef={ref} side="row" />
        <span className="ml-auto text-[11px] text-text-muted tabular-nums">
          {value.length}/{max}
        </span>
      </div>
      <textarea ref={ref} className={cn(formControlSm, "resize-y font-body")} rows={rows} value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function Choice<T extends string | number>({ value, options, onChange }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map(([v, label]) => (
        <button
          key={String(v)}
          type="button"
          onClick={() => onChange(v)}
          className={cn(
            "cursor-pointer rounded-md border px-2.5 py-1 text-[11.5px] font-semibold",
            value === v ? "border-primary bg-primary text-text-inverse" : "border-line bg-bg-primary text-text-muted hover:text-text-main",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-text-main select-none">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-primary" />
      {label}
    </label>
  );
}

export const ALIGN_OPTIONS = [
  ["left", "Left"],
  ["center", "Centre"],
  ["right", "Right"],
] as const satisfies readonly (readonly [Align, string])[];

export function IconBtn({ label, onClick, disabled, active, children }: { label: string; onClick: () => void; disabled?: boolean; active?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn(
        "flex size-6 shrink-0 cursor-pointer items-center justify-center rounded text-[12px] hover:bg-bg-tertiary hover:text-text-main disabled:cursor-default disabled:opacity-30",
        active ? "text-primary" : "text-text-muted",
      )}
    >
      {children}
    </button>
  );
}

export function ColourInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  // The hex field follows the colour picker; while someone is typing it keeps what they typed.
  const [text, setText] = useState(value);
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setText(value);
  }
  return (
    <div className="flex items-center gap-2">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-8 w-10 shrink-0 cursor-pointer rounded border border-line bg-transparent p-0.5" />
      <input
        className={cn(formControlSm, "font-mono")}
        value={text}
        maxLength={7}
        onChange={(e) => {
          setText(e.target.value);
          if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value.toLowerCase());
        }}
      />
    </div>
  );
}

/** A colour that can be switched off (null), e.g. a block's card colour. */
function OptionalColour({ value, fallback, onChange, offLabel }: { value: string | null; fallback: string; onChange: (v: string | null) => void; offLabel: string }) {
  return value ? (
    <div className="flex items-center gap-2">
      <ColourInput value={value} onChange={onChange} />
      <Button variant="secondary" size="sm" onClick={() => onChange(null)}>
        {offLabel}
      </Button>
    </div>
  ) : (
    <Button variant="secondary" size="sm" className="self-start" onClick={() => onChange(fallback)}>
      Choose a colour
    </Button>
  );
}

/** Uploads an image through /api/upload (the same checks as article images) and hands back its URL. */
export function ImageUpload({ url, onChange, label = "Image" }: { url: string | null; onChange: (url: string | null) => void; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  async function upload(file: File) {
    setError(null);
    if (!file.type.startsWith("image/")) return setError("Choose an image file (JPG, PNG, WebP or GIF).");
    setBusy(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", body });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) setError(data.error ?? "The upload failed. Please try again.");
      else onChange(data.url);
    } catch {
      setError("The upload failed. Please try again.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div
      className={cn("flex flex-col gap-1.5 rounded-md", over && "ring-2 ring-primary ring-offset-2")}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        const f = e.dataTransfer.files?.[0];
        setOver(false);
        if (!f) return;
        e.preventDefault();
        void upload(f);
      }}
    >
      <span className="text-[11px] font-semibold text-text-muted uppercase">{label}</span>
      <div className="flex items-center gap-2">
        {url && (
          // eslint-disable-next-line @next/next/no-img-element -- a small preview of the uploaded image
          <img src={url} alt="" className="size-12 rounded border border-line object-cover" />
        )}
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? "Uploading…" : url ? "Replace" : "Upload"}
        </Button>
        {url && (
          <Button variant="secondary" size="sm" onClick={() => onChange(null)}>
            Remove
          </Button>
        )}
        {!url && !busy && <span className="text-[11px] text-text-muted">or drop a file here</span>}
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
          }}
        />
      </div>
      {error && <span className="text-[11.5px] text-danger">{error}</span>}
    </div>
  );
}

export function ListEditor<T>({
  items,
  max,
  blank,
  onChange,
  render,
  addLabel = "+ Add",
}: {
  items: T[];
  max: number;
  blank: T;
  onChange: (items: T[]) => void;
  render: (item: T, change: (v: T) => void) => ReactNode;
  addLabel?: string;
}) {
  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <div className="flex flex-col gap-2">
      {items.map((item, i) => (
        <div key={i} className="flex items-start gap-1.5">
          <div className="min-w-0 flex-1">{render(item, (v) => onChange(items.map((x, j) => (j === i ? v : x))))}</div>
          <div className="flex flex-col">
            <IconBtn label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
              ↑
            </IconBtn>
            <IconBtn label="Move down" disabled={i === items.length - 1} onClick={() => move(i, 1)}>
              ↓
            </IconBtn>
            <IconBtn label="Remove" onClick={() => onChange(items.filter((_, j) => j !== i))}>
              ✕
            </IconBtn>
          </div>
        </div>
      ))}
      {items.length < max ? (
        <Button variant="secondary" size="sm" className="self-start" onClick={() => onChange([...items, structuredClone(blank)])}>
          {addLabel}
        </Button>
      ) : (
        <span className="text-[11px] text-text-muted">Up to {max}.</span>
      )}
    </div>
  );
}

const card = "flex flex-col gap-2 rounded-md border border-line bg-bg-primary p-2.5";

// ---------------------------------------------------------------------------
// Block content
// ---------------------------------------------------------------------------

export function BlockEditor({ block, onChange }: { block: Block; onChange: (patch: Record<string, unknown>) => void }) {
  const set = onChange;
  switch (block.type) {
    case "heading":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Text" hint="Tip: you can also type straight onto the page.">
            <RichTextArea rows={2} value={block.text} max={LIMITS.heading} onChange={(text) => set({ text })} />
          </Field>
          <Field label="Size">
            <Choice value={block.size} options={[["2xl", "Giant"], ["xl", "Huge"], ["lg", "Large"], ["md", "Medium"]] as const} onChange={(size) => set({ size })} />
          </Field>
          <Field label="Align">
            <Choice value={block.align} options={ALIGN_OPTIONS} onChange={(align) => set({ align })} />
          </Field>
          <div className="flex flex-wrap gap-4">
            <Toggle checked={block.italic} onChange={(italic) => set({ italic })} label="Italic" />
            <Toggle checked={block.uppercase} onChange={(uppercase) => set({ uppercase })} label="CAPITALS" />
          </div>
          <Field label="Colour">
            <OptionalColour value={block.color} fallback="#1fa2d6" offLabel="Use text colour" onChange={(color) => set({ color })} />
          </Field>
        </div>
      );
    case "text":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Text">
            <RichTextArea rows={8} value={block.text} max={LIMITS.text} onChange={(text) => set({ text })} />
          </Field>
          <Field label="Size">
            <Choice value={block.size} options={[["lg", "Large"], ["md", "Normal"], ["sm", "Small"]] as const} onChange={(size) => set({ size })} />
          </Field>
          <Field label="Align">
            <Choice value={block.align} options={[...ALIGN_OPTIONS]} onChange={(align) => set({ align })} />
          </Field>
          <Field label="Columns">
            <Choice value={block.columns} options={[[1, "One"], [2, "Two (magazine style)"]] as const} onChange={(columns) => set({ columns })} />
          </Field>
          <Toggle checked={block.dropCap} onChange={(dropCap) => set({ dropCap })} label="Big first letter (drop cap)" />
        </div>
      );
    case "label":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Text">
            <TextInput value={block.text} max={60} onChange={(text) => set({ text })} />
          </Field>
          <Field label="Look">
            <Choice value={block.look} options={[["pill", "Pill"], ["line", "Underlined"], ["plain", "Plain"]] as const} onChange={(look) => set({ look })} />
          </Field>
          <Field label="Align">
            <Choice value={block.align} options={ALIGN_OPTIONS} onChange={(align) => set({ align })} />
          </Field>
        </div>
      );
    case "hero":
      return (
        <div className="flex flex-col gap-3">
          <ImageUpload label="Cover photo" url={block.url} onChange={(url) => set({ url })} />
          <Field label="Describe the photo (for screen readers)">
            <TextInput value={block.alt} max={120} onChange={(alt) => set({ alt })} />
          </Field>
          <AiImageText url={block.url} onResult={({ alt }) => set({ alt })} />
          <Field label="Headline">
            <TextArea ai rows={2} value={block.heading} max={LIMITS.heading} onChange={(heading) => set({ heading })} />
          </Field>
          <Field label="Line under it">
            <TextArea ai rows={2} value={block.text} max={300} onChange={(text) => set({ text })} />
          </Field>
          <Field label="Height">
            <Choice value={block.height} options={[["md", "Medium"], ["lg", "Large"], ["xl", "Extra large"]] as const} onChange={(height) => set({ height })} />
          </Field>
          <Field label="Words sit at the">
            <Choice value={block.position} options={[["top", "Top"], ["center", "Middle"], ["bottom", "Bottom"]] as const} onChange={(position) => set({ position })} />
          </Field>
          <Field label="Align">
            <Choice value={block.align} options={ALIGN_OPTIONS} onChange={(align) => set({ align })} />
          </Field>
          <Field label="Shade colour">
            <ColourInput value={block.overlayColor} onChange={(overlayColor) => set({ overlayColor })} />
          </Field>
          <Field label={`Shade over the photo: ${block.overlay}%`} hint="More shade makes the words easier to read.">
            <input type="range" min={0} max={90} step={5} value={block.overlay} onChange={(e) => set({ overlay: Number(e.target.value) })} className="accent-primary" />
          </Field>
        </div>
      );
    case "image":
      return (
        <div className="flex flex-col gap-3">
          <ImageUpload url={block.url} onChange={(url) => set({ url })} />
          <Field label="Describe the image (for screen readers)">
            <TextInput value={block.alt} max={120} onChange={(alt) => set({ alt })} />
          </Field>
          <AiImageText url={block.url} onResult={({ alt, caption }) => set(block.caption.trim() ? { alt } : { alt, caption })} />
          <Field label="Caption">
            <TextInput value={block.caption} max={200} onChange={(caption) => set({ caption })} />
          </Field>
          <Field label="Height">
            <Choice value={block.height} options={[["sm", "Small"], ["md", "Medium"], ["lg", "Large"], ["xl", "Extra large"]] as const} onChange={(height) => set({ height })} />
          </Field>
          <Field label="Fit">
            <Choice value={block.fit} options={[["cover", "Fill the space"], ["contain", "Show whole image"]] as const} onChange={(fit) => set({ fit })} />
          </Field>
          <Field label="Filter">
            <Choice value={block.filter} options={[["none", "None"], ["grayscale", "Black and white"], ["sepia", "Warm"]] as const} onChange={(filter) => set({ filter })} />
          </Field>
          <Toggle checked={block.rounded} onChange={(rounded) => set({ rounded })} label="Rounded corners" />
        </div>
      );
    case "logo":
      return (
        <div className="flex flex-col gap-3">
          <ImageUpload label="Logo" url={block.url} onChange={(url) => set({ url })} />
          <Field label="Size">
            <Choice value={block.size} options={[["sm", "Small"], ["md", "Medium"], ["lg", "Large"]] as const} onChange={(size) => set({ size })} />
          </Field>
          <Field label="Align">
            <Choice value={block.align} options={ALIGN_OPTIONS} onChange={(align) => set({ align })} />
          </Field>
        </div>
      );
    case "imageText":
      return (
        <div className="flex flex-col gap-3">
          <ImageUpload url={block.url} onChange={(url) => set({ url })} />
          <Field label="Describe the image">
            <TextInput value={block.alt} max={120} onChange={(alt) => set({ alt })} />
          </Field>
          <AiImageText url={block.url} onResult={({ alt }) => set({ alt })} />
          <Field label="Heading">
            <TextInput value={block.heading} max={LIMITS.heading} onChange={(heading) => set({ heading })} />
          </Field>
          <Field label="Text">
            <RichTextArea rows={5} value={block.text} max={LIMITS.text} onChange={(text) => set({ text })} />
          </Field>
          <Field label="Image side">
            <Choice value={block.side} options={[["left", "Image left"], ["right", "Image right"]] as const} onChange={(side) => set({ side })} />
          </Field>
        </div>
      );
    case "gallery":
      return (
        <div className="flex flex-col gap-3">
          {block.urls.map((u, i) => (
            <ImageUpload
              key={`${u}-${i}`}
              label={`Image ${i + 1}`}
              url={u}
              onChange={(url) => set({ urls: url ? block.urls.map((x, j) => (j === i ? url : x)) : block.urls.filter((_, j) => j !== i) })}
            />
          ))}
          {block.urls.length < LIMITS.gallery && <ImageUpload label={`Add image ${block.urls.length + 1} of ${LIMITS.gallery}`} url={null} onChange={(url) => url && set({ urls: [...block.urls, url] })} />}
        </div>
      );
    case "cards":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Look">
            <Choice value={block.look} options={[["filled", "Filled"], ["outline", "Outlined"], ["plain", "Plain"]] as const} onChange={(look) => set({ look })} />
          </Field>
          <ListEditor
            items={block.items}
            max={LIMITS.cards}
            blank={{ title: "New card", text: "A sentence or two.", url: null }}
            addLabel="+ Add a card"
            onChange={(items) => set({ items })}
            render={(item, change) => (
              <div className={card}>
                <TextInput value={item.title} max={80} placeholder="Title" onChange={(title) => change({ ...item, title })} />
                <TextArea ai rows={2} value={item.text} max={400} placeholder="Text" onChange={(text) => change({ ...item, text })} />
                <ImageUpload label="Picture (optional)" url={item.url} onChange={(url) => change({ ...item, url })} />
              </div>
            )}
          />
        </div>
      );
    case "team":
      return (
        <ListEditor
          items={block.items}
          max={LIMITS.team}
          blank={{ name: "Full name", role: "Role", url: null }}
          addLabel="+ Add a person"
          onChange={(items) => set({ items })}
          render={(item, change) => (
            <div className={card}>
              <div className="grid grid-cols-2 gap-2">
                <TextInput value={item.name} max={60} placeholder="Name" onChange={(name) => change({ ...item, name })} />
                <TextInput value={item.role} max={80} placeholder="Role" onChange={(role) => change({ ...item, role })} />
              </div>
              <ImageUpload label="Photo" url={item.url} onChange={(url) => change({ ...item, url })} />
            </div>
          )}
        />
      );
    case "timeline":
      return (
        <ListEditor
          items={block.items}
          max={LIMITS.timeline}
          blank={{ when: "Year", text: "What happened" }}
          addLabel="+ Add a milestone"
          onChange={(items) => set({ items })}
          render={(item, change) => (
            <div className="grid grid-cols-[80px_1fr] gap-2">
              <TextInput value={item.when} max={24} placeholder="When" onChange={(when) => change({ ...item, when })} />
              <TextInput value={item.text} max={200} placeholder="What happened" onChange={(text) => change({ ...item, text })} />
            </div>
          )}
        />
      );
    case "stats":
      return (
        <ListEditor
          items={block.items}
          max={LIMITS.stats}
          blank={{ value: "0", label: "Label" }}
          addLabel="+ Add a number"
          onChange={(items) => set({ items })}
          render={(item, change) => (
            <div className="grid grid-cols-[90px_1fr] gap-2">
              <TextInput value={item.value} max={24} placeholder="Number" onChange={(value) => change({ ...item, value })} />
              <TextInput value={item.label} max={60} placeholder="What it counts" onChange={(label) => change({ ...item, label })} />
            </div>
          )}
        />
      );
    case "list":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Style">
            <Choice value={block.look} options={[["check", "Ticks"], ["bullet", "Bullets"], ["number", "Numbers"]] as const} onChange={(look) => set({ look })} />
          </Field>
          <ListEditor items={block.items} max={LIMITS.listItems} blank="New point" addLabel="+ Add a point" onChange={(items) => set({ items })} render={(item, change) => <TextInput value={item} max={LIMITS.listItem} onChange={change} />} />
        </div>
      );
    case "quote":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Quote">
            <TextArea ai rows={4} value={block.text} max={LIMITS.quote} onChange={(text) => set({ text })} />
          </Field>
          <Field label="Who said it">
            <TextInput value={block.by} max={LIMITS.short} onChange={(by) => set({ by })} />
          </Field>
          <ImageUpload label="Their photo (optional)" url={block.url} onChange={(url) => set({ url })} />
          <Field label="Look">
            <Choice value={block.size} options={[["md", "With a line"], ["lg", "Big and centred"]] as const} onChange={(size) => set({ size })} />
          </Field>
        </div>
      );
    case "callout":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Heading">
            <TextInput value={block.heading} max={LIMITS.heading} onChange={(heading) => set({ heading })} />
          </Field>
          <Field label="Text">
            <RichTextArea rows={4} value={block.text} max={600} onChange={(text) => set({ text })} />
          </Field>
          <Field label="Button label (optional)">
            <TextInput value={block.buttonLabel} max={60} placeholder="e.g. Claim the offer" onChange={(buttonLabel) => set({ buttonLabel })} />
          </Field>
          {block.buttonLabel.trim() && (
            <Field label="Button link">
              <TextInput value={block.buttonUrl} max={500} placeholder="https://yourcompany.com.au/offer" onChange={(buttonUrl) => set({ buttonUrl })} />
            </Field>
          )}
          <p className="text-[11.5px] text-text-muted">The box uses your accent colour (Page style).</p>
        </div>
      );
    case "logos":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Title">
            <TextInput value={block.title} max={80} placeholder="Trusted by" onChange={(title) => set({ title })} />
          </Field>
          <Toggle checked={block.grayscale} onChange={(grayscale) => set({ grayscale })} label="Show logos in grey (looks tidier)" />
          {block.urls.map((u, i) => (
            <ImageUpload
              key={`${u}-${i}`}
              label={`Logo ${i + 1}`}
              url={u}
              onChange={(url) => set({ urls: url ? block.urls.map((x, j) => (j === i ? url : x)) : block.urls.filter((_, j) => j !== i) })}
            />
          ))}
          {block.urls.length < LIMITS.logos && <ImageUpload label={`Add logo ${block.urls.length + 1} of ${LIMITS.logos}`} url={null} onChange={(url) => url && set({ urls: [...block.urls, url] })} />}
        </div>
      );
    case "button":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Label">
            <TextInput value={block.label} max={60} onChange={(label) => set({ label })} />
          </Field>
          <Field label="Link">
            <TextInput value={block.url} max={500} placeholder="https://yourcompany.com.au" onChange={(url) => set({ url })} />
          </Field>
          <Field label="Style">
            <Choice value={block.look} options={[["solid", "Filled"], ["outline", "Outline"]] as const} onChange={(look) => set({ look })} />
          </Field>
          <Field label="Size">
            <Choice value={block.size} options={[["md", "Normal"], ["lg", "Large"]] as const} onChange={(size) => set({ size })} />
          </Field>
          <Field label="Align">
            <Choice value={block.align} options={ALIGN_OPTIONS} onChange={(align) => set({ align })} />
          </Field>
        </div>
      );
    case "video":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Link to your video" hint="YouTube, Vimeo or your own site. Readers click the picture to watch.">
            <TextInput value={block.url} max={500} placeholder="https://www.youtube.com/watch?v=…" onChange={(url) => set({ url })} />
          </Field>
          <Field label="Title">
            <TextInput value={block.title} max={120} onChange={(title) => set({ title })} />
          </Field>
          <ImageUpload label="Cover picture (a still from the video)" url={block.poster} onChange={(poster) => set({ poster })} />
        </div>
      );
    case "qr":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Link the code opens" hint="Readers of a printed copy scan it with their phone camera.">
            <TextInput value={block.url} max={500} placeholder="https://yourcompany.com.au" onChange={(url) => set({ url })} />
          </Field>
          <Field label="Words under it">
            <TextInput value={block.label} max={80} onChange={(label) => set({ label })} />
          </Field>
          <Field label="Size">
            <Choice value={block.size} options={[["sm", "Small"], ["md", "Medium"], ["lg", "Large"]] as const} onChange={(size) => set({ size })} />
          </Field>
          <Field label="Align">
            <Choice value={block.align} options={ALIGN_OPTIONS} onChange={(align) => set({ align })} />
          </Field>
        </div>
      );
    case "social":
      return (
        <div className="flex flex-col gap-3">
          <ListEditor
            items={block.links}
            max={LIMITS.social}
            blank={{ network: "website" as SocialNetwork, url: "" }}
            addLabel="+ Add a link"
            onChange={(links) => set({ links })}
            render={(item, change) => (
              <div className="grid grid-cols-[110px_1fr] gap-2">
                <select className={formControlSm} value={item.network} onChange={(e) => change({ ...item, network: e.target.value as SocialNetwork })}>
                  {(Object.keys(SOCIAL_LABELS) as SocialNetwork[]).map((k) => (
                    <option key={k} value={k}>
                      {SOCIAL_LABELS[k]}
                    </option>
                  ))}
                </select>
                <TextInput value={item.url} max={500} placeholder="https://…" onChange={(url) => change({ ...item, url })} />
              </div>
            )}
          />
          <Field label="Align">
            <Choice value={block.align} options={ALIGN_OPTIONS} onChange={(align) => set({ align })} />
          </Field>
        </div>
      );
    case "contact":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Website">
            <TextInput value={block.website} max={500} placeholder="https://yourcompany.com.au" onChange={(website) => set({ website })} />
          </Field>
          <Field label="Email">
            <TextInput value={block.email} max={200} placeholder="hello@yourcompany.com.au" onChange={(email) => set({ email })} />
          </Field>
          <Field label="Phone">
            <TextInput value={block.phone} max={40} placeholder="+61 2 9999 0000" onChange={(phone) => set({ phone })} />
          </Field>
          <Field label="Address">
            <TextInput value={block.address} max={200} onChange={(address) => set({ address })} />
          </Field>
        </div>
      );
    case "shape":
      return (
        <div className="flex flex-col gap-3">
          <Field label="Shape">
            <Choice value={block.shape} options={[["rect", "Rectangle"], ["circle", "Circle"], ["line", "Line"]] as const} onChange={(shape) => set({ shape })} />
          </Field>
          <Field label="Colour">
            <ColourInput value={block.color} onChange={(color) => set({ color })} />
          </Field>
          <Field label={`Opacity: ${block.opacity}%`}>
            <input type="range" min={10} max={100} step={5} value={block.opacity} onChange={(e) => set({ opacity: Number(e.target.value) })} className="accent-primary" />
          </Field>
          <p className="text-[11.5px] text-text-muted">Tip: place it freely, then “Send to back” to put a colour panel behind text or pictures.</p>
        </div>
      );
    case "divider":
      return (
        <Field label="Look">
          <Choice value={block.look} options={[["accent", "Accent line"], ["line", "Thin line"], ["dots", "Dots"]] as const} onChange={(look) => set({ look })} />
        </Field>
      );
    case "spacer":
      return (
        <Field label="Space">
          <Choice value={block.size} options={[["sm", "Small"], ["md", "Medium"], ["lg", "Large"]] as const} onChange={(size) => set({ size })} />
        </Field>
      );
  }
}

// ---------------------------------------------------------------------------
// Block box (layout)
// ---------------------------------------------------------------------------

export const WIDTH_OPTIONS = [
  ["full", "Full"],
  ["twoThirds", "⅔"],
  ["half", "½"],
  ["third", "⅓"],
] as const satisfies readonly (readonly [BlockStyle["width"], string])[];

function NumberInput({ value, onChange, min, max }: { value: number; onChange: (v: number) => void; min: number; max: number }) {
  return (
    <input
      type="number"
      className={cn(formControlSm, "tabular-nums")}
      value={value}
      min={min}
      max={max}
      onChange={(e) => {
        const v = Number(e.target.value);
        if (Number.isFinite(v)) onChange(Math.round(Math.min(max, Math.max(min, v))));
      }}
    />
  );
}

export function BoxEditor({
  style,
  theme,
  onChange,
  onPlace,
  onFront,
  onBack,
}: {
  style: BlockStyle;
  theme: PageTheme;
  onChange: (style: BlockStyle) => void;
  onPlace: (free: boolean) => void;
  onFront: () => void;
  onBack: () => void;
}) {
  const set = (patch: Partial<BlockStyle>) => onChange({ ...style, ...patch });
  const free = style.free;
  const setFree = (patch: Partial<NonNullable<BlockStyle["free"]>>) => free && set({ free: { ...free, ...patch } });
  const isDefault = JSON.stringify({ ...style, free: null, width: "full" }) === JSON.stringify(DEFAULT_STYLE);
  return (
    <div className="flex flex-col gap-3">
      <Field label="Placement">
        <Choice
          value={free ? "free" : "flow"}
          options={[
            ["flow", "In the columns"],
            ["free", "✥ Free (drag anywhere)"],
          ]}
          onChange={(v) => onPlace(v === "free")}
        />
      </Field>
      {free ? (
        <>
          <p className="text-[11.5px] text-text-muted">Drag it on the page, pull its corner to resize, or type exact numbers (page is 794 × 1123).</p>
          <div className="grid grid-cols-4 gap-2">
            <Field label="Left">
              <NumberInput value={free.x} min={-400} max={794} onChange={(x) => setFree({ x })} />
            </Field>
            <Field label="Top">
              <NumberInput value={free.y} min={-560} max={1123} onChange={(y) => setFree({ y })} />
            </Field>
            <Field label="Width">
              <NumberInput value={free.w} min={24} max={1191} onChange={(w) => setFree({ w })} />
            </Field>
            <Field label="Height">
              {free.h === null ? (
                <button type="button" className={cn(formControlSm, "cursor-pointer text-left text-text-muted")} onClick={() => setFree({ h: 200 })} title="Give it a set height">
                  Auto
                </button>
              ) : (
                <NumberInput value={free.h} min={4} max={1684} onChange={(h) => setFree({ h })} />
              )}
            </Field>
          </div>
          {free.h !== null && (
            <Button variant="secondary" size="sm" className="self-start" onClick={() => setFree({ h: null })}>
              Height: fit the content
            </Button>
          )}
          <Field label={`Rotate: ${free.rotate}°`}>
            <input type="range" min={-180} max={180} step={1} value={free.rotate} onChange={(e) => setFree({ rotate: Number(e.target.value) })} onDoubleClick={() => setFree({ rotate: 0 })} className="accent-primary" />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={onFront}>
              Bring to front
            </Button>
            <Button variant="secondary" size="sm" onClick={onBack}>
              Send to back
            </Button>
          </div>
        </>
      ) : (
        <Field label="Width" hint="Blocks narrower than full sit side by side: two ½ blocks make two columns.">
          <Choice value={style.width} options={WIDTH_OPTIONS} onChange={(width) => set({ width })} />
        </Field>
      )}
      <Field label="Card colour behind the block">
        <OptionalColour value={style.background} fallback={theme.backgroundStyle === "solid" && theme.background === "#ffffff" ? "#f3f6fb" : "#ffffff"} offLabel="No card" onChange={(background) => set({ background, padding: background && style.padding === "none" ? "md" : style.padding })} />
      </Field>
      <Field label="Text colour">
        <OptionalColour value={style.textColor} fallback={theme.text} offLabel="Use page colour" onChange={(textColor) => set({ textColor })} />
      </Field>
      <Field label="Inner space">
        <Choice value={style.padding} options={[["none", "None"], ["sm", "Small"], ["md", "Medium"], ["lg", "Large"]] as const} onChange={(padding) => set({ padding })} />
      </Field>
      <Field label="Corners">
        <Choice value={style.radius} options={[["none", "Square"], ["sm", "Soft"], ["lg", "Round"]] as const} onChange={(radius) => set({ radius })} />
      </Field>
      <div className="flex flex-wrap gap-4">
        <Toggle checked={style.border} onChange={(border) => set({ border })} label="Border" />
        <Toggle checked={style.shadow} onChange={(shadow) => set({ shadow })} label="Shadow" />
      </div>
      {!isDefault && (
        <Button variant="secondary" size="sm" className="self-start" onClick={() => onChange({ ...DEFAULT_STYLE, width: style.width, free: style.free })}>
          Reset colours and box
        </Button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page style
// ---------------------------------------------------------------------------

const FONT_OPTIONS = Object.entries(FONTS) as [FontKey, { label: string; css: string }][];

function FontSelect({ value, onChange }: { value: FontKey; onChange: (v: FontKey) => void }) {
  return (
    <select className={formControlSm} value={value} onChange={(e) => onChange(e.target.value as FontKey)} style={{ fontFamily: FONTS[value].css }}>
      {FONT_OPTIONS.map(([key, f]) => (
        <option key={key} value={key} style={{ fontFamily: f.css }}>
          {f.label}
        </option>
      ))}
    </select>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3 first:border-t-0 first:pt-0">
      <p className="text-[12px] font-bold text-text-main">{title}</p>
      {children}
    </div>
  );
}

export function StyleEditor({ theme, onChange }: { theme: PageTheme; onChange: (patch: Partial<PageTheme>) => void }) {
  return (
    <div className="flex flex-col gap-4">
      <Section title="Colour schemes">
        <div className="grid grid-cols-4 gap-1.5">
          {COLOUR_SCHEMES.map((s) => {
            const bg = s.theme.backgroundStyle === "gradient" ? `linear-gradient(${s.theme.gradientAngle}deg, ${s.theme.background}, ${s.theme.background2})` : s.theme.background;
            const on = theme.background === s.theme.background && theme.accent === s.theme.accent && theme.text === s.theme.text;
            return (
              <button
                key={s.key}
                type="button"
                title={s.label}
                onClick={() => onChange(s.theme)}
                className={cn("flex cursor-pointer flex-col items-stretch overflow-hidden rounded-md border text-[10.5px] font-semibold", on ? "border-primary ring-2 ring-primary/40" : "border-line hover:border-primary")}
              >
                <span className="flex h-9 items-end gap-1 p-1.5" style={{ background: bg }}>
                  <span className="h-1.5 w-5 rounded-full" style={{ background: s.theme.text }} />
                  <span className="h-1.5 w-3 rounded-full" style={{ background: s.theme.accent }} />
                </span>
                <span className="bg-bg-primary py-0.5 text-text-muted">{s.label}</span>
              </button>
            );
          })}
        </div>
      </Section>

      <Section title="Colours">
        <Field label="Background">
          <Choice value={theme.backgroundStyle} options={[["solid", "One colour"], ["gradient", "Gradient"]] as const} onChange={(backgroundStyle) => onChange({ backgroundStyle })} />
        </Field>
        <Field label={theme.backgroundStyle === "gradient" ? "Gradient from" : "Page colour"}>
          <ColourInput value={theme.background} onChange={(background) => onChange({ background })} />
        </Field>
        {theme.backgroundStyle === "gradient" && (
          <>
            <Field label="Gradient to">
              <ColourInput value={theme.background2} onChange={(background2) => onChange({ background2 })} />
            </Field>
            <Field label={`Gradient direction: ${theme.gradientAngle}°`}>
              <input type="range" min={0} max={360} step={5} value={theme.gradientAngle} onChange={(e) => onChange({ gradientAngle: Number(e.target.value) })} className="accent-primary" />
            </Field>
          </>
        )}
        <Field label="Text colour">
          <ColourInput value={theme.text} onChange={(text) => onChange({ text })} />
        </Field>
        <Field label="Accent colour (buttons, numbers, lines)">
          <ColourInput value={theme.accent} onChange={(accent) => onChange({ accent })} />
        </Field>
      </Section>

      <Section title="Fonts">
        <div className="flex flex-wrap gap-1">
          {FONT_PAIRS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => onChange({ headingFont: p.headingFont, bodyFont: p.bodyFont })}
              className={cn(
                "cursor-pointer rounded-md border px-2 py-1 text-left text-[11.5px]",
                theme.headingFont === p.headingFont && theme.bodyFont === p.bodyFont ? "border-primary text-primary" : "border-line text-text-main hover:border-primary",
              )}
            >
              <span className="block text-[13px] font-bold" style={{ fontFamily: FONTS[p.headingFont].css }}>
                Aa
              </span>
              {p.label}
            </button>
          ))}
        </div>
        <Field label="Heading font">
          <FontSelect value={theme.headingFont} onChange={(headingFont) => onChange({ headingFont })} />
        </Field>
        <Field label="Body font">
          <FontSelect value={theme.bodyFont} onChange={(bodyFont) => onChange({ bodyFont })} />
        </Field>
      </Section>

      <Section title="Layout">
        <Field label="Page margins">
          <Choice value={theme.padding} options={[["compact", "Narrow"], ["normal", "Normal"], ["roomy", "Wide"]] as const} onChange={(padding) => onChange({ padding })} />
        </Field>
        <Field label="Space between blocks">
          <Choice value={theme.gap} options={[["tight", "Tight"], ["normal", "Normal"], ["airy", "Airy"]] as const} onChange={(gap) => onChange({ gap })} />
        </Field>
      </Section>

      <Section title="Background image">
        <ImageUpload label="Image behind the whole page" url={theme.backgroundImage} onChange={(backgroundImage) => onChange({ backgroundImage, overlay: backgroundImage && theme.overlay === 0 ? 60 : theme.overlay })} />
        {theme.backgroundImage && (
          <Field label={`Page colour over the image: ${theme.overlay}%`}>
            <input type="range" min={0} max={90} step={5} value={theme.overlay} onChange={(e) => onChange({ overlay: Number(e.target.value) })} className="accent-primary" />
          </Field>
        )}
      </Section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

export function TemplatePicker({ templates = TEMPLATES, orgName, lastDesign, lastLabel, onPick }: { templates?: typeof TEMPLATES; orgName: string; lastDesign: PageDesign | null; lastLabel: string | null; onPick: (d: PageDesign) => void }) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const choose = (key: string, build: () => PageDesign) => {
    if (confirming !== key) return setConfirming(key);
    setConfirming(null);
    onPick(build());
  };
  const options = [
    ...(lastDesign && lastLabel ? [{ key: "last", label: `Copy my ${lastLabel} page`, description: "Start from the page you made for the last issue.", build: () => structuredClone(lastDesign) }] : []),
    ...templates.map((t) => ({ key: t.key, label: t.label, description: t.description, build: () => t.build(orgName) })),
  ];
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[12.5px] text-text-muted">A template replaces what&apos;s on the page now (Undo brings it back). You can change everything afterwards.</p>
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          onClick={() => choose(o.key, o.build)}
          className={cn("cursor-pointer rounded-lg border p-3 text-left", confirming === o.key ? "border-amber-400 bg-amber-50" : "border-line bg-bg-primary hover:border-primary")}
        >
          <span className="block text-[13px] font-semibold text-text-main">{confirming === o.key ? "Click again to replace your page" : o.label}</span>
          <span className="block text-[12px] text-text-muted">{o.description}</span>
        </button>
      ))}
    </div>
  );
}
