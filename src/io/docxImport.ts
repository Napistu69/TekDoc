// .docx import: mammoth (BSD-2) for the content, plus our own look inside the file for what
// mammoth leaves behind, so the Fidelity Report tells you exactly what changed.
import mammoth from "mammoth";
import { unzipSync, strFromU8 } from "fflate";
import type { JSONContent } from "@tiptap/core";
import { htmlToDoc } from "./htmlToDoc";
import { assets as defaultStore, type AssetStore } from "../lib/assets";
import { DEFAULT_LAYOUT, PAGE_SIZES, normalizeLayout, twipToMm, type Layout, type PageSize } from "../lib/layout";

export interface FidelityItem { level: "info" | "warn"; label: string; count?: number }
export interface FidelityReport { file: string; items: FidelityItem[]; mammoth: string[] }
export interface DocxImport { content: JSONContent; layout: Layout; report: FidelityReport }

export const STYLE_MAP = [
  "p[style-name='Title'] => p.doc-title:fresh",
  "p[style-name='Subtitle'] => p.doc-subtitle:fresh",
  "p[style-name='Quote'] => blockquote > p:fresh",
  "p[style-name='Intense Quote'] => blockquote > p:fresh",
  "p[style-name='Code'] => pre:separator('\\n')",
  "p[style-name='Source Code'] => pre:separator('\\n')",
  "r[style-name='Strong'] => strong",
  "r[style-name='Emphasis'] => em",
  "u => u",
  "strike => s",
];

const count = (xml: string, re: RegExp) => (xml.match(re) ?? []).length;
const attr = (tag: string, name: string) => { const m = new RegExp("\\b" + name + "=\"([^\"]*)\"").exec(tag); return m ? m[1] : undefined; };

/** Text of a header/footer part with PAGE and NUMPAGES fields turned into {page} and {pages}. */
export function headerFooterText(xml: string): string {
  const paras = xml.split(/<\/w:p>/);
  const lines: string[] = [];
  for (const p of paras) {
    let out = "";
    let inResult = false;
    let instr = "";
    const re = /<w:fldSimple\b[^>]*w:instr="([^"]*)"[^>]*?(\/>|>)|<\/w:fldSimple>|<w:fldChar\b[^>]*w:fldCharType="(begin|separate|end)"[^>]*\/>|<w:instrText[^>]*>([^<]*)<\/w:instrText>|<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>/g;
    let m: RegExpExecArray | null;
    let simpleDepth = 0;
    const field = (code: string) => (/\bNUMPAGES\b|\bSECTIONPAGES\b/i.test(code) ? "{pages}" : /\bPAGE\b/i.test(code) ? "{page}" : "");
    while ((m = re.exec(p))) {
      if (m[1] !== undefined) { out += field(m[1]); if (m[2] === ">") simpleDepth++; continue; }
      if (m[0] === "</w:fldSimple>") { simpleDepth = Math.max(0, simpleDepth - 1); continue; }
      if (m[3] === "begin") { instr = ""; continue; }
      if (m[3] === "separate") { out += field(instr); inResult = true; continue; }
      if (m[3] === "end") { if (!inResult) out += field(instr); inResult = false; instr = ""; continue; }
      if (m[4] !== undefined) { instr += m[4]; continue; }
      if (m[0] === "<w:tab/>") { if (!inResult && !simpleDepth) out += "  "; continue; }
      if (m[5] !== undefined && !inResult && !simpleDepth) out += decodeXml(m[5]);
    }
    if (out.trim()) lines.push(out.trim());
  }
  return lines.join(" ").replace(/\s+/g, " ").trim();
}

function decodeXml(s: string): string {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

/** Page size, orientation, margins, header and footer from the document's last section. */
export function pageSetupFromDocx(files: Record<string, Uint8Array>, items: FidelityItem[]): Layout {
  const xml = files["word/document.xml"] ? strFromU8(files["word/document.xml"]) : "";
  const sects = xml.match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g) ?? [];
  const sect = sects[sects.length - 1] ?? "";
  const layout: Layout = structuredClone(DEFAULT_LAYOUT);
  layout.footer = "";
  const pgSz = /<w:pgSz\b[^>]*\/>/.exec(sect)?.[0];
  if (pgSz) {
    const w = Number(attr(pgSz, "w:w")), h = Number(attr(pgSz, "w:h"));
    if (w > 0 && h > 0) {
      const short = Math.min(w, h), long = Math.max(w, h);
      let best: PageSize = "letter";
      let bestD = Infinity;
      for (const [k, s] of Object.entries(PAGE_SIZES) as [PageSize, { w: number; h: number }][]) {
        const d = Math.abs(twipToMm(short) - s.w) + Math.abs(twipToMm(long) - s.h);
        if (d < bestD) { bestD = d; best = k; }
      }
      layout.pageSize = best;
      layout.orientation = attr(pgSz, "w:orient") === "landscape" || w > h ? "landscape" : "portrait";
      if (bestD > 4) items.push({ level: "warn", label: "Page size " + twipToMm(short) + " × " + twipToMm(long) + " mm isn't one TekDoc offers yet; using the closest, " + PAGE_SIZES[best].label + "." });
    }
  }
  const pgMar = /<w:pgMar\b[^>]*\/>/.exec(sect)?.[0];
  if (pgMar) {
    const g = (n: string) => { const v = Number(attr(pgMar, n)); return Number.isFinite(v) ? twipToMm(Math.abs(v)) : undefined; };
    layout.margins = { top: g("w:top") ?? layout.margins.top, right: g("w:right") ?? layout.margins.right, bottom: g("w:bottom") ?? layout.margins.bottom, left: g("w:left") ?? layout.margins.left };
  }
  const rels = files["word/_rels/document.xml.rels"] ? strFromU8(files["word/_rels/document.xml.rels"]) : "";
  const target = (id: string) => { const m = new RegExp('<Relationship\\b[^>]*Id="' + id + '"[^>]*>').exec(rels); const t = m ? attr(m[0], "Target") : undefined; return t ? "word/" + t.replace(/^\/?word\//, "").replace(/^\.\//, "") : undefined; };
  const refs = (kind: "header" | "footer") => (sect.match(new RegExp("<w:" + kind + "Reference\\b[^>]*/>", "g")) ?? []).map((t) => ({ type: attr(t, "w:type") ?? "default", id: attr(t, "r:id") ?? "" }));
  for (const kind of ["header", "footer"] as const) {
    const list = refs(kind);
    const def = list.find((r) => r.type === "default");
    if (def) {
      const path = target(def.id);
      const text = path && files[path] ? headerFooterText(strFromU8(files[path])) : "";
      if (text) { layout[kind] = text.slice(0, 500); items.push({ level: "info", label: (kind === "header" ? "Header" : "Footer") + " kept as plain text: \u201C" + text.slice(0, 80) + "\u201D" }); }
    }
    if (list.some((r) => r.type !== "default")) items.push({ level: "warn", label: "Different first-page or even-page " + kind + "s were not kept (one " + kind + " for every page in TekDoc 0.1)." });
  }
  if (sects.length > 1) items.push({ level: "warn", label: "The document has " + sects.length + " sections; TekDoc 0.1 uses the last section's page setup for the whole document.", count: sects.length });
  return normalizeLayout(layout);
}

/** What mammoth doesn't carry over, found by looking at the .docx parts directly. */
export function scanDocx(files: Record<string, Uint8Array>): FidelityItem[] {
  const items: FidelityItem[] = [];
  const doc = files["word/document.xml"] ? strFromU8(files["word/document.xml"]) : "";
  const add = (level: FidelityItem["level"], n: number, label: string) => { if (n > 0) items.push({ level, label, count: n }); };
  const footnotes = files["word/footnotes.xml"] ? count(strFromU8(files["word/footnotes.xml"]), /<w:footnote\b(?![^>]*w:type="(?:separator|continuationSeparator|continuationNotice)")/g) : 0;
  const endnotes = files["word/endnotes.xml"] ? count(strFromU8(files["word/endnotes.xml"]), /<w:endnote\b(?![^>]*w:type="(?:separator|continuationSeparator|continuationNotice)")/g) : 0;
  add("warn", footnotes + endnotes, "Footnotes and endnotes were moved to a numbered list at the end of the document.");
  const comments = files["word/comments.xml"] ? count(strFromU8(files["word/comments.xml"]), /<w:comment\b/g) : 0;
  add("warn", comments, "Comments were not imported (comments arrive in TekDoc 0.2).");
  add("warn", count(doc, /<w:ins\b/g) + count(doc, /<w:del\b/g), "Tracked changes were accepted: insertions kept, deletions removed.");
  add("warn", count(doc, /<w:txbxContent\b/g), "Text boxes and shapes may be missing or out of place.");
  add("warn", count(doc, /<m:oMath\b/g), "Equations were left out.");
  add("warn", count(doc, /<c:chart\b/g) + Object.keys(files).filter((f) => /^word\/charts\/chart\d+\.xml$/.test(f)).length, "Charts were left out.");
  add("warn", count(doc, /<dgm:relIds\b/g), "SmartArt diagrams were left out.");
  add("warn", count(doc, /<w:object\b/g), "Embedded objects (OLE) were left out.");
  add("warn", count(doc, /<w:cols\b[^>]*w:num="([2-9]|\d\d)"/g), "Multi-column layout was turned into a single column.");
  add("warn", count(doc, /instr[^>]*>\s*TOC\b|w:instr="\s*TOC\b/g), "The table of contents was turned into plain text (a live TOC arrives in TekDoc 0.2).");
  add("warn", count(doc, /<w:color\b(?![^>]*w:val="auto")/g), "Text colours were not imported (the text uses TekDoc's style colours).");
  add("warn", count(doc, /<w:highlight\b|<w:shd\b[^>]*w:fill="(?!auto|FFFFFF)[0-9A-Fa-f]{6}"/g), "Highlights and shading were not imported.");
  add("warn", count(doc, /<w:rFonts\b/g), "Direct font choices were replaced by TekDoc's style fonts.");
  add("warn", count(doc, /<w:sz\b/g), "Direct font sizes were replaced by TekDoc's style sizes.");
  add("warn", count(doc, /<w:jc\b[^>]*w:val="(center|right|end|both|distribute)"/g), "Paragraph alignment (centred, right or justified) was reset to left.");
  return items;
}

/** Import a .docx. Images become bundle assets; the report lists everything that changed. */
export async function importDocx(bytes: Uint8Array, fileName: string, store: AssetStore = defaultStore): Promise<DocxImport> {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(bytes); } catch { throw new Error(fileName + " is not a valid .docx file (it isn't a zip package)."); }
  if (!files["word/document.xml"]) throw new Error(fileName + " is not a Word document (word/document.xml is missing).");
  const items: FidelityItem[] = [];
  const layout = pageSetupFromDocx(files, items);
  items.push(...scanDocx(files));
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const result = await mammoth.convertToHtml({ arrayBuffer: ab, buffer: ab } as { arrayBuffer: ArrayBuffer }, { styleMap: STYLE_MAP, includeDefaultStyleMap: true });
  const mammothMsgs = [...new Set(result.messages.map((m) => m.message))];
  const grouped = new Map<string, number>();
  for (const m of result.messages) {
    const key = m.message.replace(/^Unrecognised (paragraph|run) style: '([^']*)'.*$/, "Unrecognised $1 style \u201C$2\u201D was treated as normal text.");
    grouped.set(key, (grouped.get(key) ?? 0) + 1);
  }
  for (const [label, n] of grouped) items.push({ level: m2level(label), label, count: n });
  const content = htmlToDoc(result.value, store);
  return { content, layout, report: { file: fileName, items, mammoth: mammothMsgs } };
}

function m2level(label: string): FidelityItem["level"] {
  return /treated as normal text/.test(label) ? "info" : "warn";
}

export function reportSummary(r: FidelityReport): string {
  const warns = r.items.filter((i) => i.level === "warn").length;
  if (!r.items.length) return "Imported " + r.file + " with nothing lost.";
  return "Imported " + r.file + ": " + (warns ? warns + " thing" + (warns === 1 ? "" : "s") + " changed" : "all content kept") + ". See the Fidelity Report.";
}
