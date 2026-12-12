import type { Editor } from "@tiptap/react";
import { useEditorState } from "@tiptap/react";
import { BLOCK_STYLES, type BlockStyle } from "../editor/extensions";
import { applyStyle, currentStyle } from "../editor/styleCommands";
import type { ViewMode } from "../lib/layout";
import { Icon } from "./Icon";
import { Menu, type MenuItem } from "./Menu";

export const DOC_FONTS = ["Calibri", "Georgia", "Segoe UI", "Arial", "Times New Roman", "Garamond", "Verdana", "Cambria", "Consolas", "Courier New"];
export const DOC_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 72];
const HIGHLIGHTS = ["#fff59d", "#c8f7c5", "#b3e5fc", "#ffd1dc", "#ffcc80", "#e1bee7"];

function Tool({ icon, title, on, disabled, onClick }: { icon: string; title: string; on?: boolean; disabled?: boolean; onClick(): void }) {
  return (
    <button className={"tool" + (on ? " on" : "")} title={title} aria-label={title} aria-pressed={on === undefined ? undefined : on} disabled={disabled}
      onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      <Icon name={icon} />
    </button>
  );
}

export interface ToolbarProps {
  editor: Editor;
  fileItems: MenuItem[];
  viewMode: ViewMode;
  outline: boolean;
  onView(v: ViewMode): void;
  onPageSetup(): void;
  onLink(): void;
  onImage(): void;
  onImageAlt(): void;
  onFind(): void;
  onOutline(): void;
  onHistory(): void;
}

export function Toolbar(p: ToolbarProps) {
  const { editor } = p;
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const ts = e.getAttributes("textStyle");
      return {
        style: currentStyle(e),
        bold: e.isActive("bold"), italic: e.isActive("italic"), underline: e.isActive("underline"), strike: e.isActive("strike"),
        font: String(ts.fontFamily ?? "").split(",")[0].replace(/["']/g, "").trim(),
        size: String(ts.fontSize ?? "").replace(/pt$/, ""),
        color: typeof ts.color === "string" && /^#[0-9a-f]{6}$/i.test(ts.color) ? ts.color : "#1f1f1f",
        align: (["left", "center", "right", "justify"] as const).find((a) => e.isActive({ textAlign: a })) ?? "left",
        bullet: e.isActive("bulletList"), ordered: e.isActive("orderedList"), task: e.isActive("taskList"),
        link: e.isActive("link"), image: e.isActive("image"), table: e.isActive("table"),
        canUndo: e.can().undo(), canRedo: e.can().redo(),
        canSink: e.can().sinkListItem("listItem") || e.can().sinkListItem("taskItem"),
        canLift: e.can().liftListItem("listItem") || e.can().liftListItem("taskItem"),
        canMerge: e.can().mergeCells(), canSplit: e.can().splitCell(),
      };
    },
  });
  const c = () => editor.chain().focus();
  const tableItems: MenuItem[] = [
    { label: "Insert table (3 × 3)", icon: "table", onClick: () => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
    "sep",
    { label: "Row above", icon: "up", disabled: !s.table, onClick: () => c().addRowBefore().run() },
    { label: "Row below", icon: "down", disabled: !s.table, onClick: () => c().addRowAfter().run() },
    { label: "Delete row", icon: "minus", disabled: !s.table, onClick: () => c().deleteRow().run() },
    "sep",
    { label: "Column left", icon: "outdent", disabled: !s.table, onClick: () => c().addColumnBefore().run() },
    { label: "Column right", icon: "indent", disabled: !s.table, onClick: () => c().addColumnAfter().run() },
    { label: "Delete column", icon: "minus", disabled: !s.table, onClick: () => c().deleteColumn().run() },
    "sep",
    { label: "Merge cells", disabled: !s.canMerge, onClick: () => c().mergeCells().run() },
    { label: "Split cell", disabled: !s.canSplit, onClick: () => c().splitCell().run() },
    { label: "Header row on/off", disabled: !s.table, onClick: () => c().toggleHeaderRow().run() },
    "sep",
    { label: "Delete table", danger: true, disabled: !s.table, onClick: () => c().deleteTable().run() },
  ];
  return (
    <div className="toolbar glass" role="toolbar" aria-label="Formatting">
      <Menu label="File" items={p.fileItems} title="File menu" />
      <span className="tsep" />
      <Tool icon="undo" title="Undo (Ctrl+Z)" disabled={!s.canUndo} onClick={() => c().undo().run()} />
      <Tool icon="redo" title="Redo (Ctrl+Y)" disabled={!s.canRedo} onClick={() => c().redo().run()} />
      <span className="tsep" />
      <select className="tsel style-sel" aria-label="Paragraph style" title="Paragraph style" value={s.style} onChange={(e) => applyStyle(editor, e.target.value as BlockStyle)}>
        {BLOCK_STYLES.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
      </select>
      <select className="tsel font-sel" aria-label="Font" title="Font" value={DOC_FONTS.includes(s.font) ? s.font : ""} onChange={(e) => (e.target.value ? c().setFontFamily(e.target.value).run() : c().unsetFontFamily().run())}>
        <option value="">Style font</option>
        {DOC_FONTS.map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
      </select>
      <select className="tsel size-sel" aria-label="Font size" title="Font size (points)" value={s.size} onChange={(e) => (e.target.value ? c().setFontSize(e.target.value + "pt").run() : c().unsetFontSize().run())}>
        <option value="">Size</option>
        {DOC_SIZES.map((n) => <option key={n} value={String(n)}>{n}</option>)}
        {s.size && !DOC_SIZES.includes(Number(s.size)) ? <option value={s.size}>{s.size}</option> : null}
      </select>
      <span className="tsep" />
      <Tool icon="bold" title="Bold (Ctrl+B)" on={s.bold} onClick={() => c().toggleBold().run()} />
      <Tool icon="italic" title="Italic (Ctrl+I)" on={s.italic} onClick={() => c().toggleItalic().run()} />
      <Tool icon="underline" title="Underline (Ctrl+U)" on={s.underline} onClick={() => c().toggleUnderline().run()} />
      <Tool icon="strike" title="Strikethrough" on={s.strike} onClick={() => c().toggleStrike().run()} />
      <label className="tool color-tool" title="Text colour">
        <Icon name="textcolor" />
        <span className="color-bar" style={{ background: s.color }} />
        <input type="color" aria-label="Text colour" value={s.color} onChange={(e) => c().setColor(e.target.value).run()} />
      </label>
      <Menu icon="highlight" title="Highlight" items={[
        ...HIGHLIGHTS.map((h) => ({ label: h, icon: "highlight", onClick: () => c().toggleHighlight({ color: h }).run() })),
        "sep" as const,
        { label: "Remove highlight", onClick: () => c().unsetHighlight().run() },
        { label: "Remove text colour", onClick: () => c().unsetColor().run() },
        { label: "Clear all formatting", onClick: () => c().unsetAllMarks().run() },
      ]} className="hl-menu" />
      <span className="tsep" />
      <Tool icon="left" title="Align left" on={s.align === "left"} onClick={() => c().setTextAlign("left").run()} />
      <Tool icon="center" title="Centre" on={s.align === "center"} onClick={() => c().setTextAlign("center").run()} />
      <Tool icon="right" title="Align right" on={s.align === "right"} onClick={() => c().setTextAlign("right").run()} />
      <Tool icon="justify" title="Justify" on={s.align === "justify"} onClick={() => c().setTextAlign("justify").run()} />
      <span className="tsep" />
      <Tool icon="bullets" title="Bulleted list" on={s.bullet} onClick={() => c().toggleBulletList().run()} />
      <Tool icon="numbers" title="Numbered list" on={s.ordered} onClick={() => c().toggleOrderedList().run()} />
      <Tool icon="tasks" title="Checklist" on={s.task} onClick={() => c().toggleTaskList().run()} />
      <Tool icon="outdent" title="Decrease indent (Shift+Tab)" disabled={!s.canLift} onClick={() => (editor.isActive("taskList") ? c().liftListItem("taskItem").run() : c().liftListItem("listItem").run())} />
      <Tool icon="indent" title="Increase indent (Tab)" disabled={!s.canSink} onClick={() => (editor.isActive("taskList") ? c().sinkListItem("taskItem").run() : c().sinkListItem("listItem").run())} />
      <span className="tsep" />
      <Tool icon="link" title="Link (Ctrl+K)" on={s.link} onClick={p.onLink} />
      <Tool icon="image" title="Insert image" onClick={p.onImage} />
      {s.image ? <Tool icon="alt" title="Image alt text and size" onClick={p.onImageAlt} /> : null}
      <Menu icon="table" title="Table" items={tableItems} />
      <Tool icon="pagebreak" title="Page break (Ctrl+Enter)" onClick={() => c().setPageBreak().run()} />
      <span className="tsep" />
      <Tool icon="search" title="Find and replace (Ctrl+F)" onClick={p.onFind} />
      <div className="seg view-seg" role="group" aria-label="View">
        <button className={p.viewMode === "pageless" ? "on" : ""} aria-pressed={p.viewMode === "pageless"} title="Pageless: one long page for writing" onMouseDown={(e) => e.preventDefault()} onClick={() => p.onView("pageless")}><Icon name="pageless" /><span>Pageless</span></button>
        <button className={p.viewMode === "paged" ? "on" : ""} aria-pressed={p.viewMode === "paged"} title="Paged: real pages as they will print" onMouseDown={(e) => e.preventDefault()} onClick={() => p.onView("paged")}><Icon name="page" /><span>Paged</span></button>
      </div>
      <Tool icon="setup" title="Page setup" onClick={p.onPageSetup} />
      <Tool icon="outline" title="Document outline" on={p.outline} onClick={p.onOutline} />
      <Tool icon="history" title="Version history" onClick={p.onHistory} />
    </div>
  );
}
