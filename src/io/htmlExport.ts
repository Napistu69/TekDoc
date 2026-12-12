// A standalone .html file: one file, images inlined, print CSS with the page setup.
import { generateHTML, type JSONContent } from "@tiptap/core";
import { docExtensions } from "../editor/extensions";
import type { DocModel } from "../lib/bundle";
import { APP_NAME, APP_VERSION } from "../lib/bundle";
import { assets as defaultStore, type AssetStore, ASSET_RE } from "../lib/assets";
import { printCss } from "../lib/layout";
import { stylesCss } from "../lib/styles";
import { escapeHtml } from "../lib/format";

export const CONTENT_CSS = [
  ".tekdoc img { max-width: 100%; height: auto; display: block; margin: 6pt auto; }",
  ".tekdoc table { border-collapse: collapse; width: 100%; table-layout: fixed; margin: 0 0 10pt; }",
  ".tekdoc td, .tekdoc th { border: 1px solid #bdbdbd; padding: 4pt 6pt; vertical-align: top; overflow-wrap: anywhere; }",
  ".tekdoc th { background: #f2f2f2; font-weight: 700; text-align: left; }",
  ".tekdoc pre { background: #f5f5f5; border-radius: 4px; padding: 8pt 10pt; white-space: pre-wrap; overflow-wrap: anywhere; }",
  ".tekdoc code { font-family: Consolas, 'Cascadia Mono', 'Liberation Mono', monospace; font-size: 0.92em; background: #f2f2f2; padding: 0 2px; border-radius: 3px; }",
  ".tekdoc pre code { background: none; padding: 0; }",
  ".tekdoc blockquote { border-left: 3px solid #d9a441; margin-left: 0; padding-left: 12pt; }",
  ".tekdoc ul[data-type=taskList] { list-style: none; padding-left: 4pt; }",
  ".tekdoc ul[data-type=taskList] li { display: flex; gap: 6pt; align-items: baseline; }",
  ".tekdoc ul[data-type=taskList] li > label { flex: none; }",
  ".tekdoc ul[data-type=taskList] li > div { flex: 1; }",
  ".tekdoc a { color: #1a5fb4; }",
  ".tekdoc mark { padding: 0 1px; }",
  ".tekdoc hr { border: 0; border-top: 1px solid #bbb; margin: 12pt 0; }",
  ".tekdoc .page-break { break-after: page; height: 0; border-top: 1px dashed #bbb; margin: 12pt 0; }",
  "@media print { .tekdoc .page-break { border: 0; margin: 0; } .tekdoc tr, .tekdoc img, .tekdoc pre { break-inside: avoid; } .tekdoc h1, .tekdoc h2, .tekdoc h3, .tekdoc h4, .tekdoc h5, .tekdoc h6 { break-after: avoid; } }",
].join("\n");

/** Body HTML of a document, with image references swapped by a function. */
export function docBodyHtml(content: JSONContent, src: (ref: string) => string): string {
  const html = generateHTML(content, docExtensions());
  return html.replace(/(<img\b[^>]*?\bsrc=")([^"]+)(")/g, (_m, a: string, ref: string, b: string) => a + (ASSET_RE.test(ref) ? src(ref) : "") + b);
}

export function docToHtml(model: DocModel, store: AssetStore = defaultStore): string {
  const body = docBodyHtml(model.content, (ref) => store.dataUrl(ref));
  const title = escapeHtml(model.manifest.title || "Untitled");
  return "<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n" +
    "<meta name=\"generator\" content=\"" + APP_NAME + " " + APP_VERSION + "\">\n<title>" + title + "</title>\n<style>\n" +
    "body { margin: 0; background: #fff; }\n.tekdoc { max-width: 46rem; margin: 2.5rem auto; padding: 0 1.5rem; }\n@media print { .tekdoc { max-width: none; margin: 0; padding: 0; } }\n" +
    stylesCss(model.styles, ".tekdoc") + "\n" + CONTENT_CSS + "\n" + printCss(model.layout) +
    "</style>\n</head>\n<body>\n<article class=\"tekdoc\">\n" + body + "\n</article>\n</body>\n</html>\n";
}
