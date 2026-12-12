// HTML (from Markdown, .docx or paste) into the TekDoc document schema.
import { generateJSON, type JSONContent } from "@tiptap/core";
import { docExtensions } from "../editor/extensions";
import { adoptImages } from "../editor/image";
import { assets as defaultStore, type AssetStore } from "../lib/assets";

/** "rgb(229, 87, 59)" -> "#e5573b"; anything else unchanged. */
export function cssColorToHex(c: unknown): unknown {
  if (typeof c !== "string") return c;
  const m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/i.exec(c.trim());
  if (!m) return c.trim() === "" ? null : c;
  if (m[4] !== undefined && parseFloat(m[4]) === 0) return null;
  return "#" + [m[1], m[2], m[3]].map((v) => Math.min(255, Number(v)).toString(16).padStart(2, "0")).join("");
}

/** Browsers report colours as rgb(); store them as hex like the colour pickers do. */
export function normalizeColors(n: JSONContent): JSONContent {
  if (n.marks) for (const m of n.marks) {
    if (!m.attrs) continue;
    for (const k of ["color", "backgroundColor"]) if (k in m.attrs) m.attrs[k] = cssColorToHex(m.attrs[k]);
  }
  n.content?.forEach(normalizeColors);
  return n;
}

export function htmlToDoc(html: string, store: AssetStore = defaultStore): JSONContent {
  const json = normalizeColors(generateJSON(adoptImages(html, store), docExtensions()) as JSONContent);
  if (!json.content || json.content.length === 0) json.content = [{ type: "paragraph" }];
  return json;
}
