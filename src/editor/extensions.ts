// The document schema: every node and mark TekDoc understands. Shared by the editor, the
// importers/exporters and the tests, so they can never disagree.
import type { Extensions } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TextStyleKit } from "@tiptap/extension-text-style";
import Highlight from "@tiptap/extension-highlight";
import TextAlign from "@tiptap/extension-text-align";
import { TableKit } from "@tiptap/extension-table";
import { TaskList, TaskItem } from "@tiptap/extension-list";
import { DocImage } from "./image";
import { PageBreak, Subtitle, Title } from "./nodes";

export function docExtensions(opts: { resizableTables?: boolean } = {}): Extensions {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      link: { openOnClick: false, autolink: true, linkOnPaste: true, defaultProtocol: "https", HTMLAttributes: { rel: "noopener noreferrer nofollow", target: null } },
      trailingNode: false,
    }),
    TextStyleKit.configure({ lineHeight: false }),
    Highlight.configure({ multicolor: true }),
    TextAlign.configure({ types: ["heading", "paragraph", "title", "subtitle"] }),
    TableKit.configure({ table: { resizable: !!opts.resizableTables } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    DocImage,
    Title,
    Subtitle,
    PageBreak,
  ];
}

export type BlockStyle = "body" | "title" | "subtitle" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "quote" | "code";
export const BLOCK_STYLES: { key: BlockStyle; label: string }[] = [
  { key: "body", label: "Body" }, { key: "title", label: "Title" }, { key: "subtitle", label: "Subtitle" },
  { key: "h1", label: "Heading 1" }, { key: "h2", label: "Heading 2" }, { key: "h3", label: "Heading 3" },
  { key: "h4", label: "Heading 4" }, { key: "h5", label: "Heading 5" }, { key: "h6", label: "Heading 6" },
  { key: "quote", label: "Quote" }, { key: "code", label: "Code block" },
];
