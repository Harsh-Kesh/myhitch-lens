"use client";

import { create as createQr } from "qrcode";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import {
  FONTS,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  parseInline,
  SOCIAL_LABELS,
  WIDTH_COLUMNS,
  type Block,
  type BlockStyle,
  type FreePos,
  type PageDesign,
  type PageTheme,
} from "@/lib/businessPageDesign";

/**
 * One page of the MYHitch Lens Business magazine, drawn from its design. It is laid out on an A4 sheet
 * (PAGE_WIDTH x PAGE_HEIGHT) on a 12-column grid and scaled to the width it is given, so the studio preview,
 * MYHitch's review and the reader all show exactly the same page.
 *
 * In the studio (`editing`): empty images show a placeholder, blocks can be clicked to select them, the selected
 * block's main text can be typed straight onto the page (`onInlineEdit`), and `onOverflow` says when the content
 * runs past the bottom of the page.
 */

const PADDING = { compact: 40, normal: 56, roomy: 76 } as const;
const GAP = { tight: 12, normal: 22, airy: 34 } as const;
const HEADING = { "2xl": 72, xl: 54, lg: 40, md: 28 } as const;
const TEXT = { sm: 14, md: 16.5, lg: 20 } as const;
const IMAGE_H = { sm: 180, md: 280, lg: 380, xl: 520 } as const;
const HERO_H = { md: 320, lg: 440, xl: 600 } as const;
const LOGO_H = { sm: 40, md: 60, lg: 84 } as const;
const QR_SIZE = { sm: 96, md: 132, lg: 180 } as const;
const SPACER = { sm: 16, md: 40, lg: 80 } as const;
const BOX_PAD = { none: 0, sm: 12, md: 22, lg: 34 } as const;
const BOX_RADIUS = { none: 0, sm: 8, lg: 20 } as const;
const FOOTER_H = 34;

/** Black or white, whichever reads better on [hex]. */
export function onColour(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? "#111111" : "#ffffff";
}

function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

const justify = (a: "left" | "center" | "right") => (a === "center" ? "center" : a === "right" ? "flex-end" : "flex-start");

export function pageBackground(theme: PageTheme): string {
  return theme.backgroundStyle === "gradient" ? `linear-gradient(${theme.gradientAngle}deg, ${theme.background}, ${theme.background2})` : theme.background;
}

/** Fields of the selected block that can be typed straight onto the page. */
export type InlineField = "text" | "heading" | "by" | "label";

interface CanvasProps {
  design: PageDesign;
  /** Shown in the page's footer strip. */
  orgName: string;
  pageNumber?: number;
  /** The strip at the foot of the page: the shared magazine's by default, other words, or none (null). */
  footer?: { left: string; right: string } | null;
  editing?: boolean;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  onInlineEdit?: (id: string, field: InlineField, value: string) => void;
  /** A free block was dragged, resized or rotated on the page. */
  onFreeChange?: (id: string, free: FreePos) => void;
  onOverflow?: (overflowing: boolean) => void;
  className?: string;
}

export function BusinessPageCanvas({ design, orgName, pageNumber, footer, editing, selectedId, onSelect, onInlineEdit, onFreeChange, onOverflow, className }: CanvasProps) {
  const outer = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const reported = useRef<boolean | null>(null);
  const [guides, setGuidesState] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const setGuides = useCallback((g: { x: boolean; y: boolean }) => setGuidesState((p) => (p.x === g.x && p.y === g.y ? p : g)), []);

  useLayoutEffect(() => {
    const el = outer.current;
    if (!el) return;
    const measure = () => setScale(el.clientWidth / PAGE_WIDTH);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Content taller than the page (minus its footer) is cut off in the magazine, so the studio warns about it.
  useEffect(() => {
    if (!onOverflow || !content.current) return;
    const el = content.current;
    // Measured once per frame and reported only when it changes: a drag changes the design many times a second.
    let frame = 0;
    const check = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const over = el.scrollHeight > el.clientHeight + 1;
        if (over !== reported.current) {
          reported.current = over;
          onOverflow(over);
        }
      });
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    // Images load after the first layout.
    const imgs = Array.from(el.querySelectorAll("img"));
    imgs.forEach((img) => img.addEventListener("load", check));
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      imgs.forEach((img) => img.removeEventListener("load", check));
    };
  }, [design, onOverflow]);

  const { theme } = design;
  const pad = PADDING[theme.padding];
  const fonts = { heading: FONTS[theme.headingFont].css, body: FONTS[theme.bodyFont].css };
  const blocks = design.blocks.filter((b) => !b.hidden && !b.style.free);
  const freeBlocks = design.blocks.filter((b) => !b.hidden && b.style.free);
  const view = (block: Block, fill = false) => (
    <BlockView
      block={block}
      theme={theme}
      fonts={fonts}
      editing={!!editing}
      fill={fill}
      inline={editing && selectedId === block.id && onInlineEdit ? (field, value) => onInlineEdit(block.id, field, value) : undefined}
    />
  );

  return (
    <div ref={outer} className={className} style={{ width: "100%", aspectRatio: `${PAGE_WIDTH} / ${PAGE_HEIGHT}`, position: "relative", overflow: "hidden" }}>
      <style>{`.bzp-dropcap::first-letter{float:left;font-size:3.6em;line-height:0.86;padding:6px 10px 0 0;font-weight:700;color:var(--bzp-accent);font-family:var(--bzp-heading)}.bzp-rich a{color:inherit;text-decoration:underline;text-underline-offset:2px}`}</style>
      <div
        data-bzp-page=""
        style={
          {
            width: PAGE_WIDTH,
            height: PAGE_HEIGHT,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
            position: "absolute",
            inset: 0,
            background: pageBackground(theme),
            color: theme.text,
            fontFamily: fonts.body,
            visibility: scale ? "visible" : "hidden",
            "--bzp-accent": theme.accent,
            "--bzp-heading": fonts.heading,
          } as CSSProperties
        }
      >
        {theme.backgroundImage && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- an uploaded image, sized by the page */}
            <img src={theme.backgroundImage} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
            <div style={{ position: "absolute", inset: 0, background: withAlpha(theme.background, theme.overlay / 100) }} />
          </>
        )}

        <div
          ref={content}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: PAGE_HEIGHT - FOOTER_H,
            padding: `${pad}px ${pad}px ${Math.round(pad * 0.6)}px`,
            display: "grid",
            gridTemplateColumns: "repeat(12, minmax(0, 1fr))",
            columnGap: 22,
            rowGap: GAP[theme.gap],
            alignContent: "start",
            overflow: "hidden",
          }}
        >
          {blocks.map((block) => (
            <BlockBox key={block.id} block={block} theme={theme} editing={editing} selected={selectedId === block.id} onSelect={onSelect}>
              {view(block)}
            </BlockBox>
          ))}
          {editing && !blocks.length && !freeBlocks.length && (
            <div
              style={{
                gridColumn: "span 12",
                height: 600,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                border: `2px dashed ${withAlpha(theme.text, 0.25)}`,
                borderRadius: 12,
                fontSize: 18,
                opacity: 0.7,
              }}
            >
              Add blocks from the panel to build your page
            </div>
          )}
        </div>

        {freeBlocks.map((block) => (
          <FreeBox
            key={block.id}
            block={block}
            theme={theme}
            scale={scale}
            editing={!!editing}
            selected={selectedId === block.id}
            onSelect={onSelect}
            onChange={onFreeChange}
            onGuides={setGuides}
          >
            {view(block, block.style.free!.h !== null)}
          </FreeBox>
        ))}
        {editing && guides.x && <div style={{ position: "absolute", top: 0, bottom: 0, left: PAGE_WIDTH / 2, width: 1, background: "#ff3ea5", pointerEvents: "none" }} />}
        {editing && guides.y && <div style={{ position: "absolute", left: 0, right: 0, top: (PAGE_HEIGHT - FOOTER_H) / 2, height: 1, background: "#ff3ea5", pointerEvents: "none" }} />}

        {footer !== null && (
          <div
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: 0,
              height: FOOTER_H,
              padding: `0 ${pad}px`,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              fontSize: 11,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              borderTop: `1px solid ${withAlpha(theme.text, 0.15)}`,
              color: withAlpha(theme.text, 0.7),
              background: theme.backgroundImage ? withAlpha(theme.background, 0.6) : "transparent",
            }}
          >
            <span>{footer ? footer.left : orgName}</span>
            <span>{footer ? footer.right : `MYHitch Lens Business${pageNumber ? ` · ${pageNumber}` : ""}`}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function boxStyle(style: BlockStyle, theme: PageTheme): CSSProperties {
  const ink = style.textColor ?? theme.text;
  return {
    gridColumn: `span ${WIDTH_COLUMNS[style.width]}`,
    minWidth: 0,
    position: "relative",
    color: ink,
    background: style.background ?? undefined,
    padding: BOX_PAD[style.padding],
    borderRadius: BOX_RADIUS[style.radius],
    border: style.border ? `1px solid ${withAlpha(ink, 0.2)}` : undefined,
    boxShadow: style.shadow ? "0 14px 34px -14px rgba(0, 0, 0, 0.4)" : undefined,
    overflow: style.background || style.border || style.shadow ? "hidden" : undefined,
  };
}

function BlockBox({ block, theme, editing, selected, onSelect, children }: { block: Block; theme: PageTheme; editing?: boolean; selected: boolean; onSelect?: (id: string) => void; children: ReactNode }) {
  const style = boxStyle(block.style, theme);
  if (!editing) return <div style={style}>{children}</div>;
  return (
    <div
      role="button"
      tabIndex={-1}
      data-block-id={block.id}
      onClick={() => onSelect?.(block.id)}
      style={{
        ...style,
        overflow: "visible",
        cursor: selected ? "default" : "pointer",
        outline: selected ? "3px solid #1fa2d6" : "1px dashed transparent",
        outlineOffset: 6,
      }}
      onMouseEnter={(e) => {
        if (!selected) e.currentTarget.style.outline = "1px dashed rgba(31,162,214,0.8)";
      }}
      onMouseLeave={(e) => {
        if (!selected) e.currentTarget.style.outline = "1px dashed transparent";
      }}
    >
      {children}
    </div>
  );
}

const SNAP = 6;

/**
 * A block placed freely on the page. In the studio it is dragged by its body (or, while its words are being
 * typed, by the handle above it), resized from its corner and snapped to the middle of the page.
 */
function FreeBox({
  block,
  theme,
  scale,
  editing,
  selected,
  onSelect,
  onChange,
  onGuides,
  children,
}: {
  block: Block;
  theme: PageTheme;
  scale: number;
  editing: boolean;
  selected: boolean;
  onSelect?: (id: string) => void;
  onChange?: (id: string, free: FreePos) => void;
  onGuides: (g: { x: boolean; y: boolean }) => void;
  children: ReactNode;
}) {
  const free = block.style.free!;
  const box = boxStyle(block.style, theme);
  const style: CSSProperties = {
    ...box,
    gridColumn: undefined,
    position: "absolute",
    left: free.x,
    top: free.y,
    width: free.w,
    height: free.h ?? undefined,
    transform: free.rotate ? `rotate(${free.rotate}deg)` : undefined,
    overflow: free.h !== null ? "hidden" : box.overflow,
  };
  if (!editing) return <div style={style}>{children}</div>;

  /** Follows the pointer from [e] until it is let go, handing each new position to onChange. */
  function track(e: React.PointerEvent, mode: "move" | "resize") {
    if (!onChange || !scale) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const start = { ...free };
    const el = e.currentTarget as HTMLElement;
    const startH = free.h ?? Math.round(el.closest("[data-free-id]")!.getBoundingClientRect().height / scale);
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / scale;
      const dy = (ev.clientY - startY) / scale;
      if (mode === "move") {
        let x = Math.round(start.x + dx);
        let y = Math.round(start.y + dy);
        const h = startH;
        const snapX = Math.abs(x + start.w / 2 - PAGE_WIDTH / 2) < SNAP;
        const snapY = Math.abs(y + h / 2 - (PAGE_HEIGHT - FOOTER_H) / 2) < SNAP;
        if (snapX) x = Math.round(PAGE_WIDTH / 2 - start.w / 2);
        if (snapY) y = Math.round((PAGE_HEIGHT - FOOTER_H) / 2 - h / 2);
        onGuides({ x: snapX, y: snapY });
        onChange!(block.id, { ...start, x, y });
      } else {
        const w = Math.max(24, Math.round(start.w + dx));
        onChange!(block.id, { ...start, w, h: start.h === null ? null : Math.max(4, Math.round(start.h + dy)) });
      }
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      onGuides({ x: false, y: false });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  const handle: CSSProperties = { position: "absolute", background: "#1fa2d6", color: "#ffffff", zIndex: 2 };
  return (
    <div
      data-block-id={block.id}
      data-free-id={block.id}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        onSelect?.(block.id);
        // Typing on the page: leave the pointer to the text (the handle moves the block).
        if ((e.target as HTMLElement).isContentEditable) return;
        track(e, "move");
      }}
      style={{
        ...style,
        overflow: selected ? "visible" : style.overflow,
        cursor: "move",
        outline: selected ? "2px solid #1fa2d6" : "1px dashed rgba(31,162,214,0.45)",
        outlineOffset: 2,
        touchAction: "none",
      }}
    >
      {selected && free.h !== null ? <div style={{ width: "100%", height: "100%", overflow: "hidden", borderRadius: "inherit" }}>{children}</div> : children}
      {selected && (
        <>
          <div
            title="Drag to move"
            onPointerDown={(e) => track(e, "move")}
            style={{ ...handle, left: "50%", top: -30, transform: "translateX(-50%)", padding: "3px 12px", borderRadius: 6, fontSize: 13, fontWeight: 700, cursor: "move", whiteSpace: "nowrap", fontFamily: "sans-serif" }}
          >
            ✥ Move
          </div>
          <div
            title={free.h === null ? "Drag to change the width" : "Drag to resize"}
            onPointerDown={(e) => track(e, "resize")}
            style={{ ...handle, right: -9, bottom: -9, width: 16, height: 16, borderRadius: 4, border: "2px solid #ffffff", cursor: free.h === null ? "ew-resize" : "nwse-resize" }}
          />
        </>
      )}
    </div>
  );
}

/** Text with **bold**, *italic* and [links](https://…) drawn as such. */
function Rich({ text, editing }: { text: string; editing: boolean }) {
  return (
    <>
      {parseInline(text).map((r, i) =>
        r.kind === "bold" ? (
          <strong key={i}>{r.text}</strong>
        ) : r.kind === "italic" ? (
          <em key={i}>{r.text}</em>
        ) : r.kind === "link" ? (
          editing ? (
            <span key={i} style={{ textDecoration: "underline", textUnderlineOffset: 2 }}>
              {r.text}
            </span>
          ) : (
            <a key={i} href={r.href} target="_blank" rel="noopener noreferrer nofollow">
              {r.text}
            </a>
          )
        ) : (
          <span key={i}>{r.text}</span>
        ),
      )}
    </>
  );
}

/**
 * Text typed straight onto the page. The element is left to the browser while it has focus (React never rewrites
 * it, so the caret stays put); it takes the outside value again whenever it isn't being typed in, e.g. after undo.
 */
function InlineEdit({ value, onChange, style, className, multiline = true, max }: { value: string; onChange: (v: string) => void; style: CSSProperties; className?: string; multiline?: boolean; max: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && document.activeElement !== el && el.innerText !== value) el.innerText = value;
  }, [value]);
  return (
    <div
      ref={ref}
      className={className}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck
      title="Type here to change the text"
      onInput={(e) => onChange(e.currentTarget.innerText.replace(/\n$/, "").slice(0, max))}
      onBlur={(e) => {
        if (e.currentTarget.innerText !== value) e.currentTarget.innerText = value;
      }}
      onKeyDown={(e) => {
        if (!multiline && e.key === "Enter") e.preventDefault();
        if (e.key === "Escape") e.currentTarget.blur();
      }}
      style={{ ...style, outline: "none", cursor: "text", whiteSpace: "pre-wrap", minHeight: "1em", caretColor: "currentColor" }}
    />
  );
}

function Placeholder({ height, label, colour, round }: { height: number | string; label: string; colour: string; round?: boolean }) {
  return (
    <div
      style={{
        height,
        border: `2px dashed ${withAlpha(colour, 0.3)}`,
        borderRadius: round ? 999 : 10,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center",
        fontSize: 14,
        padding: 6,
        opacity: 0.75,
      }}
    >
      {label}
    </div>
  );
}

function Img({ src, alt, style }: { src: string; alt: string; style: CSSProperties }) {
  // eslint-disable-next-line @next/next/no-img-element -- an uploaded image, sized by the page
  return <img src={src} alt={alt} style={{ display: "block", width: "100%", ...style }} />;
}

/** A QR code for [text], drawn as one SVG path (black on white, with the quiet zone scanners need). */
function QrCode({ text, size }: { text: string; size: number }) {
  const qr = useMemo(() => {
    try {
      const { modules } = createQr(text, { errorCorrectionLevel: "M" });
      let d = "";
      for (let r = 0; r < modules.size; r++) for (let c = 0; c < modules.size; c++) if (modules.get(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
      return { d, n: modules.size + 8 };
    } catch {
      return null;
    }
  }, [text]);
  if (!qr) return null;
  return (
    <svg viewBox={`0 0 ${qr.n} ${qr.n}`} width={size} height={size} shapeRendering="crispEdges" role="img" aria-label={`QR code for ${text}`} style={{ display: "block", borderRadius: 6 }}>
      <rect width={qr.n} height={qr.n} fill="#ffffff" />
      <path d={qr.d} fill="#000000" />
    </svg>
  );
}

function ButtonLook({ label, href, editing, background, color, border, large }: { label: string; href: string; editing: boolean; background: string; color: string; border: string; large?: boolean }) {
  const style: CSSProperties = {
    display: "inline-block",
    padding: large ? "17px 36px" : "13px 28px",
    borderRadius: 999,
    fontWeight: 700,
    fontSize: large ? 18 : 15,
    textDecoration: "none",
    background,
    color,
    border: `2px solid ${border}`,
  };
  return href && !editing ? (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" style={style}>
      {label}
    </a>
  ) : (
    <span style={style}>{label || "Button"}</span>
  );
}

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "?"
  );
}

interface ViewProps {
  block: Block;
  theme: PageTheme;
  fonts: { heading: string; body: string };
  editing: boolean;
  /** Set when the block is selected in the studio: its main text is typed on the page. */
  inline?: (field: InlineField, value: string) => void;
  /** The block is a free block with a set height: pictures fill it. */
  fill?: boolean;
}

function BlockView({ block, theme, fonts, editing, inline, fill }: ViewProps) {
  const ink = block.style.textColor ?? theme.text;
  const muted = withAlpha(ink, 0.72);
  const accent = theme.accent;

  switch (block.type) {
    case "heading": {
      const style: CSSProperties = {
        margin: 0,
        fontFamily: fonts.heading,
        fontSize: HEADING[block.size],
        lineHeight: 1.1,
        fontWeight: 700,
        letterSpacing: block.uppercase ? "0.02em" : "-0.01em",
        textTransform: block.uppercase ? "uppercase" : undefined,
        fontStyle: block.italic ? "italic" : undefined,
        textAlign: block.align,
        color: block.color ?? ink,
        whiteSpace: "pre-line",
      };
      if (inline) return <InlineEdit value={block.text} max={160} style={style} onChange={(v) => inline("text", v)} />;
      return (
        <h2 className="bzp-rich" style={style}>
          {block.text ? <Rich text={block.text} editing={editing} /> : editing ? "Heading" : ""}
        </h2>
      );
    }
    case "text": {
      const style: CSSProperties = {
        margin: 0,
        fontSize: TEXT[block.size],
        lineHeight: 1.65,
        textAlign: block.align,
        whiteSpace: "pre-line",
        columnCount: block.columns,
        columnGap: 30,
      };
      const cls = block.dropCap ? "bzp-rich bzp-dropcap" : "bzp-rich";
      if (inline) return <InlineEdit className={cls} value={block.text} max={2000} style={style} onChange={(v) => inline("text", v)} />;
      return (
        <p className={cls} style={style}>
          <Rich text={block.text} editing={editing} />
        </p>
      );
    }
    case "label": {
      const style: CSSProperties =
        block.look === "pill"
          ? { display: "inline-block", padding: "6px 14px", borderRadius: 999, background: accent, color: onColour(accent) }
          : block.look === "line"
            ? { display: "inline-block", paddingBottom: 4, borderBottom: `3px solid ${accent}`, color: accent }
            : { display: "inline-block", color: accent };
      const all: CSSProperties = { ...style, fontSize: 12, fontWeight: 800, letterSpacing: "0.14em", textTransform: "uppercase" };
      return (
        <div style={{ display: "flex", justifyContent: justify(block.align) }}>
          {inline ? <InlineEdit value={block.text} max={60} multiline={false} style={all} onChange={(v) => inline("text", v)} /> : <span style={all}>{block.text || (editing ? "Label" : "")}</span>}
        </div>
      );
    }
    case "hero": {
      const h: number | string = fill ? "100%" : HERO_H[block.height];
      const fg = onColour(block.overlayColor);
      const words: CSSProperties = { margin: 0, textAlign: block.align };
      return (
        <div style={{ position: "relative", height: h, borderRadius: BOX_RADIUS[block.style.radius], overflow: "hidden", background: withAlpha(ink, 0.08) }}>
          {block.url ? (
            <Img src={block.url} alt={block.alt} style={{ position: "absolute", inset: 0, height: "100%", objectFit: "cover" }} />
          ) : editing ? (
            <div style={{ position: "absolute", inset: 12 }}>
              <Placeholder height={typeof h === "number" ? h - 24 : "100%"} label="Upload a photo" colour={ink} />
            </div>
          ) : null}
          <div
            style={{
              position: "absolute",
              inset: 0,
              background:
                block.position === "bottom"
                  ? `linear-gradient(180deg, ${withAlpha(block.overlayColor, 0)} 25%, ${withAlpha(block.overlayColor, Math.min(1, block.overlay / 100 + 0.25))})`
                  : block.position === "top"
                    ? `linear-gradient(0deg, ${withAlpha(block.overlayColor, 0)} 25%, ${withAlpha(block.overlayColor, Math.min(1, block.overlay / 100 + 0.25))})`
                    : withAlpha(block.overlayColor, block.overlay / 100),
            }}
          />
          <div
            style={{
              position: "absolute",
              inset: 0,
              padding: 36,
              display: "flex",
              flexDirection: "column",
              justifyContent: block.position === "top" ? "flex-start" : block.position === "center" ? "center" : "flex-end",
              gap: 10,
              color: fg,
            }}
          >
            {inline ? (
              <InlineEdit value={block.heading} max={160} style={{ ...words, fontFamily: fonts.heading, fontSize: 46, lineHeight: 1.08, fontWeight: 700 }} onChange={(v) => inline("heading", v)} />
            ) : (
              block.heading && <h2 style={{ ...words, fontFamily: fonts.heading, fontSize: 46, lineHeight: 1.08, fontWeight: 700 }}>{block.heading}</h2>
            )}
            {block.text && <p style={{ ...words, fontSize: 17, lineHeight: 1.5, opacity: 0.92 }}>{block.text}</p>}
          </div>
        </div>
      );
    }
    case "image":
      return (
        <figure style={{ margin: 0, height: fill ? "100%" : undefined, display: fill ? "flex" : undefined, flexDirection: "column" }}>
          {block.url ? (
            <Img
              src={block.url}
              alt={block.alt}
              style={{
                height: fill ? undefined : IMAGE_H[block.height],
                flex: fill ? "1 1 0" : undefined,
                minHeight: 0,
                objectFit: block.fit,
                borderRadius: block.rounded ? 12 : 0,
                background: withAlpha(ink, 0.05),
                filter: block.filter === "grayscale" ? "grayscale(1)" : block.filter === "sepia" ? "sepia(0.8)" : undefined,
              }}
            />
          ) : editing ? (
            <div style={{ flex: fill ? "1 1 0" : undefined, height: fill ? "100%" : undefined }}>
              <Placeholder height={fill ? "100%" : IMAGE_H[block.height]} label="Upload an image" colour={ink} />
            </div>
          ) : null}
          {block.caption && <figcaption style={{ marginTop: 8, fontSize: 12.5, color: muted }}>{block.caption}</figcaption>}
        </figure>
      );
    case "logo":
      return (
        <div style={{ display: "flex", justifyContent: justify(block.align), height: fill ? "100%" : undefined }}>
          {block.url ? (
            <Img src={block.url} alt={block.alt} style={fill ? { height: "100%", objectFit: "contain" } : { height: LOGO_H[block.size], width: "auto", maxWidth: "60%", objectFit: "contain" }} />
          ) : editing ? (
            <div style={{ width: fill ? "100%" : LOGO_H[block.size] * 2.6 }}>
              <Placeholder height={fill ? "100%" : LOGO_H[block.size]} label="Logo" colour={ink} />
            </div>
          ) : null}
        </div>
      );
    case "imageText": {
      const img = block.url ? (
        <Img src={block.url} alt={block.alt} style={{ height: 260, objectFit: "cover", borderRadius: 12 }} />
      ) : editing ? (
        <Placeholder height={260} label="Upload an image" colour={ink} />
      ) : (
        <div />
      );
      const words = (
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", gap: 10 }}>
          {inline ? (
            <InlineEdit value={block.heading} max={160} style={{ margin: 0, fontFamily: fonts.heading, fontSize: 26, lineHeight: 1.2, fontWeight: 700 }} onChange={(v) => inline("heading", v)} />
          ) : (
            block.heading && <h3 style={{ margin: 0, fontFamily: fonts.heading, fontSize: 26, lineHeight: 1.2, fontWeight: 700 }}>{block.heading}</h3>
          )}
          {block.text && (
            <p className="bzp-rich" style={{ margin: 0, fontSize: 15.5, lineHeight: 1.6, whiteSpace: "pre-line" }}>
              <Rich text={block.text} editing={editing} />
            </p>
          )}
        </div>
      );
      return (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 28, alignItems: "center" }}>
          {block.side === "left" ? (
            <>
              {img}
              {words}
            </>
          ) : (
            <>
              {words}
              {img}
            </>
          )}
        </div>
      );
    }
    case "gallery": {
      if (!block.urls.length) return editing ? <Placeholder height={200} label="Upload 2–4 images" colour={ink} /> : null;
      const cols = block.urls.length === 4 ? 2 : block.urls.length;
      const h = block.urls.length === 4 ? 150 : block.urls.length === 3 ? 190 : block.urls.length === 2 ? 230 : 300;
      return (
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: 12 }}>
          {block.urls.map((u, i) => (
            <Img key={`${u}-${i}`} src={u} alt="" style={{ height: h, objectFit: "cover", borderRadius: 10 }} />
          ))}
        </div>
      );
    }
    case "cards": {
      if (!block.items.length) return editing ? <Placeholder height={140} label="Add cards" colour={ink} /> : null;
      const card: CSSProperties =
        block.look === "filled"
          ? { background: withAlpha(accent, 0.1), borderRadius: 14, padding: 18 }
          : block.look === "outline"
            ? { border: `1.5px solid ${withAlpha(ink, 0.2)}`, borderRadius: 14, padding: 18 }
            : { padding: "4px 0" };
      return (
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${block.items.length}, minmax(0, 1fr))`, gap: 16 }}>
          {block.items.map((c, i) => (
            <div key={i} style={{ ...card, display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
              {c.url && <Img src={c.url} alt="" style={{ height: 120, objectFit: "cover", borderRadius: 10 }} />}
              <div style={{ width: 28, height: 3, background: accent, borderRadius: 2 }} />
              <div style={{ fontFamily: fonts.heading, fontSize: 19, fontWeight: 700, lineHeight: 1.25 }}>{c.title}</div>
              <div className="bzp-rich" style={{ fontSize: 13.5, lineHeight: 1.55, color: muted, whiteSpace: "pre-line" }}>
                <Rich text={c.text} editing={editing} />
              </div>
            </div>
          ))}
        </div>
      );
    }
    case "team": {
      if (!block.items.length) return editing ? <Placeholder height={140} label="Add your team" colour={ink} /> : null;
      const cols = Math.min(block.items.length, 3);
      return (
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: "22px 18px" }}>
          {block.items.map((p, i) => (
            <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 6, minWidth: 0 }}>
              {p.url ? (
                <Img src={p.url} alt={p.name} style={{ width: 104, height: 104, objectFit: "cover", borderRadius: 999 }} />
              ) : (
                <div style={{ width: 104, height: 104, borderRadius: 999, background: withAlpha(accent, 0.16), color: accent, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: fonts.heading, fontSize: 32, fontWeight: 700 }}>
                  {initials(p.name)}
                </div>
              )}
              <div style={{ marginTop: 4, fontWeight: 700, fontSize: 15.5 }}>{p.name}</div>
              <div style={{ fontSize: 13, color: muted }}>{p.role}</div>
            </div>
          ))}
        </div>
      );
    }
    case "timeline":
      if (!block.items.length) return editing ? <Placeholder height={120} label="Add milestones" colour={ink} /> : null;
      return (
        <ol style={{ margin: 0, padding: 0, listStyle: "none", position: "relative" }}>
          <div style={{ position: "absolute", left: 7, top: 8, bottom: 8, width: 2, background: withAlpha(ink, 0.15) }} />
          {block.items.map((m, i) => (
            <li key={i} style={{ position: "relative", paddingLeft: 34, paddingBottom: i === block.items.length - 1 ? 0 : 16 }}>
              <span style={{ position: "absolute", left: 0, top: 4, width: 16, height: 16, borderRadius: 999, background: accent, boxShadow: `0 0 0 4px ${withAlpha(accent, 0.2)}` }} />
              <div style={{ fontFamily: fonts.heading, fontWeight: 800, fontSize: 18, color: accent }}>{m.when}</div>
              <div style={{ fontSize: 14.5, lineHeight: 1.5 }}>{m.text}</div>
            </li>
          ))}
        </ol>
      );
    case "stats":
      return (
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(1, block.items.length)}, minmax(0, 1fr))`, gap: 16 }}>
          {block.items.map((s, i) => (
            <div key={i} style={{ borderTop: `3px solid ${accent}`, paddingTop: 12 }}>
              <div style={{ fontFamily: fonts.heading, fontSize: 36, fontWeight: 800, lineHeight: 1.1, color: accent }}>{s.value}</div>
              <div style={{ marginTop: 4, fontSize: 13, color: muted }}>{s.label}</div>
            </div>
          ))}
        </div>
      );
    case "list":
      return (
        <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 10 }}>
          {block.items.map((item, i) => (
            <li key={i} className="bzp-rich" style={{ display: "flex", gap: 12, fontSize: 16, lineHeight: 1.5 }}>
              <span style={{ color: accent, fontWeight: 800, minWidth: 18 }}>{block.look === "check" ? "✓" : block.look === "number" ? `${i + 1}.` : "•"}</span>
              <span>
                <Rich text={item} editing={editing} />
              </span>
            </li>
          ))}
        </ul>
      );
    case "quote": {
      const big = block.size === "lg";
      const textStyle: CSSProperties = { margin: 0, fontFamily: fonts.heading, fontSize: big ? 30 : 23, fontStyle: "italic", lineHeight: 1.4, whiteSpace: "pre-line" };
      return (
        <blockquote style={{ margin: 0, borderLeft: big ? undefined : `4px solid ${accent}`, paddingLeft: big ? 0 : 22, textAlign: big ? "center" : undefined }}>
          {big && <div style={{ fontFamily: fonts.heading, fontSize: 90, lineHeight: 0.6, color: accent, height: 40 }}>“</div>}
          {inline ? <InlineEdit value={block.text} max={600} style={textStyle} onChange={(v) => inline("text", v)} /> : <p style={textStyle}>{block.text}</p>}
          {(block.by || block.url) && (
            <footer style={{ marginTop: 14, display: "flex", alignItems: "center", gap: 12, justifyContent: big ? "center" : undefined, fontSize: 13, color: muted }}>
              {block.url && <Img src={block.url} alt="" style={{ width: 44, height: 44, borderRadius: 999, objectFit: "cover" }} />}
              {block.by && <span>— {block.by}</span>}
            </footer>
          )}
        </blockquote>
      );
    }
    case "callout": {
      const fg = onColour(accent);
      return (
        <div style={{ background: accent, color: fg, borderRadius: 18, padding: "28px 32px", display: "flex", alignItems: "center", gap: 24 }}>
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 8 }}>
            {inline ? (
              <InlineEdit value={block.heading} max={160} style={{ margin: 0, fontFamily: fonts.heading, fontSize: 26, fontWeight: 700, lineHeight: 1.2 }} onChange={(v) => inline("heading", v)} />
            ) : (
              <div style={{ fontFamily: fonts.heading, fontSize: 26, fontWeight: 700, lineHeight: 1.2 }}>{block.heading}</div>
            )}
            {block.text && (
              <div className="bzp-rich" style={{ fontSize: 15, lineHeight: 1.55, opacity: 0.92, whiteSpace: "pre-line" }}>
                <Rich text={block.text} editing={editing} />
              </div>
            )}
          </div>
          {block.buttonLabel && <ButtonLook label={block.buttonLabel} href={block.buttonUrl} editing={editing} background={fg} color={accent} border={fg} />}
        </div>
      );
    }
    case "logos":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {block.title && <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", color: muted, textAlign: "center" }}>{block.title}</div>}
          {block.urls.length ? (
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: "18px 34px" }}>
              {block.urls.map((u, i) => (
                <Img key={`${u}-${i}`} src={u} alt="" style={{ height: 42, width: "auto", maxWidth: 140, objectFit: "contain", filter: block.grayscale ? "grayscale(1)" : undefined, opacity: block.grayscale ? 0.8 : 1 }} />
              ))}
            </div>
          ) : editing ? (
            <Placeholder height={70} label="Upload client or partner logos" colour={ink} />
          ) : null}
        </div>
      );
    case "button": {
      const solid = block.look === "solid";
      return (
        <div style={{ display: "flex", justifyContent: justify(block.align) }}>
          <ButtonLook label={block.label} href={block.url} editing={editing} background={solid ? accent : "transparent"} color={solid ? onColour(accent) : accent} border={accent} large={block.size === "lg"} />
        </div>
      );
    }
    case "video": {
      const inner = (
        <div style={{ position: "relative", height: 300, borderRadius: 14, overflow: "hidden", background: `linear-gradient(135deg, ${accent}, ${withAlpha(ink, 0.85)})` }}>
          {block.poster && <Img src={block.poster} alt="" style={{ position: "absolute", inset: 0, height: "100%", objectFit: "cover" }} />}
          <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(0,0,0,0) 40%, rgba(0,0,0,0.65))" }} />
          <div
            style={{
              position: "absolute",
              left: "50%",
              top: "45%",
              transform: "translate(-50%, -50%)",
              width: 78,
              height: 78,
              borderRadius: 999,
              background: "rgba(255,255,255,0.92)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <div style={{ width: 0, height: 0, marginLeft: 6, borderTop: "15px solid transparent", borderBottom: "15px solid transparent", borderLeft: `24px solid ${accent}` }} />
          </div>
          {block.title && <div style={{ position: "absolute", left: 24, right: 24, bottom: 20, color: "#ffffff", fontFamily: fonts.heading, fontSize: 22, fontWeight: 700 }}>{block.title}</div>}
        </div>
      );
      return block.url && !editing ? (
        <a href={block.url} target="_blank" rel="noopener noreferrer nofollow" style={{ display: "block", color: "inherit" }}>
          {inner}
        </a>
      ) : (
        inner
      );
    }
    case "qr": {
      const size = QR_SIZE[block.size];
      return (
        <div style={{ display: "flex", flexDirection: "column", alignItems: justify(block.align), gap: 8 }}>
          {block.url ? <QrCode text={block.url} size={size} /> : editing ? <div style={{ width: size }}><Placeholder height={size} label="Add a link" colour={ink} /></div> : null}
          {block.label && <div style={{ fontSize: 12.5, fontWeight: 600, color: muted, textAlign: block.align, maxWidth: Math.max(size, 220) }}>{block.label}</div>}
        </div>
      );
    }
    case "social": {
      const links = block.links.filter((l) => l.url || editing);
      if (!links.length) return null;
      return (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: justify(block.align) }}>
          {links.map((l, i) => {
            const style: CSSProperties = { display: "inline-block", padding: "8px 16px", borderRadius: 999, border: `1.5px solid ${withAlpha(ink, 0.25)}`, fontSize: 13.5, fontWeight: 600, color: ink, textDecoration: "none", opacity: l.url ? 1 : 0.5 };
            return l.url && !editing ? (
              <a key={i} href={l.url} target="_blank" rel="noopener noreferrer nofollow" style={style}>
                {SOCIAL_LABELS[l.network]}
              </a>
            ) : (
              <span key={i} style={style}>
                {SOCIAL_LABELS[l.network]}
              </span>
            );
          })}
        </div>
      );
    }
    case "contact": {
      const rows = [
        block.website && { label: "Web", value: block.website.replace(/^https?:\/\//, "").replace(/\/$/, ""), href: block.website },
        block.email && { label: "Email", value: block.email, href: `mailto:${block.email}` },
        block.phone && { label: "Phone", value: block.phone, href: `tel:${block.phone.replace(/[^+\d]/g, "")}` },
        block.address && { label: "Address", value: block.address, href: null },
      ].filter(Boolean) as { label: string; value: string; href: string | null }[];
      if (!rows.length) return editing ? <Placeholder height={70} label="Add your contact details" colour={ink} /> : null;
      const narrow = block.style.width === "third" || block.style.width === "half";
      return (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(${narrow ? 1 : Math.min(rows.length, 4)}, minmax(0, 1fr))`,
            gap: 16,
            padding: "16px 20px",
            borderRadius: 12,
            background: block.style.background ? undefined : withAlpha(accent, 0.1),
          }}
        >
          {rows.map((r) => (
            <div key={r.label} style={{ minWidth: 0 }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: accent }}>{r.label}</div>
              {r.href && !editing ? (
                <a href={r.href} target="_blank" rel="noopener noreferrer nofollow" style={{ color: ink, fontSize: 13.5, wordBreak: "break-word" }}>
                  {r.value}
                </a>
              ) : (
                <div style={{ fontSize: 13.5, wordBreak: "break-word" }}>{r.value}</div>
              )}
            </div>
          ))}
        </div>
      );
    }
    case "shape": {
      const colour = withAlpha(block.color, block.opacity / 100);
      if (block.shape === "line") return <div style={{ height: fill ? "100%" : 6, display: "flex", alignItems: "center" }}><div style={{ width: "100%", height: 4, borderRadius: 2, background: colour }} /></div>;
      return <div style={{ height: fill ? "100%" : 140, background: colour, borderRadius: block.shape === "circle" ? "50%" : BOX_RADIUS[block.style.radius] }} />;
    }
    case "divider":
      if (block.look === "dots") return <div style={{ textAlign: "center", color: accent, letterSpacing: "0.6em", fontSize: 18, lineHeight: 1 }}>• • •</div>;
      if (block.look === "line") return <hr style={{ margin: 0, border: 0, height: 1, background: withAlpha(ink, 0.2) }} />;
      return <hr style={{ margin: 0, border: 0, height: 2, background: `linear-gradient(90deg, ${accent} 0 72px, ${withAlpha(ink, 0.15)} 72px)` }} />;
    case "spacer":
      return <div style={{ height: SPACER[block.size] }} />;
  }
}
