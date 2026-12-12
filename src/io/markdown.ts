// Markdown in (marked, MIT) and out (our own serializer, so the round trip is predictable).
import type { JSONContent } from "@tiptap/core";
import { marked } from "marked";
import { assets as defaultStore, type AssetStore, EXT_MIME } from "../lib/assets";
import { htmlToDoc } from "./htmlToDoc";

// ---------- Export ----------
type Mark = NonNullable<JSONContent["marks"]>[number];
const MARK_ORDER = ["link", "bold", "italic", "strike", "underline", "highlight", "code"];
const open = (m: Mark): string => {
  switch (m.type) {
    case "bold": return "**";
    case "italic": return "_";
    case "strike": return "~~";
    case "underline": return "<u>";
    case "highlight": return "<mark>";
    case "link": return "[";
    default: return "";
  }
};
const close = (m: Mark): string => {
  switch (m.type) {
    case "bold": return "**";
    case "italic": return "_";
    case "strike": return "~~";
    case "underline": return "</u>";
    case "highlight": return "</mark>";
    case "link": return "](" + String(m.attrs?.href ?? "").replace(/[()\s]/g, (c) => encodeURIComponent(c)) + ")";
    default: return "";
  }
};
const markKey = (m: Mark) => m.type + (m.type === "link" ? "|" + String(m.attrs?.href ?? "") : "");

export function escapeMd(text: string): string {
  return text.replace(/[\\`*_[\]<>~|]/g, "\\$&");
}

function codeSpan(t: string): string {
  const ticks = (t.match(/`+/g) ?? []).reduce((a, s) => Math.max(a, s.length), 0) + 1;
  const fence = "`".repeat(ticks);
  const pad = t.startsWith("`") || t.endsWith("`") ? " " : "";
  return fence + pad + t + pad + fence;
}

function inline(nodes: JSONContent[] | undefined, imagePath: (ref: string) => string): string {
  let out = "";
  let stack: Mark[] = [];
  const closeTo = (n: number) => {
    const trail = /\s+$/.exec(out)?.[0] ?? "";
    const strip = !!trail && stack.length > n;
    if (strip) out = out.slice(0, out.length - trail.length);
    while (stack.length > n) out += close(stack.pop()!);
    if (strip) out += trail;
  };
  for (const n of nodes ?? []) {
    if (n.type === "hardBreak") { closeTo(0); out += "<br>\n"; continue; }
    if (n.type === "image") { closeTo(0); out += "![" + escapeMd(String(n.attrs?.alt ?? "")) + "](" + imagePath(String(n.attrs?.src ?? "")) + ")"; continue; }
    if (n.type !== "text") continue;
    const marks = (n.marks ?? []).filter((m) => MARK_ORDER.includes(m.type)).sort((a, b) => MARK_ORDER.indexOf(a.type) - MARK_ORDER.indexOf(b.type));
    const code = marks.find((m) => m.type === "code");
    const wrap = marks.filter((m) => m.type !== "code");
    let keep = 0;
    while (keep < stack.length && keep < wrap.length && markKey(stack[keep]) === markKey(wrap[keep])) keep++;
    closeTo(keep);
    let text = n.text ?? "";
    if (stack.length < wrap.length) {
      const lead = /^\s+/.exec(text)?.[0] ?? "";
      out += lead;
      text = text.slice(lead.length);
      for (const m of wrap.slice(stack.length)) { out += open(m); stack.push(m); }
    }
    out += code ? codeSpan(text) : escapeMd(text);
  }
  stack = stack.slice();
  closeTo(0);
  return out;
}

function cellText(cell: JSONContent, imagePath: (ref: string) => string): string {
  return (cell.content ?? []).map((b) => inline(b.content, imagePath)).join("<br>").replace(/\n/g, " ") || " ";
}

function indent(text: string, pad: string, first: string): string {
  return text.split("\n").map((l, i) => (i === 0 ? first + l : l ? pad + l : l)).join("\n");
}

function blocks(nodes: JSONContent[] | undefined, imagePath: (ref: string) => string, tight = false): string {
  const parts: string[] = [];
  for (const n of nodes ?? []) {
    const s = block(n, imagePath);
    if (s !== null) parts.push(s);
  }
  return parts.join(tight ? "\n" : "\n\n");
}

function startEscape(s: string): string {
  return s
    .replace(/^(\s*)(#{1,6}\s|[-+]\s)/, (_m, sp: string, mk: string) => sp + "\\" + mk)
    .replace(/^(\s*\d+)([.)]\s)/, (_m, num: string, mk: string) => num + "\\" + mk);
}

function block(n: JSONContent, imagePath: (ref: string) => string): string | null {
  switch (n.type) {
    case "paragraph": return startEscape(inline(n.content, imagePath));
    case "title": return "# " + inline(n.content, imagePath);
    case "subtitle": return "_" + inline(n.content, imagePath) + "_";
    case "heading": return "#".repeat(Math.min(6, Math.max(1, Number(n.attrs?.level) || 1))) + " " + inline(n.content, imagePath);
    case "blockquote": return blocks(n.content, imagePath).split("\n").map((l) => (l ? "> " + l : ">")).join("\n");
    case "codeBlock": {
      const text = (n.content ?? []).map((c) => c.text ?? "").join("");
      const fence = /```/.test(text) ? "~~~~" : "```";
      return fence + (n.attrs?.language ?? "") + "\n" + text + "\n" + fence;
    }
    case "horizontalRule": return "---";
    case "pageBreak": return '<div data-type="page-break"></div>';
    case "image": return "![" + escapeMd(String(n.attrs?.alt ?? "")) + "](" + imagePath(String(n.attrs?.src ?? "")) + ")";
    case "bulletList":
    case "orderedList":
    case "taskList": {
      const start = Number(n.attrs?.start ?? 1) || 1;
      return (n.content ?? []).map((li, i) => {
        const marker = n.type === "orderedList" ? start + i + ". " : n.type === "taskList" ? "- [" + (li.attrs?.checked ? "x" : " ") + "] " : "- ";
        const body = blocks(li.content, imagePath, true);
        return indent(body, " ".repeat(n.type === "orderedList" ? marker.length : 2), marker);
      }).join("\n");
    }
    case "table": {
      const rows = (n.content ?? []).map((r) => (r.content ?? []).flatMap((c) => {
        const t = cellText(c, imagePath).replace(/\|/g, "\\|");
        return [t, ...Array(Math.max(0, (Number(c.attrs?.colspan) || 1) - 1)).fill(" ")];
      }));
      if (!rows.length) return null;
      const cols = Math.max(...rows.map((r) => r.length));
      const fill = (r: string[]) => [...r, ...Array(cols - r.length).fill(" ")];
      const line = (r: string[]) => "| " + fill(r).join(" | ") + " |";
      return [line(rows[0]), "|" + Array(cols).fill(" --- ").join("|") + "|", ...rows.slice(1).map(line)].join("\n");
    }
    default:
      return n.content ? blocks(n.content, imagePath) : null;
  }
}

/** Markdown text for a document. imagePath maps "assets/<hash>.png" to the path written in the file. */
export function docToMarkdown(doc: JSONContent, imagePath: (ref: string) => string = (r) => r): string {
  return blocks(doc.content, imagePath).replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

// ---------- Import ----------
/** Markdown to HTML with GFM (tables, task lists, strikethrough), then task lists in TekDoc's shape. */
export function markdownToHtml(md: string): string {
  const html = marked.parse(md, { gfm: true, breaks: false, async: false }) as string;
  const doc = new DOMParser().parseFromString("<body>" + html + "</body>", "text/html");
  for (const code of Array.from(doc.querySelectorAll("pre > code"))) {
    const last = code.lastChild;
    if (last && last.nodeType === 3 && last.textContent?.endsWith("\n")) last.textContent = last.textContent.slice(0, -1);
  }
  for (const ul of Array.from(doc.querySelectorAll("ul"))) {
    const items = Array.from(ul.children).filter((c) => c.tagName === "LI");
    const isTask = items.length > 0 && items.every((li) => li.querySelector(":scope > input[type=checkbox], :scope > p > input[type=checkbox]"));
    if (!isTask) continue;
    ul.setAttribute("data-type", "taskList");
    for (const li of items) {
      const box = li.querySelector<HTMLInputElement>(":scope > input[type=checkbox], :scope > p > input[type=checkbox]")!;
      li.setAttribute("data-type", "taskItem");
      li.setAttribute("data-checked", box.hasAttribute("checked") ? "true" : "false");
      const parent = box.parentElement!;
      box.remove();
      if (parent.firstChild?.nodeType === 3) parent.firstChild.textContent = (parent.firstChild.textContent ?? "").replace(/^\s+/, "");
      if (parent === li) {
        const p = doc.createElement("p");
        while (li.firstChild && !(li.firstChild.nodeType === 1 && ["UL", "OL", "P", "PRE", "BLOCKQUOTE", "TABLE"].includes((li.firstChild as Element).tagName))) p.appendChild(li.firstChild);
        li.insertBefore(p, li.firstChild);
      }
    }
  }
  return doc.body.innerHTML;
}

/**
 * Markdown to a document. Images that point at local files next to the .md are loaded through
 * loadImage (no web requests, ever); others become their alt text.
 */
export async function markdownToDoc(md: string, loadImage?: (path: string) => Promise<Uint8Array | null>, store: AssetStore = defaultStore): Promise<JSONContent> {
  let html = markdownToHtml(md);
  if (loadImage && /<img/i.test(html)) {
    const doc = new DOMParser().parseFromString("<body>" + html + "</body>", "text/html");
    for (const img of Array.from(doc.querySelectorAll("img"))) {
      const src = decodeURI(img.getAttribute("src") ?? "");
      if (!src || /^[a-z][a-z0-9+.-]*:/i.test(src) && !/^[a-z]:[\\/]/i.test(src)) continue;
      try {
        const bytes = await loadImage(src);
        if (bytes) {
          const ext = src.split(".").pop()?.toLowerCase() ?? "";
          img.setAttribute("src", store.add(bytes, EXT_MIME[ext]));
        }
      } catch { /* left as alt text */ }
    }
    html = doc.body.innerHTML;
  }
  return htmlToDoc(html, store);
}
