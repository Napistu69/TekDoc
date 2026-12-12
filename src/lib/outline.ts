// The Document Outline sidebar: every title and heading, with where it sits in the document.
import type { Node as PMNode } from "@tiptap/pm/model";
import type { JSONContent } from "@tiptap/core";

export interface OutlineItem { level: number; text: string; pos: number; kind: "title" | "heading" }

export function outlineFromDoc(doc: PMNode): OutlineItem[] {
  const out: OutlineItem[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "heading") {
      out.push({ level: Number(node.attrs.level) || 1, text: node.textContent.trim() || "(empty heading)", pos, kind: "heading" });
      return false;
    }
    if (node.type.name === "title") {
      out.push({ level: 0, text: node.textContent.trim() || "(untitled)", pos, kind: "title" });
      return false;
    }
    return node.type.name !== "table" && node.type.name !== "codeBlock";
  });
  return out;
}

function jsonText(n: JSONContent): string {
  if (n.type === "text") return n.text ?? "";
  return (n.content ?? []).map(jsonText).join("");
}

/** Same as outlineFromDoc, from stored JSON (no positions). */
export function outlineFromJson(doc: JSONContent): { level: number; text: string }[] {
  const out: { level: number; text: string }[] = [];
  const walk = (n: JSONContent) => {
    if (n.type === "heading") { out.push({ level: Number(n.attrs?.level) || 1, text: jsonText(n).trim() }); return; }
    if (n.type === "title") { out.push({ level: 0, text: jsonText(n).trim() }); return; }
    (n.content ?? []).forEach(walk);
  };
  walk(doc);
  return out;
}

/** Plain text of a JSON document (for counts and previews). */
export function plainText(doc: JSONContent): string {
  const blocks: string[] = [];
  const walk = (n: JSONContent) => {
    if (n.type === "text" || n.type === "hardBreak") return;
    const inline = (n.content ?? []).every((c) => c.type === "text" || c.type === "hardBreak" || c.type === "image");
    if (inline && n.type !== "doc") { blocks.push((n.content ?? []).map((c) => (c.type === "hardBreak" ? "\n" : c.text ?? "")).join("")); return; }
    (n.content ?? []).forEach(walk);
  };
  walk(doc);
  return blocks.join("\n");
}
