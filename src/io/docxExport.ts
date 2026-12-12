// .docx export with the "docx" library (MIT). Styles, headings, lists, tables (header rows and
// merged cells), images, links, page breaks, header/footer with page numbers and page setup.
import {
  AlignmentType, BorderStyle, Document, ExternalHyperlink, Footer, Header, HeadingLevel, ImageRun, LevelFormat, Packer,
  PageBreak, PageNumber, PageOrientation, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType,
} from "docx";
import type { JSONContent } from "@tiptap/core";
import type { DocModel } from "../lib/bundle";
import { assets as defaultStore, imageSize, type AssetStore } from "../lib/assets";
import { PAGE_SIZES, mmToTwip, pageBox, type Layout } from "../lib/layout";
import type { DocStyles, TextStyleDef } from "../lib/styles";

type Run = TextRun | ImageRun | ExternalHyperlink;
type Block = Paragraph | Table;
type Align = (typeof AlignmentType)[keyof typeof AlignmentType];

const ALIGN: Record<string, Align> = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED };
const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];

/** "#E5573B", "rgb(229, 87, 59)" or "red" -> "E5573B" (Word wants bare hex). */
export function hexColor(c: unknown): string | undefined {
  if (typeof c !== "string") return undefined;
  const s = c.trim();
  let m = /^#?([0-9a-f]{6})$/i.exec(s);
  if (m) return m[1].toUpperCase();
  m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(s);
  if (m) return (m[1] + m[1] + m[2] + m[2] + m[3] + m[3]).toUpperCase();
  m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(s);
  if (m) return [m[1], m[2], m[3]].map((v) => Math.min(255, Number(v)).toString(16).padStart(2, "0")).join("").toUpperCase();
  const named: Record<string, string> = { black: "000000", white: "FFFFFF", red: "FF0000", green: "008000", blue: "0000FF", yellow: "FFFF00", orange: "FFA500", purple: "800080", gray: "808080", grey: "808080" };
  return named[s.toLowerCase()];
}

/** "12pt", "16px" or "1.5em" -> half-points (Word's unit for font size). */
export function halfPoints(size: unknown, basePt = 11): number | undefined {
  if (typeof size !== "string" && typeof size !== "number") return undefined;
  const m = /^([\d.]+)\s*(pt|px|em|rem)?$/i.exec(String(size).trim());
  if (!m) return undefined;
  const v = Number(m[1]);
  const unit = (m[2] ?? "pt").toLowerCase();
  const pt = unit === "px" ? v * 0.75 : unit === "em" || unit === "rem" ? v * basePt : v;
  return pt > 0 && pt < 1000 ? Math.round(pt * 2) : undefined;
}

function firstFont(f: unknown): string | undefined {
  if (typeof f !== "string" || !f.trim()) return undefined;
  return f.split(",")[0].trim().replace(/^["']|["']$/g, "") || undefined;
}

/** A header/footer template with {page} and {pages} as live Word fields. */
export function templateRuns(t: string): TextRun[] {
  const children: (string | (typeof PageNumber)[keyof typeof PageNumber])[] = [];
  const re = /\{(page|pages)\}/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    if (m.index > last) children.push(t.slice(last, m.index));
    children.push(m[1] === "page" ? PageNumber.CURRENT : PageNumber.TOTAL_PAGES);
    last = m.index + m[0].length;
  }
  if (last < t.length) children.push(t.slice(last));
  return children.length ? [new TextRun({ children, size: 18, color: "555555" })] : [];
}

function styleRun(d: TextStyleDef) {
  return { font: d.font, size: Math.round(d.sizePt * 2), bold: !!d.bold, italics: !!d.italic, color: d.color.replace("#", "").toUpperCase() };
}
function styleParagraph(d: TextStyleDef) {
  return { spacing: { before: Math.round(d.spaceBeforePt * 20), after: Math.round(d.spaceAfterPt * 20) } };
}

class Converter {
  warnings: string[] = [];
  private listInstance = 0;
  constructor(private store: AssetStore, private layout: Layout, private styles: DocStyles) {}

  runs(nodes: JSONContent[] | undefined): Run[] {
    const out: Run[] = [];
    let link: { href: string; runs: TextRun[] } | null = null;
    const flush = () => { if (link) { out.push(new ExternalHyperlink({ link: link.href, children: link.runs })); link = null; } };
    for (const n of nodes ?? []) {
      if (n.type === "hardBreak") { flush(); out.push(new TextRun({ break: 1 })); continue; }
      if (n.type === "image") { flush(); const img = this.image(n); if (img) out.push(img); continue; }
      if (n.type !== "text" || !n.text) continue;
      const marks = n.marks ?? [];
      const has = (t: string) => marks.some((m) => m.type === t);
      const ts = marks.find((m) => m.type === "textStyle")?.attrs ?? {};
      const hl = marks.find((m) => m.type === "highlight");
      const href = marks.find((m) => m.type === "link")?.attrs?.href as string | undefined;
      const code = has("code");
      const color = hexColor(ts.color) ?? (href ? "1A5FB4" : undefined);
      const fill = hl ? hexColor(hl.attrs?.color) ?? "FFF59D" : hexColor(ts.backgroundColor);
      const run = new TextRun({
        text: n.text,
        bold: has("bold") || undefined,
        italics: has("italic") || undefined,
        underline: has("underline") || href ? {} : undefined,
        strike: has("strike") || undefined,
        color,
        shading: fill ? { type: ShadingType.CLEAR, fill, color: "auto" } : undefined,
        font: code ? "Consolas" : firstFont(ts.fontFamily),
        size: halfPoints(ts.fontSize, this.styles.styles.body.sizePt),
      });
      if (href && /^(https?:|mailto:)/i.test(href)) {
        if (!link || link.href !== href) { flush(); link = { href, runs: [] }; }
        link.runs.push(run);
      } else {
        flush();
        out.push(run);
      }
    }
    flush();
    return out;
  }

  image(n: JSONContent): ImageRun | null {
    const ref = String(n.attrs?.src ?? "");
    const a = this.store.get(ref);
    if (!a) { this.warnings.push("An image was missing and was left out (" + ref + ")."); return null; }
    const type = a.mime === "image/png" ? "png" : a.mime === "image/jpeg" ? "jpg" : a.mime === "image/gif" ? "gif" : a.mime === "image/bmp" ? "bmp" : null;
    if (!type) { this.warnings.push("Word can't show " + a.mime.replace("image/", "").toUpperCase() + " images; one was left out. Convert it to PNG or JPEG first."); return null; }
    const size = imageSize(a.bytes) ?? { width: 400, height: 300 };
    const maxW = pageBox(this.layout).contentWidth;
    const pct = /^(\d{1,3})%$/.exec(String(n.attrs?.width ?? ""));
    let w = pct ? (maxW * Math.min(100, Number(pct[1]))) / 100 : Math.min(size.width, maxW);
    w = Math.max(8, Math.round(w));
    const h = Math.max(8, Math.round((w * size.height) / Math.max(1, size.width)));
    const alt = String(n.attrs?.alt ?? "");
    return new ImageRun({ type, data: a.bytes, transformation: { width: w, height: h }, altText: { name: alt || "Image", description: alt, title: String(n.attrs?.title ?? alt) } });
  }

  align(n: JSONContent): Align | undefined {
    return ALIGN[String(n.attrs?.textAlign ?? "")];
  }

  blocks(nodes: JSONContent[] | undefined, ctx: { level?: number; quote?: boolean } = {}): Block[] {
    const out: Block[] = [];
    for (const n of nodes ?? []) out.push(...this.block(n, ctx));
    return out;
  }

  block(n: JSONContent, ctx: { level?: number; quote?: boolean }): Block[] {
    const indent = ctx.quote ? { left: 567 } : undefined;
    switch (n.type) {
      case "paragraph": return [new Paragraph({ children: this.runs(n.content), alignment: this.align(n), style: ctx.quote ? "Quote" : undefined, indent })];
      case "title": return [new Paragraph({ children: this.runs(n.content), heading: HeadingLevel.TITLE, alignment: this.align(n) })];
      case "subtitle": return [new Paragraph({ children: this.runs(n.content), style: "Subtitle", alignment: this.align(n) })];
      case "heading": return [new Paragraph({ children: this.runs(n.content), heading: HEADINGS[Math.min(6, Math.max(1, Number(n.attrs?.level) || 1)) - 1], alignment: this.align(n) })];
      case "blockquote": return this.blocks(n.content, { ...ctx, quote: true });
      case "codeBlock": {
        const lines = (n.content ?? []).map((c) => c.text ?? "").join("").split("\n");
        return [new Paragraph({ style: "Code", children: lines.map((l, i) => new TextRun({ text: l, break: i > 0 ? 1 : undefined })) })];
      }
      case "horizontalRule": return [new Paragraph({ children: [], border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "999999", space: 1 } } })];
      case "pageBreak": return [new Paragraph({ children: [new PageBreak()] })];
      case "image": { const img = this.image(n); return img ? [new Paragraph({ children: [img], alignment: AlignmentType.CENTER })] : []; }
      case "bulletList":
      case "orderedList":
      case "taskList": return this.list(n, ctx.level ?? 0);
      case "table": return [this.table(n)];
      default: return n.content ? this.blocks(n.content, ctx) : [];
    }
  }

  list(n: JSONContent, level: number): Block[] {
    const out: Block[] = [];
    const instance = ++this.listInstance;
    const reference = n.type === "orderedList" ? "tk-number" : "tk-bullet";
    for (const li of n.content ?? []) {
      let first = true;
      for (const child of li.content ?? []) {
        if (child.type === "bulletList" || child.type === "orderedList" || child.type === "taskList") { out.push(...this.list(child, Math.min(8, level + 1))); continue; }
        if (first && (child.type === "paragraph" || child.type === "heading")) {
          const runs = this.runs(child.content);
          if (n.type === "taskList") {
            out.push(new Paragraph({ children: [new TextRun({ text: li.attrs?.checked ? "\u2612 " : "\u2610 " }), ...runs], indent: { left: 360 + level * 360, hanging: 360 } }));
          } else {
            out.push(new Paragraph({ children: runs, numbering: { reference, level, instance: reference === "tk-number" ? instance : undefined } }));
          }
          first = false;
          continue;
        }
        for (const b of this.block(child, { level })) out.push(b);
      }
    }
    return out;
  }

  table(n: JSONContent): Table {
    const rows = n.content ?? [];
    const cols = Math.max(1, ...rows.map((r) => (r.content ?? []).reduce((a, c) => a + (Number(c.attrs?.colspan) || 1), 0)));
    const width = Math.round(pageBox(this.layout).contentWidth * 15);
    return new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      columnWidths: Array(cols).fill(Math.floor(width / cols)),
      rows: rows.map((r, ri) => {
        const cells = r.content ?? [];
        const header = ri === 0 && cells.length > 0 && cells.every((c) => c.type === "tableHeader");
        return new TableRow({
          tableHeader: header || undefined,
          children: cells.map((c) => {
            const content = this.blocks(c.content);
            const isHead = c.type === "tableHeader";
            return new TableCell({
              children: content.length ? content : [new Paragraph({ children: [] })],
              columnSpan: (Number(c.attrs?.colspan) || 1) > 1 ? Number(c.attrs?.colspan) : undefined,
              rowSpan: (Number(c.attrs?.rowspan) || 1) > 1 ? Number(c.attrs?.rowspan) : undefined,
              shading: isHead ? { type: ShadingType.CLEAR, fill: "F2F2F2", color: "auto" } : hexColor(c.attrs?.backgroundColor) ? { type: ShadingType.CLEAR, fill: hexColor(c.attrs?.backgroundColor)!, color: "auto" } : undefined,
            });
          }),
        });
      }),
    });
  }
}

function numberingLevels(kind: "bullet" | "number") {
  const bullets = ["\u2022", "\u25E6", "\u25AA"];
  const formats = [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN];
  return Array.from({ length: 9 }, (_, level) => ({
    level,
    format: kind === "bullet" ? LevelFormat.BULLET : formats[level % 3],
    text: kind === "bullet" ? bullets[level % 3] : "%" + (level + 1) + ".",
    alignment: AlignmentType.LEFT,
    style: { paragraph: { indent: { left: 720 + level * 360, hanging: 360 } } },
  }));
}

export interface DocxResult { bytes: Uint8Array; warnings: string[] }

export async function docToDocx(model: DocModel, store: AssetStore = defaultStore): Promise<DocxResult> {
  const { layout, styles } = model;
  const conv = new Converter(store, layout, styles);
  const children = conv.blocks(model.content.content);
  if (!children.length) children.push(new Paragraph({ children: [] }));
  const st = styles.styles;
  const size = PAGE_SIZES[layout.pageSize];
  const header = templateRuns(layout.header);
  const footer = templateRuns(layout.footer);
  const doc = new Document({
    creator: "",
    lastModifiedBy: "",
    title: model.manifest.title || "",
    description: "",
    styles: {
      default: {
        document: { run: { font: st.body.font, size: Math.round(st.body.sizePt * 2), color: st.body.color.replace("#", "").toUpperCase() }, paragraph: styleParagraph(st.body) },
        title: { run: styleRun(st.title), paragraph: styleParagraph(st.title) },
        heading1: { run: styleRun(st.h1), paragraph: styleParagraph(st.h1) },
        heading2: { run: styleRun(st.h2), paragraph: styleParagraph(st.h2) },
        heading3: { run: styleRun(st.h3), paragraph: styleParagraph(st.h3) },
        heading4: { run: styleRun(st.h4), paragraph: styleParagraph(st.h4) },
        heading5: { run: styleRun(st.h5), paragraph: styleParagraph(st.h5) },
        heading6: { run: styleRun(st.h6), paragraph: styleParagraph(st.h6) },
      },
      paragraphStyles: [
        { id: "Subtitle", name: "Subtitle", basedOn: "Normal", next: "Normal", quickFormat: true, run: styleRun(st.subtitle), paragraph: styleParagraph(st.subtitle) },
        { id: "Quote", name: "Quote", basedOn: "Normal", next: "Normal", quickFormat: true, run: styleRun(st.quote), paragraph: { ...styleParagraph(st.quote), indent: { left: 567 } } },
        { id: "Code", name: "Code", basedOn: "Normal", next: "Normal", quickFormat: true, run: styleRun(st.code), paragraph: { ...styleParagraph(st.code), shading: { type: ShadingType.CLEAR, fill: "F5F5F5", color: "auto" } } },
      ],
    },
    numbering: { config: [{ reference: "tk-bullet", levels: numberingLevels("bullet") }, { reference: "tk-number", levels: numberingLevels("number") }] },
    sections: [{
      properties: {
        page: {
          size: { width: mmToTwip(size.w), height: mmToTwip(size.h), orientation: layout.orientation === "landscape" ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT },
          margin: { top: mmToTwip(layout.margins.top), right: mmToTwip(layout.margins.right), bottom: mmToTwip(layout.margins.bottom), left: mmToTwip(layout.margins.left), header: 708, footer: 708 },
        },
      },
      headers: header.length ? { default: new Header({ children: [new Paragraph({ children: header, alignment: AlignmentType.CENTER })] }) } : undefined,
      footers: footer.length ? { default: new Footer({ children: [new Paragraph({ children: footer, alignment: AlignmentType.CENTER })] }) } : undefined,
      children,
    }],
  });
  const buf = await Packer.toArrayBuffer(doc);
  return { bytes: new Uint8Array(buf), warnings: conv.warnings };
}
