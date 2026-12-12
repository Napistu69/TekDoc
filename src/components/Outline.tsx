import type { Editor } from "@tiptap/react";
import { useEditorState } from "@tiptap/react";
import { outlineFromDoc } from "../lib/outline";
import { Icon } from "./Icon";

/** The collapsible Document Outline: titles and headings; click to jump. */
export function Outline({ editor, onClose }: { editor: Editor; onClose(): void }) {
  const items = useEditorState({ editor, selector: ({ editor: e }) => outlineFromDoc(e.state.doc), equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
  const current = useEditorState({ editor, selector: ({ editor: e }) => { const at = e.state.selection.from; let cur = -1; items.forEach((it, i) => { if (it.pos <= at) cur = i; }); return cur; } });
  const jump = (pos: number) => {
    editor.chain().focus().setTextSelection(pos + 1).run();
    const dom = editor.view.nodeDOM(pos) as HTMLElement | null;
    dom?.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  return (
    <aside className="outline glass" aria-label="Document outline">
      <div className="side-head">
        <h3>Outline</h3>
        <button className="icon-btn ghost tiny" aria-label="Hide outline" title="Hide outline" onClick={onClose}><Icon name="close" /></button>
      </div>
      {items.length === 0 ? <p className="hint pad">Headings you add (Title, Heading 1–6) show up here. Click one to jump to it.</p> : (
        <ul className="outline-list">
          {items.map((it, i) => (
            <li key={it.pos + ":" + i}>
              <button className={"ol-item lvl-" + it.level + (i === current ? " on" : "")} style={{ paddingLeft: 0.6 + Math.max(0, it.level - 1) * 0.85 + "rem" }} title={it.text} onClick={() => jump(it.pos)}>
                <span className="ellipsis">{it.text}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
