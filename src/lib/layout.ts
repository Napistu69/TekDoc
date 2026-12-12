// Page setup, page geometry and the pagination maths used by Paged view, print and export.
export type PageSize = "letter" | "a4" | "legal" | "a5";
export type Orientation = "portrait" | "landscape";
export type ViewMode = "pageless" | "paged";
export interface Margins { top: number; right: number; bottom: number; left: number }
export interface Layout {
  pageSize: PageSize;
  orientation: Orientation;
  /** Millimetres. */
  margins: Margins;
  header: string;
  footer: string;
  viewMode: ViewMode;
}

export const PAGE_SIZES: Record<PageSize, { label: string; w: number; h: number }> = {
  letter: { label: "Letter (8.5 × 11 in)", w: 215.9, h: 279.4 },
  a4: { label: "A4 (210 × 297 mm)", w: 210, h: 297 },
  legal: { label: "Legal (8.5 × 14 in)", w: 215.9, h: 355.6 },
  a5: { label: "A5 (148 × 210 mm)", w: 148, h: 210 },
};

export const DEFAULT_LAYOUT: Layout = {
  pageSize: "letter",
  orientation: "portrait",
  margins: { top: 25.4, right: 25.4, bottom: 25.4, left: 25.4 },
  header: "",
  footer: "Page {page} of {pages}",
  viewMode: "pageless",
};

export const MM_PER_IN = 25.4;
export const PX_PER_IN = 96;
export const mmToPx = (mm: number) => (mm / MM_PER_IN) * PX_PER_IN;
export const mmToIn = (mm: number) => mm / MM_PER_IN;
/** Word measures in twentieths of a point (1440 per inch). */
export const mmToTwip = (mm: number) => Math.round((mm / MM_PER_IN) * 1440);
export const twipToMm = (tw: number) => Math.round((tw / 1440) * MM_PER_IN * 10) / 10;

function clampNum(v: unknown, lo: number, hi: number, dflt: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n * 10) / 10)) : dflt;
}

/** Fill in defaults and clamp anything odd (old or hand-edited files). */
export function normalizeLayout(raw: unknown): Layout {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Layout> & { margins?: Partial<Margins> };
  const size = (Object.keys(PAGE_SIZES) as PageSize[]).includes(r.pageSize as PageSize) ? (r.pageSize as PageSize) : DEFAULT_LAYOUT.pageSize;
  const m: Partial<Margins> = r.margins ?? {};
  return {
    pageSize: size,
    orientation: r.orientation === "landscape" ? "landscape" : "portrait",
    margins: {
      top: clampNum(m.top, 0, 100, DEFAULT_LAYOUT.margins.top),
      right: clampNum(m.right, 0, 100, DEFAULT_LAYOUT.margins.right),
      bottom: clampNum(m.bottom, 0, 100, DEFAULT_LAYOUT.margins.bottom),
      left: clampNum(m.left, 0, 100, DEFAULT_LAYOUT.margins.left),
    },
    header: typeof r.header === "string" ? r.header.slice(0, 500) : DEFAULT_LAYOUT.header,
    footer: typeof r.footer === "string" ? r.footer.slice(0, 500) : DEFAULT_LAYOUT.footer,
    viewMode: r.viewMode === "paged" ? "paged" : "pageless",
  };
}

/** Page size in mm after orientation. */
export function pageMm(l: Layout): { w: number; h: number } {
  const s = PAGE_SIZES[l.pageSize];
  return l.orientation === "landscape" ? { w: s.h, h: s.w } : { w: s.w, h: s.h };
}

export interface PageBox { width: number; height: number; contentWidth: number; contentHeight: number; top: number; right: number; bottom: number; left: number }
/** Page geometry in CSS pixels (96 per inch). */
export function pageBox(l: Layout): PageBox {
  const { w, h } = pageMm(l);
  const m = l.margins;
  const box = { width: mmToPx(w), height: mmToPx(h), top: mmToPx(m.top), right: mmToPx(m.right), bottom: mmToPx(m.bottom), left: mmToPx(m.left) };
  return { ...box, contentWidth: box.width - box.left - box.right, contentHeight: box.height - box.top - box.bottom };
}

/** Margins leave at least 1 inch of writing space each way? */
export function layoutProblems(l: Layout): string[] {
  const { w, h } = pageMm(l);
  const out: string[] = [];
  if (w - l.margins.left - l.margins.right < MM_PER_IN) out.push("Left and right margins leave less than 1 inch to write in.");
  if (h - l.margins.top - l.margins.bottom < MM_PER_IN) out.push("Top and bottom margins leave less than 1 inch to write in.");
  return out;
}

/** "{page}" and "{pages}" filled in for one page. */
export function fillTemplate(t: string, page: number, pages: number): string {
  return t.replace(/\{page\}/g, String(page)).replace(/\{pages\}/g, String(pages));
}

export interface Block { height: number; breakAfter?: boolean }
export interface Pagination {
  /** Page (1-based) each block starts on. */
  pageOf: number[];
  /** Index of each block that begins a new page (never 0), with the free space left on the page before it. */
  breaks: { before: number; remaining: number }[];
  pages: number;
  /** Height used on the last page. */
  lastUsed: number;
}

/**
 * Greedy pagination over top-level blocks. A block that does not fit in what is left of a page
 * moves whole to the next page. A block taller than a whole page starts a page and overflows it
 * (shown as is; print splits it naturally). breakAfter forces a new page after that block.
 */
export function paginate(blocks: Block[], contentHeight: number): Pagination {
  const pageOf: number[] = [];
  const breaks: { before: number; remaining: number }[] = [];
  let page = 1;
  let y = 0;
  let forceNext = false;
  blocks.forEach((b, i) => {
    const h = Math.max(0, b.height);
    if (i > 0 && (forceNext || (y > 0 && y + h > contentHeight + 0.5))) {
      breaks.push({ before: i, remaining: Math.max(0, contentHeight - y) });
      page += 1;
      y = 0;
    }
    pageOf.push(page);
    y += h;
    forceNext = !!b.breakAfter;
  });
  if (forceNext && blocks.length > 0) {
    breaks.push({ before: blocks.length, remaining: Math.max(0, contentHeight - y) });
    page += 1;
    y = 0;
  }
  const lastUsed = y;
  return { pageOf, breaks, pages: page, lastUsed };
}

/** A header/footer template as a CSS content value: "Page " counter(page) " of " counter(pages). */
export function cssContent(t: string): string {
  if (!t) return '""';
  const parts: string[] = [];
  const re = /\{(page|pages)\}/g;
  let last = 0;
  let m: RegExpExecArray | null;
  const q = (s: string) => '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, "\\A ") + '"';
  while ((m = re.exec(t))) {
    if (m.index > last) parts.push(q(t.slice(last, m.index)));
    parts.push("counter(" + m[1] + ")");
    last = m.index + m[0].length;
  }
  if (last < t.length) parts.push(q(t.slice(last)));
  return parts.join(" ");
}

/** The print stylesheet: exact page size and margins, our own header/footer, no UI. */
export function printCss(l: Layout): string {
  const { w, h } = pageMm(l);
  const m = l.margins;
  const box = (name: string, t: string) => (t ? "  @" + name + " { content: " + cssContent(t) + "; font: 9pt/1.2 Calibri, Carlito, 'Segoe UI', sans-serif; color: #555; }\n" : "");
  return (
    "@page {\n  size: " + w + "mm " + h + "mm;\n  margin: " + m.top + "mm " + m.right + "mm " + m.bottom + "mm " + m.left + "mm;\n" +
    box("top-center", l.header) + box("bottom-center", l.footer) +
    "}\n"
  );
}
