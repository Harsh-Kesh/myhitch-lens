import { PAGE_HEIGHT, PAGE_WIDTH } from "@/lib/businessPageDesign";

/**
 * Turns a PDF or pictures into page-sized JPEGs, in the browser. A page of another shape is fitted whole onto the sheet,
 * on white.
 */

export const UPLOAD_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

/** Drawn at twice the page's size, so text stays sharp on good screens and when zoomed. */
const SCALE = 2;
const W = PAGE_WIDTH * SCALE;
const H = PAGE_HEIGHT * SCALE;
const MAX_PDF_MB = 200;

export interface FilePage {
  index: number;
  label: string;
  blob: Blob;
}

function sheet(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  return { canvas, ctx };
}

const toJpeg = (canvas: HTMLCanvasElement) => new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("the page couldn't be drawn"))), "image/jpeg", 0.88));

const fit = (w: number, h: number) => Math.min(W / w, H / h);

type Opened = { file: File; pages: number; draw: (n: number) => Promise<Blob>; close: () => void };

async function open(file: File): Promise<Opened> {
  if (file.type === "application/pdf") {
    if (file.size > MAX_PDF_MB * 1024 * 1024) throw new Error(`the file is over ${MAX_PDF_MB} MB`);
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc ||= new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
    const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), wasmUrl: "/pdfjs/wasm/", standardFontDataUrl: "/pdfjs/standard_fonts/" });
    const doc = await task.promise.catch((err: unknown) => {
      throw new Error(err instanceof Error && err.name === "PasswordException" ? "the PDF is locked with a password" : "this isn't a PDF Lens can open");
    });
    return {
      file,
      pages: doc.numPages,
      draw: async (n) => {
        const page = await doc.getPage(n);
        const size = page.getViewport({ scale: 1 });
        const scale = fit(size.width, size.height);
        const viewport = page.getViewport({ scale, offsetX: (W - size.width * scale) / 2, offsetY: (H - size.height * scale) / 2 });
        const { canvas } = sheet();
        // "print" draws without waiting for screen frames, so it carries on while the tab is in the background.
        await page.render({ canvas, viewport, background: "#ffffff", intent: "print" }).promise;
        page.cleanup();
        return toJpeg(canvas);
      },
      close: () => void task.destroy(),
    };
  }
  if (!UPLOAD_TYPES.includes(file.type)) throw new Error("use a PDF, JPG, PNG or WebP file");
  return {
    file,
    pages: 1,
    draw: async () => {
      const picture = await createImageBitmap(file).catch(() => {
        throw new Error("this picture can't be opened");
      });
      const { canvas, ctx } = sheet();
      const k = fit(picture.width, picture.height);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(picture, (W - picture.width * k) / 2, (H - picture.height * k) / 2, picture.width * k, picture.height * k);
      picture.close();
      return toJpeg(canvas);
    },
    close: () => {},
  };
}

/** Every page of [files] in order, drawn one at a time so a long PDF doesn't fill the browser's memory. */
export async function* filePages(files: File[], onTotal: (pages: number) => void, onProblem: (name: string, why: string) => void): AsyncGenerator<FilePage> {
  const why = (err: unknown) => (err instanceof Error && err.message ? err.message : "it couldn't be read");
  const opened: Opened[] = [];
  try {
    for (const file of files) {
      try {
        opened.push(await open(file));
      } catch (err) {
        onProblem(file.name, why(err));
      }
    }
    onTotal(opened.reduce((n, o) => n + o.pages, 0));
    let index = 0;
    for (const o of opened) {
      for (let n = 1; n <= o.pages; n++, index++) {
        const label = o.pages > 1 ? `${o.file.name.replace(/\.[^.]+$/, "")}, page ${n}` : o.file.name.replace(/\.[^.]+$/, "");
        try {
          yield { index, label: label.slice(0, 110), blob: await o.draw(n) };
        } catch (err) {
          onProblem(label, why(err));
        }
      }
    }
  } finally {
    opened.forEach((o) => o.close());
  }
}
