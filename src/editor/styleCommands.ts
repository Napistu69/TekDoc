// Switching the paragraph style of the current block.
import type { Editor } from "@tiptap/core";
import type { BlockStyle } from "./extensions";

export function currentStyle(editor: Editor): BlockStyle {
  if (editor.isActive("codeBlock")) return "code";
  for (let l = 1; l <= 6; l++) if (editor.isActive("heading", { level: l })) return ("h" + l) as BlockStyle;
  if (editor.isActive("title")) return "title";
  if (editor.isActive("subtitle")) return "subtitle";
  if (editor.isActive("blockquote")) return "quote";
  return "body";
}

export function applyStyle(editor: Editor, style: BlockStyle): boolean {
  let c = editor.chain().focus();
  if (style !== "quote" && editor.isActive("blockquote")) c = c.lift("blockquote");
  switch (style) {
    case "body": return c.setParagraph().run();
    case "title": return c.setNode("title").run();
    case "subtitle": return c.setNode("subtitle").run();
    case "quote": return editor.isActive("blockquote") ? c.setParagraph().run() : c.setParagraph().wrapIn("blockquote").run();
    case "code": return c.setCodeBlock().run();
    default: return c.setNode("heading", { level: Number(style.slice(1)) }).run();
  }
}
