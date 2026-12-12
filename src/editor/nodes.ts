// TekDoc's own block nodes: Title, Subtitle and Page Break.
import { Node, mergeAttributes } from "@tiptap/core";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    pageBreak: { setPageBreak: () => ReturnType };
  }
}

function styledParagraph(name: "title" | "subtitle") {
  const cls = "doc-" + name;
  return Node.create({
    name,
    group: "block",
    content: "inline*",
    defining: true,
    parseHTML() {
      return [{ tag: "p." + cls, priority: 60 }, { tag: 'p[data-style="' + name + '"]', priority: 60 }];
    },
    renderHTML({ HTMLAttributes }) {
      return ["p", mergeAttributes(HTMLAttributes, { class: cls }), 0];
    },
  });
}

export const Title = styledParagraph("title");
export const Subtitle = styledParagraph("subtitle");

/** A manual page break (Ctrl+Enter). Only Paged view, print, PDF and .docx show it as a new page. */
export const PageBreak = Node.create({
  name: "pageBreak",
  group: "block",
  atom: true,
  selectable: true,
  parseHTML() {
    return [{ tag: 'div[data-type="page-break"]' }, { tag: "hr.page-break" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "page-break", class: "page-break" })];
  },
  addCommands() {
    return {
      setPageBreak: () => ({ chain }) => chain().insertContent({ type: this.name }).run(),
    };
  },
  addKeyboardShortcuts() {
    return { "Mod-Enter": () => this.editor.commands.setPageBreak() };
  },
});
