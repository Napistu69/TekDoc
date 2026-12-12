// Named document styles (styles.json). v0.1 ships one fixed set; v0.2 adds a style editor.
export interface TextStyleDef { font: string; sizePt: number; bold?: boolean; italic?: boolean; color: string; spaceBeforePt: number; spaceAfterPt: number }
export type StyleName = "body" | "title" | "subtitle" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "quote" | "code";
export interface DocStyles { version: 1; styles: Record<StyleName, TextStyleDef> }

const SERIF = "Georgia";
const SANS = "Calibri";
export const DEFAULT_STYLES: DocStyles = {
  version: 1,
  styles: {
    body: { font: SANS, sizePt: 11, color: "#1f1f1f", spaceBeforePt: 0, spaceAfterPt: 8 },
    title: { font: SERIF, sizePt: 28, bold: true, color: "#1f1f1f", spaceBeforePt: 0, spaceAfterPt: 6 },
    subtitle: { font: SANS, sizePt: 15, color: "#5f5f5f", spaceBeforePt: 0, spaceAfterPt: 14 },
    h1: { font: SERIF, sizePt: 20, bold: true, color: "#1f1f1f", spaceBeforePt: 18, spaceAfterPt: 6 },
    h2: { font: SERIF, sizePt: 16, bold: true, color: "#1f1f1f", spaceBeforePt: 16, spaceAfterPt: 6 },
    h3: { font: SANS, sizePt: 14, bold: true, color: "#2b2b2b", spaceBeforePt: 14, spaceAfterPt: 4 },
    h4: { font: SANS, sizePt: 12, bold: true, color: "#2b2b2b", spaceBeforePt: 12, spaceAfterPt: 4 },
    h5: { font: SANS, sizePt: 11, bold: true, color: "#3b3b3b", spaceBeforePt: 10, spaceAfterPt: 4 },
    h6: { font: SANS, sizePt: 11, bold: true, italic: true, color: "#555555", spaceBeforePt: 10, spaceAfterPt: 4 },
    quote: { font: SERIF, sizePt: 12, italic: true, color: "#444444", spaceBeforePt: 6, spaceAfterPt: 10 },
    code: { font: "Consolas", sizePt: 10, color: "#1f1f1f", spaceBeforePt: 4, spaceAfterPt: 10 },
  },
};

export function normalizeStyles(raw: unknown): DocStyles {
  const out: DocStyles = structuredClone(DEFAULT_STYLES);
  const r = raw && typeof raw === "object" ? (raw as { styles?: Record<string, Partial<TextStyleDef>> }).styles : undefined;
  if (r && typeof r === "object") {
    for (const k of Object.keys(out.styles) as StyleName[]) {
      const s = r[k];
      if (!s || typeof s !== "object") continue;
      const d = out.styles[k];
      if (typeof s.font === "string" && s.font.trim()) d.font = s.font.trim().slice(0, 80);
      if (Number.isFinite(Number(s.sizePt))) d.sizePt = Math.min(96, Math.max(6, Number(s.sizePt)));
      if (typeof s.color === "string" && /^#[0-9a-f]{6}$/i.test(s.color)) d.color = s.color.toLowerCase();
      if (typeof s.bold === "boolean") d.bold = s.bold;
      if (typeof s.italic === "boolean") d.italic = s.italic;
      if (Number.isFinite(Number(s.spaceBeforePt))) d.spaceBeforePt = Math.min(72, Math.max(0, Number(s.spaceBeforePt)));
      if (Number.isFinite(Number(s.spaceAfterPt))) d.spaceAfterPt = Math.min(72, Math.max(0, Number(s.spaceAfterPt)));
    }
  }
  return out;
}

export function fontStackFor(font: string): string {
  const f = font.replace(/"/g, "");
  if (/consolas|courier|mono|code/i.test(f)) return '"' + f + '", "Cascadia Mono", "Liberation Mono", "DejaVu Sans Mono", monospace';
  if (/georgia|times|serif|cambria|garamond|caladea/i.test(f)) return '"' + f + '", Cambria, Caladea, "Liberation Serif", "DejaVu Serif", serif';
  return '"' + f + '", Carlito, "Segoe UI", "Liberation Sans", "DejaVu Sans", sans-serif';
}

/** CSS for the page content from styles.json, scoped under a selector. */
export function stylesCss(s: DocStyles, scope: string): string {
  const rule = (sel: string, d: TextStyleDef) =>
    sel.split(",").map((x) => scope + " " + x.trim()).join(", ") +
    " { font-family: " + fontStackFor(d.font) + "; font-size: " + d.sizePt + "pt; color: " + d.color + "; font-weight: " + (d.bold ? 700 : 400) +
    "; font-style: " + (d.italic ? "italic" : "normal") + "; padding-top: " + d.spaceBeforePt + "pt; margin: 0 0 " + d.spaceAfterPt + "pt; }";
  const st = s.styles;
  return [
    scope + " { font-family: " + fontStackFor(st.body.font) + "; font-size: " + st.body.sizePt + "pt; color: " + st.body.color + "; line-height: 1.45; }",
    rule("p", st.body),
    rule("p.doc-title", st.title),
    rule("p.doc-subtitle", st.subtitle),
    rule("h1", st.h1), rule("h2", st.h2), rule("h3", st.h3), rule("h4", st.h4), rule("h5", st.h5), rule("h6", st.h6),
    rule("blockquote", st.quote),
    scope + " blockquote p { font: inherit; color: inherit; margin: 0 0 4pt; padding: 0; }",
    rule("pre", st.code),
    scope + " pre code { font: inherit; }",
    scope + " li p { margin: 0 0 2pt; padding: 0; }",
    scope + " td p, " + scope + " th p { margin: 0; padding: 0; }",
  ].join("\n");
}
