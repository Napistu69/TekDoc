// Shared test documents.
import { Editor, type JSONContent } from "@tiptap/core";
import { docExtensions } from "../src/editor/extensions";
import { AssetStore } from "../src/lib/assets";
import { b64ToBytes } from "../src/lib/b64";
import { newModel, type DocModel } from "../src/lib/bundle";

/** A real 3x2 PNG (red pixels). */
export const PNG_3x2 = b64ToBytes("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFUlEQVR42mN8Gm7NwMDAwMDAxAADABtEAXswHFTyAAAAAElFTkSuQmCC");

export function richContent(img: string): JSONContent {
  const t = (text: string, marks?: JSONContent["marks"]): JSONContent => (marks ? { type: "text", text, marks } : { type: "text", text });
  const p = (...content: JSONContent[]): JSONContent => ({ type: "paragraph", content });
  return {
    type: "doc",
    content: [
      { type: "title", content: [t("Harvest Plan 2027")] },
      { type: "subtitle", content: [t("For the Tribe")] },
      { type: "heading", attrs: { level: 1, textAlign: null }, content: [t("Seeds")] },
      p(t("Plain, "), t("bold", [{ type: "bold" }]), t(", "), t("italic", [{ type: "italic" }]), t(", "), t("under", [{ type: "underline" }]), t(", "), t("struck", [{ type: "strike" }]),
        t(" and "), t("ember", [{ type: "textStyle", attrs: { color: "#e5573b", fontFamily: "Georgia", fontSize: "14pt", backgroundColor: null } }]), t(" with "),
        t("glow", [{ type: "highlight", attrs: { color: "#fff59d" } }]), t(". Visit "), t("overseer.ae", [{ type: "link", attrs: { href: "https://overseer.ae", target: null, rel: "noopener noreferrer nofollow", class: null, title: null } }]), t(".")),
      { type: "heading", attrs: { level: 2, textAlign: "center" }, content: [t("Lists")] },
      { type: "bulletList", content: [
        { type: "listItem", content: [p(t("Corn")), { type: "bulletList", content: [{ type: "listItem", content: [p(t("Glass Gem"))] }] }] },
        { type: "listItem", content: [p(t("Beans"))] },
      ] },
      { type: "orderedList", attrs: { start: 1, type: null }, content: [
        { type: "listItem", content: [p(t("Till"))] },
        { type: "listItem", content: [p(t("Sow"))] },
      ] },
      { type: "taskList", content: [
        { type: "taskItem", attrs: { checked: true }, content: [p(t("Order seed"))] },
        { type: "taskItem", attrs: { checked: false }, content: [p(t("Fix fence"))] },
      ] },
      { type: "blockquote", content: [p(t("The Tek, for the Tribe."))] },
      { type: "codeBlock", attrs: { language: null }, content: [t("let rows = 12;\nplant(rows);")] },
      { type: "table", content: [
        { type: "tableRow", content: [
          { type: "tableHeader", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [p(t("Crop"))] },
          { type: "tableHeader", attrs: { colspan: 2, rowspan: 1, colwidth: null }, content: [p(t("Rows"))] },
        ] },
        { type: "tableRow", content: [
          { type: "tableCell", attrs: { colspan: 1, rowspan: 2, colwidth: null }, content: [p(t("Squash"))] },
          { type: "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [p(t("North"))] },
          { type: "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [p(t("4"))] },
        ] },
        { type: "tableRow", content: [
          { type: "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [p(t("South"))] },
          { type: "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [p(t("6"))] },
        ] },
      ] },
      { type: "image", attrs: { src: img, alt: "Field map", title: null, width: "50%" } },
      { type: "pageBreak" },
      { type: "heading", attrs: { level: 3, textAlign: null }, content: [t("Notes")] },
      p(t("Line one"), { type: "hardBreak" }, t("line two")),
      { type: "horizontalRule" },
      p(t("End.")),
    ],
  };
}

export function richModel(store: AssetStore): DocModel {
  const ref = store.add(PNG_3x2);
  const m = newModel("Harvest Plan 2027");
  m.manifest.created = "2026-12-12T06:00:00.000Z";
  m.manifest.modified = "2026-12-12T06:30:00.000Z";
  m.content = canonical(richContent(ref));
  m.layout.header = "Harvest \"2027\" — {page}";
  m.layout.footer = "Page {page} of {pages}";
  return m;
}

/** The document as the editor itself would store it (every default attribute filled in). */
export function canonical(doc: JSONContent): JSONContent {
  const e = new Editor({ extensions: docExtensions(), content: doc });
  const out = e.getJSON();
  e.destroy();
  return out;
}
