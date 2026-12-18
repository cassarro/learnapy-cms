import { parse as parseHtml, type HTMLElement } from "node-html-parser";
import type { DocumentFormat } from "@learnapy/domain";

export interface DocumentPage {
  page: number;
  text: string;
}

export class ExtractionError extends Error {
  constructor(
    readonly code: "OCR_REQUIRED" | "UNSUPPORTED_FORMAT" | "CORRUPT_DOCUMENT" | "EMPTY_DOCUMENT" | "SCHEMA_INVALID" | "UNGROUNDED_OUTPUT" | "PROVIDER_FAILED" | "NO_OBJECTIVES",
    message: string,
  ) {
    super(message);
    this.name = "ExtractionError";
  }
}

export function detectFormat(contentType: string, url: string, bytes: Uint8Array): DocumentFormat {
  const ct = contentType.toLowerCase();
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 8));
  if (head.startsWith("%PDF-") || ct.includes("application/pdf")) return "pdf";
  if (ct.includes("spreadsheetml") || /\.xlsx?($|\?)/i.test(url)) return "xlsx";
  if (ct.includes("text/html") || ct.includes("application/xhtml")) return "html";
  if (ct.startsWith("text/plain")) return "text";
  return "other";
}

const MIN_CHARS_PER_PAGE = 40;

async function pdfPages(bytes: Uint8Array): Promise<DocumentPage[]> {
  const { getDocumentProxy, extractText } = await import("unpdf");
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(bytes), { disableFontFace: true, verbosity: 0 });
  } catch (err) {
    throw new ExtractionError("CORRUPT_DOCUMENT", `PDF could not be opened: ${(err as Error).message}`);
  }
  try {
    const { text } = await extractText(pdf, { mergePages: false });
    const pages = text.map((t, i) => ({ page: i + 1, text: t }));
    const chars = pages.reduce((n, p) => n + p.text.replace(/\s+/g, "").length, 0);
    if (pages.length > 0 && chars < MIN_CHARS_PER_PAGE * pages.length * 0.25) {
      throw new ExtractionError("OCR_REQUIRED", `PDF has no usable text layer (${chars} characters over ${pages.length} pages); OCR is required`);
    }
    return pages;
  } finally {
    await pdf.cleanup?.();
  }
}

const BLOCK_TAGS = new Set(["P", "DIV", "LI", "TR", "H1", "H2", "H3", "H4", "H5", "H6", "BR", "SECTION", "ARTICLE", "TD", "TH", "UL", "OL", "TABLE"]);

function htmlText(el: HTMLElement): string {
  let out = "";
  for (const node of el.childNodes) {
    if (node.nodeType === 3) out += node.rawText;
    else if (node.nodeType === 1) {
      const child = node as HTMLElement;
      const inner = htmlText(child);
      out += BLOCK_TAGS.has(child.tagName) ? `\n${inner}\n` : inner;
    }
  }
  return out;
}

export function htmlToPages(html: string): DocumentPage[] {
  const root = parseHtml(html, { blockTextElements: { script: false, style: false, noscript: false } });
  root.querySelectorAll("script, style, noscript, nav, header, footer, form, iframe").forEach((n) => n.remove());
  const main = root.querySelector("main") ?? root.querySelector("article") ?? root.querySelector("body") ?? root;
  const text = htmlText(main)
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#8217;|&rsquo;/g, "'")
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
  return [{ page: 1, text }];
}

export async function extractPages(format: DocumentFormat, bytes: Uint8Array): Promise<DocumentPage[]> {
  let pages: DocumentPage[];
  switch (format) {
    case "pdf":
      pages = await pdfPages(bytes);
      break;
    case "html":
      pages = htmlToPages(new TextDecoder("utf-8").decode(bytes));
      break;
    case "text": {
      // `=== PAGE n ===` markers keep official page numbers (excerpts); form feeds number sequentially.
      const raw = new TextDecoder("utf-8").decode(bytes);
      const marked = [...raw.matchAll(/^=== PAGE (\d+) ===$/gm)];
      pages = marked.length
        ? marked.map((m, i) => ({ page: Number(m[1]), text: raw.slice(m.index + m[0].length, marked[i + 1]?.index ?? raw.length).trim() }))
        : raw.split("\f").map((text, i) => ({ page: i + 1, text: text.trim() }));
      pages = pages.filter((p) => p.text.length > 0);
      break;
    }
    default:
      throw new ExtractionError("UNSUPPORTED_FORMAT", `Format "${format}" is not supported for objective extraction`);
  }
  if (pages.every((p) => p.text.trim().length === 0)) throw new ExtractionError("EMPTY_DOCUMENT", "Document contains no text");
  return pages;
}
