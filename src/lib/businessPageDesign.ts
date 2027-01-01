/**
 * The design of a company's page in the MYHitch Lens Business magazine, as the Edit Studio builds it and the
 * magazine shows it: a page theme (colours, fonts, background) and an ordered list of blocks laid out on a
 * 12-column grid, each with its own box style.
 *
 * Plain data with no server imports, so the studio, the reader and the server all share it. Whatever the browser
 * sends goes through `parseDesign` on the server before it is saved: unknown fields are dropped, text is cut to
 * length, colours must be #rrggbb, links must be http(s)/mailto/tel, and images must be files uploaded to Lens.
 * Designs saved before a field existed get that field's default, so every stored page keeps rendering.
 */

export const DESIGN_VERSION = 1;

/** The page is laid out on an A4 sheet at 96 dpi, then scaled to whatever space it is shown in. */
export const PAGE_WIDTH = 794;
export const PAGE_HEIGHT = 1123;

export const MAX_BLOCKS = 40;

// ---------------------------------------------------------------------------
// Fonts (self-hosted by next/font in the root layout and lib/templateFonts.ts)
// ---------------------------------------------------------------------------

export const FONTS = {
  montserrat: { label: "Montserrat", css: "var(--font-site-sans), sans-serif" },
  inter: { label: "Inter", css: "var(--font-inter), sans-serif" },
  outfit: { label: "Outfit", css: "var(--font-outfit), sans-serif" },
  jakarta: { label: "Plus Jakarta Sans", css: "var(--font-tpl-plus-jakarta-sans), sans-serif" },
  dmsans: { label: "DM Sans", css: "var(--font-tpl-dm-sans), sans-serif" },
  lato: { label: "Lato", css: "var(--font-tpl-lato), sans-serif" },
  playfair: { label: "Playfair Display", css: "var(--font-site-display), Georgia, serif" },
  fraunces: { label: "Fraunces", css: "var(--font-tpl-fraunces), Georgia, serif" },
  lora: { label: "Lora", css: "var(--font-tpl-lora), Georgia, serif" },
  merriweather: { label: "Merriweather", css: "var(--font-tpl-merriweather), Georgia, serif" },
  garamond: { label: "EB Garamond", css: "var(--font-tpl-eb-garamond), Georgia, serif" },
  baskerville: { label: "Libre Baskerville", css: "var(--font-tpl-libre-baskerville), Georgia, serif" },
} as const;
export type FontKey = keyof typeof FONTS;
const FONT_KEYS = Object.keys(FONTS) as FontKey[];

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type Align = "left" | "center" | "right";

export interface PageTheme {
  background: string;
  /** "gradient" blends `background` into `background2` at `gradientAngle` degrees. */
  backgroundStyle: "solid" | "gradient";
  background2: string;
  gradientAngle: number;
  text: string;
  accent: string;
  headingFont: FontKey;
  bodyFont: FontKey;
  /** An uploaded image behind the whole page, or null. */
  backgroundImage: string | null;
  /** 0-90: how strongly the background colour covers the background image, so text stays readable. */
  overlay: number;
  padding: "compact" | "normal" | "roomy";
  /** Space between blocks. */
  gap: "tight" | "normal" | "airy";
}

/** How wide a block is on the page's 12-column grid: blocks that fit side by side share a row. */
export type BlockWidth = "full" | "twoThirds" | "half" | "third";
export const WIDTH_COLUMNS: Record<BlockWidth, number> = { full: 12, twoThirds: 8, half: 6, third: 4 };

/**
 * Where a "free" block sits on the page, in page pixels (the A4 sheet is PAGE_WIDTH x PAGE_HEIGHT): dragged
 * anywhere, over or under other things. `h` null means as tall as its content.
 */
export interface FreePos {
  x: number;
  y: number;
  w: number;
  h: number | null;
  rotate: number;
}

/** The box around a block: its width (or free position), an optional card behind it, and its text colour. */
export interface BlockStyle {
  width: BlockWidth;
  /** Set when the block is placed freely on the page instead of in the column flow. */
  free: FreePos | null;
  background: string | null;
  textColor: string | null;
  padding: "none" | "sm" | "md" | "lg";
  radius: "none" | "sm" | "lg";
  border: boolean;
  shadow: boolean;
}

export const DEFAULT_STYLE: BlockStyle = { width: "full", free: null, background: null, textColor: null, padding: "none", radius: "sm", border: false, shadow: false };

export type SocialNetwork = "website" | "linkedin" | "facebook" | "instagram" | "x" | "youtube" | "tiktok";
export const SOCIAL_LABELS: Record<SocialNetwork, string> = {
  website: "Website",
  linkedin: "LinkedIn",
  facebook: "Facebook",
  instagram: "Instagram",
  x: "X",
  youtube: "YouTube",
  tiktok: "TikTok",
};
const SOCIAL_KEYS = Object.keys(SOCIAL_LABELS) as SocialNetwork[];

/** Every block carries an id, its box style and whether it is hidden (kept in the studio, left off the page). */
type Base<T extends string, P> = { id: string; type: T; hidden: boolean; style: BlockStyle } & P;

export type Block =
  | Base<"heading", { text: string; size: "2xl" | "xl" | "lg" | "md"; align: Align; color: string | null; italic: boolean; uppercase: boolean }>
  | Base<"text", { text: string; size: "sm" | "md" | "lg"; align: Align; columns: 1 | 2; dropCap: boolean }>
  | Base<"label", { text: string; look: "pill" | "line" | "plain"; align: Align }>
  | Base<"hero", { url: string | null; alt: string; heading: string; text: string; height: "md" | "lg" | "xl"; overlay: number; overlayColor: string; position: "top" | "center" | "bottom"; align: Align }>
  | Base<"image", { url: string | null; alt: string; height: "sm" | "md" | "lg" | "xl"; fit: "cover" | "contain"; rounded: boolean; caption: string; filter: "none" | "grayscale" | "sepia" }>
  | Base<"logo", { url: string | null; alt: string; size: "sm" | "md" | "lg"; align: Align }>
  | Base<"imageText", { url: string | null; alt: string; heading: string; text: string; side: "left" | "right" }>
  | Base<"gallery", { urls: string[] }>
  | Base<"cards", { items: { title: string; text: string; url: string | null }[]; look: "filled" | "outline" | "plain" }>
  | Base<"team", { items: { name: string; role: string; url: string | null }[] }>
  | Base<"timeline", { items: { when: string; text: string }[] }>
  | Base<"stats", { items: { value: string; label: string }[] }>
  | Base<"list", { items: string[]; look: "check" | "bullet" | "number" }>
  | Base<"quote", { text: string; by: string; url: string | null; size: "md" | "lg" }>
  | Base<"callout", { heading: string; text: string; buttonLabel: string; buttonUrl: string }>
  | Base<"logos", { title: string; urls: string[]; grayscale: boolean }>
  | Base<"button", { label: string; url: string; align: Align; look: "solid" | "outline"; size: "md" | "lg" }>
  | Base<"video", { url: string; poster: string | null; title: string }>
  | Base<"qr", { url: string; label: string; size: "sm" | "md" | "lg"; align: Align }>
  | Base<"social", { links: { network: SocialNetwork; url: string }[]; align: Align }>
  | Base<"contact", { website: string; email: string; phone: string; address: string }>
  | Base<"shape", { shape: "rect" | "circle" | "line"; color: string; opacity: number }>
  | Base<"divider", { look: "accent" | "line" | "dots" }>
  | Base<"spacer", { size: "sm" | "md" | "lg" }>;

export type BlockType = Block["type"];
export type BlockOf<T extends BlockType> = Extract<Block, { type: T }>;

export interface PageDesign {
  version: number;
  theme: PageTheme;
  blocks: Block[];
}

/** What each block is called in the studio. */
export const BLOCK_LABELS: Record<BlockType, string> = {
  heading: "Heading",
  text: "Text",
  label: "Label",
  hero: "Banner photo",
  image: "Image",
  logo: "Logo",
  imageText: "Image and text",
  gallery: "Gallery",
  cards: "Cards",
  team: "Team",
  timeline: "Timeline",
  stats: "Key numbers",
  list: "List",
  quote: "Quote",
  callout: "Call-out box",
  logos: "Client logos",
  button: "Button",
  video: "Video link",
  qr: "QR code",
  social: "Social links",
  contact: "Contact details",
  shape: "Shape",
  divider: "Divider",
  spacer: "Space",
};

/** How the "Add block" menu groups them. */
export const BLOCK_GROUPS: { label: string; types: BlockType[] }[] = [
  { label: "Text", types: ["heading", "text", "label", "quote", "list", "callout"] },
  { label: "Images", types: ["hero", "image", "imageText", "gallery", "logo", "logos"] },
  { label: "Showcase", types: ["cards", "stats", "team", "timeline", "video"] },
  { label: "Reach you", types: ["button", "qr", "social", "contact"] },
  { label: "Layout", types: ["divider", "spacer", "shape"] },
];

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

export const LIMITS = {
  heading: 160,
  text: 2000,
  short: 120,
  caption: 200,
  quote: 600,
  listItem: 160,
  listItems: 8,
  stats: 4,
  gallery: 4,
  cards: 4,
  team: 6,
  timeline: 6,
  logos: 8,
  social: 7,
  url: 500,
};

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

let idCounter = 0;
/** A short id for a new block (only needs to be unique within one page). */
export function newBlockId(): string {
  idCounter = (idCounter + 1) % 1_000_000;
  return `b${Date.now().toString(36)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** A fresh block of [type] with sensible starting content. */
export function newBlock<T extends BlockType>(type: T): BlockOf<T> {
  const base = { id: newBlockId(), hidden: false, style: { ...DEFAULT_STYLE } };
  const make = (): Block => {
    switch (type as BlockType) {
      case "heading":
        return { ...base, type: "heading", text: "Your headline", size: "lg", align: "left", color: null, italic: false, uppercase: false };
      case "text":
        return { ...base, type: "text", text: "Tell readers what your company does and why it matters to them.", size: "md", align: "left", columns: 1, dropCap: false };
      case "label":
        return { ...base, type: "label", text: "Company spotlight", look: "pill", align: "left" };
      case "hero":
        return { ...base, type: "hero", url: null, alt: "", heading: "A headline over your best photo", text: "One line that sets the scene.", height: "lg", overlay: 45, overlayColor: "#000000", position: "bottom", align: "left" };
      case "image":
        return { ...base, type: "image", url: null, alt: "", height: "md", fit: "cover", rounded: true, caption: "", filter: "none" };
      case "logo":
        return { ...base, type: "logo", url: null, alt: "Company logo", size: "md", align: "left" };
      case "imageText":
        return { ...base, type: "imageText", url: null, alt: "", heading: "What we do", text: "A short paragraph next to the image.", side: "left" };
      case "gallery":
        return { ...base, type: "gallery", urls: [] };
      case "cards":
        return {
          ...base,
          type: "cards",
          look: "filled",
          items: [
            { title: "Service one", text: "What it is and who it helps.", url: null },
            { title: "Service two", text: "What it is and who it helps.", url: null },
            { title: "Service three", text: "What it is and who it helps.", url: null },
          ],
        };
      case "team":
        return { ...base, type: "team", items: [{ name: "Full name", role: "Founder", url: null }, { name: "Full name", role: "Head of operations", url: null }, { name: "Full name", role: "Lead engineer", url: null }] };
      case "timeline":
        return { ...base, type: "timeline", items: [{ when: "2015", text: "Founded in Sydney" }, { when: "2019", text: "Opened our second office" }, { when: "2026", text: "500 clients across Australia" }] };
      case "stats":
        return { ...base, type: "stats", items: [{ value: "10+", label: "Years in business" }, { value: "500", label: "Clients" }, { value: "24/7", label: "Support" }] };
      case "list":
        return { ...base, type: "list", items: ["First point", "Second point", "Third point"], look: "check" };
      case "quote":
        return { ...base, type: "quote", text: "A short quote from a client or your founder.", by: "Name, role", url: null, size: "md" };
      case "callout":
        return { ...base, type: "callout", heading: "A special offer for Lens readers", text: "Tell readers what they get and how to claim it.", buttonLabel: "", buttonUrl: "" };
      case "logos":
        return { ...base, type: "logos", title: "Trusted by", urls: [], grayscale: true };
      case "button":
        return { ...base, type: "button", label: "Visit our website", url: "", align: "left", look: "solid", size: "md" };
      case "video":
        return { ...base, type: "video", url: "", poster: null, title: "Watch our story" };
      case "qr":
        return { ...base, type: "qr", url: "", label: "Scan to visit us", size: "md", align: "left" };
      case "social":
        return { ...base, type: "social", links: [{ network: "linkedin", url: "" }, { network: "instagram", url: "" }], align: "left" };
      case "contact":
        return { ...base, type: "contact", website: "", email: "", phone: "", address: "" };
      case "shape":
        return { ...base, type: "shape", shape: "rect", color: "#1fa2d6", opacity: 100 };
      case "divider":
        return { ...base, type: "divider", look: "accent" };
      case "spacer":
        return { ...base, type: "spacer", size: "md" };
    }
  };
  return make() as BlockOf<T>;
}

/** Starting size of a block placed freely on the page (h null: as tall as its content). */
const FREE_SIZE: Partial<Record<BlockType, { w: number; h: number | null }>> = {
  heading: { w: 460, h: null },
  text: { w: 320, h: null },
  label: { w: 220, h: null },
  image: { w: 320, h: 240 },
  logo: { w: 200, h: 90 },
  shape: { w: 180, h: 180 },
  qr: { w: 160, h: null },
  button: { w: 260, h: null },
  quote: { w: 360, h: null },
};

/** The kinds of block the studio offers to drop anywhere on the page. */
export const FREE_TYPES: BlockType[] = ["text", "heading", "image", "logo", "shape", "label", "qr", "button", "quote"];

/** A new block of [type] placed freely, centred on the page point (cx, cy). */
export function newFreeBlock<T extends BlockType>(type: T, cx = PAGE_WIDTH / 2, cy = PAGE_HEIGHT / 3): BlockOf<T> {
  const b = newBlock(type);
  const { w, h } = FREE_SIZE[type] ?? { w: 320, h: null };
  const x = Math.round(Math.max(0, Math.min(PAGE_WIDTH - w, cx - w / 2)));
  const y = Math.round(Math.max(0, cy - (h ?? 60) / 2));
  const extra: Record<string, unknown> = type === "text" ? { text: "Your text here. Click to type, drag the handle to move." } : type === "heading" ? { text: "Your headline", size: "xl" } : type === "image" ? { height: "xl" } : {};
  return { ...b, ...extra, style: { ...b.style, free: { x, y, w, h, rotate: 0 } } } as BlockOf<T>;
}

/** [block] with [patch] over it, keeping its type (for templates). */
function with_<T extends BlockType>(type: T, patch: Partial<Omit<BlockOf<T>, "id" | "type">>): BlockOf<T> {
  return { ...newBlock(type), ...patch } as BlockOf<T>;
}

export const DEFAULT_THEME: PageTheme = {
  background: "#ffffff",
  backgroundStyle: "solid",
  background2: "#e8f4fb",
  gradientAngle: 160,
  text: "#0f1b3d",
  accent: "#1fa2d6",
  headingFont: "playfair",
  bodyFont: "montserrat",
  backgroundImage: null,
  overlay: 0,
  padding: "normal",
  gap: "normal",
};

/** Ready-made colour schemes the studio offers in "Page style". */
export const COLOUR_SCHEMES: { key: string; label: string; theme: Pick<PageTheme, "background" | "backgroundStyle" | "background2" | "gradientAngle" | "text" | "accent"> }[] = [
  { key: "clean", label: "Clean", theme: { background: "#ffffff", backgroundStyle: "solid", background2: "#e8f4fb", gradientAngle: 160, text: "#0f1b3d", accent: "#1fa2d6" } },
  { key: "navy", label: "Navy", theme: { background: "#0f1b3d", backgroundStyle: "solid", background2: "#1c2f63", gradientAngle: 160, text: "#ffffff", accent: "#ffb020" } },
  { key: "paper", label: "Paper", theme: { background: "#faf7f2", backgroundStyle: "solid", background2: "#efe6d8", gradientAngle: 160, text: "#2a2420", accent: "#b5462f" } },
  { key: "forest", label: "Forest", theme: { background: "#f3f7f2", backgroundStyle: "solid", background2: "#dcebd8", gradientAngle: 160, text: "#14301f", accent: "#2e7d4f" } },
  { key: "sunset", label: "Sunset", theme: { background: "#fff4ec", backgroundStyle: "gradient", background2: "#ffd9c2", gradientAngle: 170, text: "#3a1d12", accent: "#e8572a" } },
  { key: "ocean", label: "Ocean", theme: { background: "#0b3954", backgroundStyle: "gradient", background2: "#087e8b", gradientAngle: 155, text: "#ffffff", accent: "#bfd7ea" } },
  { key: "plum", label: "Plum", theme: { background: "#2d1b3d", backgroundStyle: "gradient", background2: "#5b2a5e", gradientAngle: 150, text: "#fdf2ff", accent: "#ff7eb6" } },
  { key: "mono", label: "Mono", theme: { background: "#ffffff", backgroundStyle: "solid", background2: "#f1f1f1", gradientAngle: 160, text: "#111111", accent: "#111111" } },
];

/** Heading and body font pairs that go well together. */
export const FONT_PAIRS: { label: string; headingFont: FontKey; bodyFont: FontKey }[] = [
  { label: "Classic magazine", headingFont: "playfair", bodyFont: "montserrat" },
  { label: "Modern business", headingFont: "montserrat", bodyFont: "inter" },
  { label: "Literary", headingFont: "garamond", bodyFont: "lora" },
  { label: "Friendly", headingFont: "outfit", bodyFont: "dmsans" },
  { label: "Editorial serif", headingFont: "fraunces", bodyFont: "jakarta" },
  { label: "Traditional", headingFont: "baskerville", bodyFont: "merriweather" },
];

/** Starting layouts the studio offers; each is an ordinary design the company then changes freely. */
export const TEMPLATES: { key: string; label: string; description: string; build: (companyName: string) => PageDesign }[] = [
  {
    key: "spotlight",
    label: "Spotlight",
    description: "Big headline, hero image, story and a call to action.",
    build: (name) => ({
      version: DESIGN_VERSION,
      theme: { ...DEFAULT_THEME },
      blocks: [
        with_("logo", { alt: `${name} logo` }),
        with_("heading", { text: `${name}: built for what comes next`, size: "xl" }),
        newBlock("image"),
        with_("text", { size: "lg" }),
        newBlock("stats"),
        newBlock("button"),
        newBlock("contact"),
      ],
    }),
  },
  {
    key: "cover",
    label: "Photo story",
    description: "A big photo with your headline over it, then services and a QR code.",
    build: (name) => ({
      version: DESIGN_VERSION,
      theme: { ...DEFAULT_THEME, headingFont: "fraunces", bodyFont: "jakarta" },
      blocks: [
        with_("hero", { heading: name, text: "The story behind the company.", height: "xl" }),
        with_("text", { columns: 2, dropCap: true, text: "Start your story here. Two columns read like a magazine feature: say where you began, what you do today, and why customers stay with you.\n\nKeep paragraphs short. Readers skim first and read second." }),
        newBlock("cards"),
        with_("qr", { style: { ...DEFAULT_STYLE, width: "third" } }),
        with_("contact", { style: { ...DEFAULT_STYLE, width: "twoThirds" } }),
      ],
    }),
  },
  {
    key: "bold",
    label: "Bold",
    description: "A dark page with bright accents, numbers and a quote.",
    build: (name) => ({
      version: DESIGN_VERSION,
      theme: { ...DEFAULT_THEME, background: "#0f1b3d", text: "#ffffff", accent: "#ffb020", headingFont: "montserrat" },
      blocks: [
        with_("label", { text: "MYHitch Lens Business", align: "center" }),
        with_("heading", { text: name, size: "2xl", align: "center", uppercase: true }),
        with_("text", { align: "center", size: "lg" }),
        newBlock("divider"),
        newBlock("stats"),
        newBlock("imageText"),
        with_("quote", { size: "lg" }),
        with_("button", { align: "center", size: "lg" }),
      ],
    }),
  },
  {
    key: "editorial",
    label: "Editorial",
    description: "Reads like a magazine feature: headline, story, gallery.",
    build: (name) => ({
      version: DESIGN_VERSION,
      theme: { ...DEFAULT_THEME, background: "#faf7f2", text: "#2a2420", accent: "#b5462f", headingFont: "garamond", bodyFont: "lora", padding: "roomy" },
      blocks: [
        with_("label", { text: "Profile", look: "line" }),
        with_("heading", { text: `Inside ${name}`, size: "xl", italic: true }),
        with_("text", { size: "lg", text: "A one-line standfirst that pulls the reader in." }),
        newBlock("divider"),
        with_("text", { columns: 2, dropCap: true }),
        newBlock("gallery"),
        newBlock("timeline"),
        newBlock("contact"),
      ],
    }),
  },
  {
    key: "team",
    label: "Meet the team",
    description: "Introduce your people, your story and your clients.",
    build: (name) => ({
      version: DESIGN_VERSION,
      theme: { ...DEFAULT_THEME, ...COLOUR_SCHEMES[3].theme, headingFont: "outfit", bodyFont: "dmsans" },
      blocks: [
        with_("logo", { alt: `${name} logo`, align: "center" }),
        with_("heading", { text: `The people behind ${name}`, align: "center" }),
        with_("text", { align: "center" }),
        newBlock("team"),
        with_("callout", { heading: "We're hiring", text: "Tell readers which roles are open and how to apply." }),
        newBlock("logos"),
        with_("social", { align: "center" }),
      ],
    }),
  },
  {
    key: "blank",
    label: "Blank",
    description: "An empty page: add the blocks you want.",
    build: () => ({ version: DESIGN_VERSION, theme: { ...DEFAULT_THEME }, blocks: [] }),
  },
];

/** Covers for a company's own magazine (lib/companyMagazine.ts). `name` is the magazine's name. */
export const COVER_TEMPLATES: typeof TEMPLATES = [
  {
    key: "cover-photo",
    label: "Photo cover",
    description: "A full-page photo with your magazine's name across the top.",
    build: (name) => ({
      version: DESIGN_VERSION,
      theme: { ...DEFAULT_THEME, background: "#101820", text: "#ffffff", accent: "#ffb020" },
      blocks: [
        with_("image", { alt: "Cover photo", rounded: false, style: { ...DEFAULT_STYLE, radius: "none", free: { x: 0, y: 0, w: PAGE_WIDTH, h: PAGE_HEIGHT, rotate: 0 } } }),
        with_("heading", { text: name, size: "2xl", align: "center", uppercase: true, color: "#ffffff", style: { ...DEFAULT_STYLE, free: { x: 47, y: 60, w: 700, h: null, rotate: 0 } } }),
        with_("heading", { text: "Your cover story", size: "lg", align: "left", color: "#ffffff", style: { ...DEFAULT_STYLE, free: { x: 56, y: 820, w: 560, h: null, rotate: 0 } } }),
        with_("text", { text: "One line that makes people open the magazine.", size: "lg", style: { ...DEFAULT_STYLE, textColor: "#ffffff", free: { x: 56, y: 940, w: 560, h: null, rotate: 0 } } }),
      ],
    }),
  },
  {
    key: "cover-classic",
    label: "Classic cover",
    description: "Name at the top, one framed photo, and what's inside.",
    build: (name) => ({
      version: DESIGN_VERSION,
      theme: { ...DEFAULT_THEME, background: "#faf7f2", text: "#2a2420", accent: "#b5462f", padding: "roomy" },
      blocks: [
        with_("heading", { text: name, size: "2xl", align: "center" }),
        newBlock("divider"),
        with_("image", { alt: "Cover photo", height: "xl", rounded: false }),
        with_("heading", { text: "Your cover story", size: "lg", align: "center", italic: true }),
        with_("text", { text: "One line that makes people open the magazine.", align: "center", size: "lg" }),
      ],
    }),
  },
  {
    key: "cover-bold",
    label: "Colour cover",
    description: "No photo needed: strong colours and big words.",
    build: (name) => ({
      version: DESIGN_VERSION,
      theme: { ...DEFAULT_THEME, background: "#0f1b3d", backgroundStyle: "gradient", background2: "#1fa2d6", text: "#ffffff", accent: "#ffb020", headingFont: "montserrat", padding: "roomy" },
      blocks: [
        with_("heading", { text: name, size: "2xl", uppercase: true }),
        newBlock("divider"),
        with_("spacer", { size: "lg" }),
        with_("spacer", { size: "lg" }),
        with_("heading", { text: "Your cover story", size: "xl" }),
        with_("text", { text: "One line that makes people open the magazine.", size: "lg" }),
        with_("list", { items: ["Inside: your first story", "Inside: your second story", "Inside: your third story"], look: "bullet" }),
      ],
    }),
  },
  {
    key: "cover-blank",
    label: "Blank cover",
    description: "An empty cover: add the blocks you want.",
    build: () => ({ version: DESIGN_VERSION, theme: { ...DEFAULT_THEME }, blocks: [] }),
  },
];

/** A page that is one picture from edge to edge: a design made outside Lens and uploaded. */
export function uploadedPage(url: string, alt: string): PageDesign {
  return {
    version: DESIGN_VERSION,
    theme: { ...DEFAULT_THEME },
    blocks: [with_("image", { url, alt, fit: "contain", rounded: false, style: { ...DEFAULT_STYLE, radius: "none", free: { x: 0, y: 0, w: PAGE_WIDTH, h: PAGE_HEIGHT, rotate: 0 } } })],
  };
}

/** True when a picture covers the whole page, so Lens's footer strip would sit on top of it. */
export function isFullPagePicture(page: PageDesign): boolean {
  return page.blocks.some((b) => {
    const f = b.style.free;
    return b.type === "image" && !b.hidden && !!b.url && !!f && f.x <= 4 && f.y <= 4 && f.x + f.w >= PAGE_WIDTH - 4 && f.h !== null && f.y + f.h >= PAGE_HEIGHT - 4;
  });
}

/** The design a company starts from when it has none yet. */
export function starterDesign(companyName: string): PageDesign {
  return TEMPLATES[0].build(companyName);
}

// ---------------------------------------------------------------------------
// Inline formatting: **bold**, *italic* and [a link](https://…) in text fields
// ---------------------------------------------------------------------------

export type Inline = { kind: "text" | "bold" | "italic"; text: string } | { kind: "link"; text: string; href: string };

const INLINE = /\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\[([^\]\n]+)\]\(([^)\s]+)\)/g;

/** Splits [text] into plain, bold, italic and link runs. A link that isn't safe stays plain text. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ kind: "text", text: text.slice(last, at) });
    if (m[1] !== undefined) out.push({ kind: "bold", text: m[1] });
    else if (m[2] !== undefined) out.push({ kind: "italic", text: m[2] });
    else {
      const href = safeLink(m[4]);
      out.push(href ? { kind: "link", text: m[3], href } : { kind: "text", text: m[3] });
    }
    last = at + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

// ---------------------------------------------------------------------------
// Checking what the browser sent
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function str(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  // Control characters out (newlines and tabs stay), then cut to length.
  return v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").slice(0, max);
}

function pick<T extends string | number>(v: unknown, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly unknown[]).includes(v) ? (v as T) : fallback;
}

function num(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.round(Math.min(max, Math.max(min, v))) : fallback;
}

const HEX = /^#[0-9a-f]{6}$/i;
export function isColour(v: unknown): v is string {
  return typeof v === "string" && HEX.test(v);
}
function colour(v: unknown, fallback: string): string {
  return isColour(v) ? v.toLowerCase() : fallback;
}
function colourOrNull(v: unknown): string | null {
  return isColour(v) ? v.toLowerCase() : null;
}

/** A link a reader may follow from the page: http(s), mailto or tel; anything else becomes "". */
export function safeLink(v: unknown): string {
  const s = str(v, LIMITS.url).trim();
  if (!s) return "";
  if (/^mailto:[^\s<>"]+$/i.test(s) || /^tel:[+\d\s()-]+$/i.test(s)) return s;
  try {
    const u = new URL(s);
    return (u.protocol === "https:" || u.protocol === "http:") && u.hostname.includes(".") ? u.toString() : "";
  } catch {
    return "";
  }
}

/** Decides whether an image URL is a file uploaded to Lens (the server passes its own storage check). */
export type ImageCheck = (url: string) => boolean;

function image(v: unknown, isOwnImage: ImageCheck): string | null {
  const s = str(v, LIMITS.url).trim();
  return s && isOwnImage(s) ? s : null;
}

const ALIGNS = ["left", "center", "right"] as const;
const items = (v: unknown, max: number): Obj[] => (Array.isArray(v) ? v.filter(isObj).slice(0, max) : []);

function parseStyle(v: unknown): BlockStyle {
  const s = isObj(v) ? v : {};
  const f = isObj(s.free) ? s.free : null;
  return {
    width: pick(s.width, ["full", "twoThirds", "half", "third"] as const, "full"),
    free: f
      ? {
          x: num(f.x, -PAGE_WIDTH / 2, PAGE_WIDTH, 0),
          y: num(f.y, -PAGE_HEIGHT / 2, PAGE_HEIGHT, 0),
          w: num(f.w, 24, PAGE_WIDTH * 1.5, 300),
          h: f.h === null || f.h === undefined ? null : num(f.h, 4, PAGE_HEIGHT * 1.5, 200),
          rotate: num(f.rotate, -180, 180, 0),
        }
      : null,
    background: colourOrNull(s.background),
    textColor: colourOrNull(s.textColor),
    padding: pick(s.padding, ["none", "sm", "md", "lg"] as const, "none"),
    radius: pick(s.radius, ["none", "sm", "lg"] as const, "sm"),
    border: s.border === true,
    shadow: s.shadow === true,
  };
}

function parseBlock(raw: unknown, isOwnImage: ImageCheck, seen: Set<string>): Block | null {
  if (!isObj(raw)) return null;
  let id = str(raw.id, 40).replace(/[^a-zA-Z0-9_-]/g, "");
  if (!id || seen.has(id)) id = newBlockId();
  seen.add(id);
  const base = { id, hidden: raw.hidden === true, style: parseStyle(raw.style) };
  const align = pick(raw.align, ALIGNS, "left");

  switch (raw.type) {
    case "heading":
      return {
        ...base,
        type: "heading",
        text: str(raw.text, LIMITS.heading),
        size: pick(raw.size, ["2xl", "xl", "lg", "md"] as const, "lg"),
        align,
        color: colourOrNull(raw.color),
        italic: raw.italic === true,
        uppercase: raw.uppercase === true,
      };
    case "text":
      return {
        ...base,
        type: "text",
        text: str(raw.text, LIMITS.text),
        size: pick(raw.size, ["sm", "md", "lg"] as const, "md"),
        align,
        columns: pick(raw.columns, [1, 2] as const, 1),
        dropCap: raw.dropCap === true,
      };
    case "label":
      return { ...base, type: "label", text: str(raw.text, 60), look: pick(raw.look, ["pill", "line", "plain"] as const, "pill"), align };
    case "hero":
      return {
        ...base,
        type: "hero",
        url: image(raw.url, isOwnImage),
        alt: str(raw.alt, LIMITS.short),
        heading: str(raw.heading, LIMITS.heading),
        text: str(raw.text, 300),
        height: pick(raw.height, ["md", "lg", "xl"] as const, "lg"),
        overlay: num(raw.overlay, 0, 90, 45),
        overlayColor: colour(raw.overlayColor, "#000000"),
        position: pick(raw.position, ["top", "center", "bottom"] as const, "bottom"),
        align,
      };
    case "image":
      return {
        ...base,
        type: "image",
        url: image(raw.url, isOwnImage),
        alt: str(raw.alt, LIMITS.short),
        height: pick(raw.height, ["sm", "md", "lg", "xl"] as const, "md"),
        fit: pick(raw.fit, ["cover", "contain"] as const, "cover"),
        rounded: raw.rounded !== false,
        caption: str(raw.caption, LIMITS.caption),
        filter: pick(raw.filter, ["none", "grayscale", "sepia"] as const, "none"),
      };
    case "logo":
      return { ...base, type: "logo", url: image(raw.url, isOwnImage), alt: str(raw.alt, LIMITS.short), size: pick(raw.size, ["sm", "md", "lg"] as const, "md"), align };
    case "imageText":
      return {
        ...base,
        type: "imageText",
        url: image(raw.url, isOwnImage),
        alt: str(raw.alt, LIMITS.short),
        heading: str(raw.heading, LIMITS.heading),
        text: str(raw.text, LIMITS.text),
        side: pick(raw.side, ["left", "right"] as const, "left"),
      };
    case "gallery": {
      const urls = Array.isArray(raw.urls) ? raw.urls.map((u) => image(u, isOwnImage)).filter((u): u is string => !!u).slice(0, LIMITS.gallery) : [];
      return { ...base, type: "gallery", urls };
    }
    case "cards":
      return {
        ...base,
        type: "cards",
        look: pick(raw.look, ["filled", "outline", "plain"] as const, "filled"),
        items: items(raw.items, LIMITS.cards).map((i) => ({ title: str(i.title, 80), text: str(i.text, 400), url: image(i.url, isOwnImage) })),
      };
    case "team":
      return { ...base, type: "team", items: items(raw.items, LIMITS.team).map((i) => ({ name: str(i.name, 60), role: str(i.role, 80), url: image(i.url, isOwnImage) })) };
    case "timeline":
      return { ...base, type: "timeline", items: items(raw.items, LIMITS.timeline).map((i) => ({ when: str(i.when, 24), text: str(i.text, 200) })) };
    case "stats":
      return { ...base, type: "stats", items: items(raw.items, LIMITS.stats).map((i) => ({ value: str(i.value, 24), label: str(i.label, 60) })) };
    case "list": {
      const list = Array.isArray(raw.items) ? raw.items.slice(0, LIMITS.listItems).map((i) => str(i, LIMITS.listItem)) : [];
      // "style" was the field's name before blocks had a box style.
      return { ...base, type: "list", items: list, look: pick(raw.look ?? (typeof raw.style === "string" ? raw.style : undefined), ["check", "bullet", "number"] as const, "check") };
    }
    case "quote":
      return { ...base, type: "quote", text: str(raw.text, LIMITS.quote), by: str(raw.by, LIMITS.short), url: image(raw.url, isOwnImage), size: pick(raw.size, ["md", "lg"] as const, "md") };
    case "callout":
      return {
        ...base,
        type: "callout",
        heading: str(raw.heading, LIMITS.heading),
        text: str(raw.text, 600),
        buttonLabel: str(raw.buttonLabel, 60),
        buttonUrl: safeLink(raw.buttonUrl),
      };
    case "logos": {
      const urls = Array.isArray(raw.urls) ? raw.urls.map((u) => image(u, isOwnImage)).filter((u): u is string => !!u).slice(0, LIMITS.logos) : [];
      return { ...base, type: "logos", title: str(raw.title, 80), urls, grayscale: raw.grayscale !== false };
    }
    case "button":
      return {
        ...base,
        type: "button",
        label: str(raw.label, 60),
        url: safeLink(raw.url),
        align,
        // "style" was the field's name before blocks had a box style.
        look: pick(raw.look ?? (typeof raw.style === "string" ? raw.style : undefined), ["solid", "outline"] as const, "solid"),
        size: pick(raw.size, ["md", "lg"] as const, "md"),
      };
    case "video":
      return { ...base, type: "video", url: safeLink(raw.url), poster: image(raw.poster, isOwnImage), title: str(raw.title, 120) };
    case "qr":
      return { ...base, type: "qr", url: safeLink(raw.url), label: str(raw.label, 80), size: pick(raw.size, ["sm", "md", "lg"] as const, "md"), align };
    case "social":
      return {
        ...base,
        type: "social",
        align,
        links: items(raw.links, LIMITS.social).map((l) => ({ network: pick(l.network, SOCIAL_KEYS, "website"), url: safeLink(l.url) })),
      };
    case "contact":
      return {
        ...base,
        type: "contact",
        website: safeLink(raw.website),
        email: /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(str(raw.email, 200).trim()) ? str(raw.email, 200).trim() : "",
        phone: str(raw.phone, 40).replace(/[^+\d\s()-]/g, ""),
        address: str(raw.address, 200),
      };
    case "shape":
      return { ...base, type: "shape", shape: pick(raw.shape, ["rect", "circle", "line"] as const, "rect"), color: colour(raw.color, "#1fa2d6"), opacity: num(raw.opacity, 10, 100, 100) };
    case "divider":
      return { ...base, type: "divider", look: pick(raw.look, ["accent", "line", "dots"] as const, "accent") };
    case "spacer":
      return { ...base, type: "spacer", size: pick(raw.size, ["sm", "md", "lg"] as const, "md") };
    default:
      return null;
  }
}

/**
 * The design as Lens will store it, from whatever [raw] is. Never throws: anything it can't use is dropped or set
 * back to its default, so a page always renders.
 */
export function parseDesign(raw: unknown, isOwnImage: ImageCheck): PageDesign {
  const input = isObj(raw) ? raw : {};
  const t = isObj(input.theme) ? input.theme : {};
  const theme: PageTheme = {
    background: colour(t.background, DEFAULT_THEME.background),
    backgroundStyle: pick(t.backgroundStyle, ["solid", "gradient"] as const, "solid"),
    background2: colour(t.background2, DEFAULT_THEME.background2),
    gradientAngle: num(t.gradientAngle, 0, 360, DEFAULT_THEME.gradientAngle),
    text: colour(t.text, DEFAULT_THEME.text),
    accent: colour(t.accent, DEFAULT_THEME.accent),
    headingFont: pick(t.headingFont, FONT_KEYS, DEFAULT_THEME.headingFont),
    bodyFont: pick(t.bodyFont, FONT_KEYS, DEFAULT_THEME.bodyFont),
    backgroundImage: image(t.backgroundImage, isOwnImage),
    overlay: num(t.overlay, 0, 90, DEFAULT_THEME.overlay),
    padding: pick(t.padding, ["compact", "normal", "roomy"] as const, "normal"),
    gap: pick(t.gap, ["tight", "normal", "airy"] as const, "normal"),
  };
  const seen = new Set<string>();
  const blocks = (Array.isArray(input.blocks) ? input.blocks : [])
    .slice(0, MAX_BLOCKS)
    .map((b) => parseBlock(b, isOwnImage, seen))
    .filter((b): b is Block => b !== null);
  return { version: DESIGN_VERSION, theme, blocks };
}

/** Problems that stop a page being sent to MYHitch (an empty page, a button with no working link, …). */
export function submitProblems(design: PageDesign): string[] {
  const problems: string[] = [];
  const shown = design.blocks.filter((b) => !b.hidden);
  if (!shown.length) problems.push("The page is empty. Add at least one block (hidden blocks don't count).");
  const hasContent = shown.some(
    (b) =>
      ((b.type === "heading" || b.type === "text" || b.type === "label") && b.text.trim()) ||
      ((b.type === "hero" || b.type === "callout") && b.heading.trim()) ||
      ((b.type === "image" || b.type === "logo" || b.type === "imageText" || b.type === "hero") && b.url) ||
      ((b.type === "gallery" || b.type === "logos") && b.urls.length) ||
      ((b.type === "cards" || b.type === "team" || b.type === "timeline") && b.items.length),
  );
  if (shown.length && !hasContent) problems.push("Add a heading, some text or an image.");
  for (const b of shown) {
    const name = BLOCK_LABELS[b.type].toLowerCase();
    if (b.type === "button" && (!b.url || !b.label.trim())) problems.push("Each button needs a label and a working link (https://…).");
    if ((b.type === "image" || b.type === "imageText" || b.type === "hero") && !b.url) problems.push(`A ${name} block has no image yet.`);
    if (b.type === "callout" && b.buttonLabel.trim() && !b.buttonUrl) problems.push("The call-out box's button needs a working link (https://…).");
    if (b.type === "video" && !b.url) problems.push("The video link block needs a link to your video (https://…).");
    if (b.type === "qr" && !b.url) problems.push("The QR code block needs a link for the code to open (https://…).");
    if (b.type === "social" && !b.links.some((l) => l.url)) problems.push("Add at least one working link to the social links block.");
  }
  return [...new Set(problems)];
}

// ---------------------------------------------------------------------------
// A company's pages in one issue (up to MAX_PAGES). Stored as { pages: [...] }; a page saved before companies could
// have more than one is a single design, read as one page.
// ---------------------------------------------------------------------------

/** Pages one company may have in each issue. */
export const MAX_PAGES = 4;

/**
 * A company's pages in one issue. Stored as { pages: [...] }; a page saved before companies could have several is a
 * single design, and the studio sends a plain list. Always at least one page and at most [max] (a company's own
 * magazine allows more, lib/companyMagazineRules.ts).
 */
export function parsePages(raw: unknown, isOwnImage: ImageCheck, max = MAX_PAGES): PageDesign[] {
  const list = Array.isArray(raw) ? raw : isObj(raw) && Array.isArray(raw.pages) ? raw.pages : null;
  if (!list) return [parseDesign(raw, isOwnImage)];
  const pages = list.slice(0, max).map((p) => parseDesign(p, isOwnImage));
  return pages.length ? pages : [parseDesign({}, isOwnImage)];
}

/** What is stored for a company's pages. */
export const storedPages = (pages: PageDesign[]) => ({ pages: pages.slice(0, MAX_PAGES) });

/** Problems that stop the pages being sent to MYHitch; with more than one page, each says which page. */
export function pagesProblems(pages: PageDesign[]): string[] {
  if (pages.length === 1) return submitProblems(pages[0]);
  return pages.flatMap((p, i) => submitProblems(p).map((problem) => `Page ${i + 1}: ${problem}`));
}

/** A copy of a page with new block ids, for "Duplicate page". */
export function copyPage(page: PageDesign): PageDesign {
  return { ...structuredClone(page), blocks: page.blocks.map((b) => ({ ...structuredClone(b), id: newBlockId() })) };
}
