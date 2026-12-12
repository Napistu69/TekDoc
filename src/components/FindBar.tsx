import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { useEditorState } from "@tiptap/react";
import { findKey, findStep, replaceAll, replaceCurrent, setFind } from "../editor/find";
import { Icon } from "./Icon";

/** Find & Replace bar (Ctrl+F, Ctrl+H). Enter = next, Shift+Enter = previous. */
export function FindBar({ editor, replace, onClose, onMessage }: { editor: Editor; replace: boolean; onClose(): void; onMessage(m: string): void }) {
  const [query, setQuery] = useState(() => { const { from, to } = editor.state.selection; const t = editor.state.doc.textBetween(from, to, " "); return t.length < 80 ? t : ""; });
  const [repl, setRepl] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [showReplace, setShowReplace] = useState(replace);
  const input = useRef<HTMLInputElement>(null);
  const st = useEditorState({ editor, selector: ({ editor: e }) => { const s = findKey.getState(e.state); return { n: s?.matches.length ?? 0, i: s?.index ?? -1 }; } });
  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  useEffect(() => { setShowReplace((v) => v || replace); }, [replace]);
  useEffect(() => { setFind(editor, query, { matchCase, wholeWord }); }, [editor, query, matchCase, wholeWord]);
  useEffect(() => () => { if (!editor.isDestroyed) setFind(editor, "", { matchCase: false, wholeWord: false }); }, [editor]);
  const close = () => { onClose(); editor.commands.focus(); };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); close(); }
    if (e.key === "Enter" && e.currentTarget === input.current) { e.preventDefault(); findStep(editor, e.shiftKey ? -1 : 1); }
  };
  return (
    <div className="findbar glass" role="search" onKeyDown={keys}>
      <button className="icon-btn ghost tiny" title={showReplace ? "Hide replace" : "Show replace"} aria-label="Toggle replace" onClick={() => setShowReplace(!showReplace)}><Icon name={showReplace ? "down" : "chevron"} /></button>
      <div className="find-rows">
        <div className="find-row">
          <input ref={input} type="text" placeholder="Find" aria-label="Find" value={query} onChange={(e) => setQuery(e.target.value)} />
          <span className="find-count" aria-live="polite">{query ? (st.n ? st.i + 1 + " of " + st.n : "No results") : ""}</span>
          <button className="icon-btn tiny" title="Previous (Shift+Enter)" aria-label="Previous match" disabled={!st.n} onClick={() => findStep(editor, -1)}><Icon name="up" /></button>
          <button className="icon-btn tiny" title="Next (Enter)" aria-label="Next match" disabled={!st.n} onClick={() => findStep(editor, 1)}><Icon name="down" /></button>
          <label className="check small" title="Match case"><input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} /> Aa</label>
          <label className="check small" title="Whole words only"><input type="checkbox" checked={wholeWord} onChange={(e) => setWholeWord(e.target.checked)} /> Whole word</label>
        </div>
        {showReplace ? (
          <div className="find-row">
            <input type="text" placeholder="Replace with" aria-label="Replace with" value={repl} onChange={(e) => setRepl(e.target.value)} />
            <button className="btn ghost small" disabled={!st.n} onClick={() => replaceCurrent(editor, repl)}>Replace</button>
            <button className="btn small" disabled={!st.n} onClick={() => { const n = replaceAll(editor, repl); onMessage("Replaced " + n + " match" + (n === 1 ? "" : "es") + "."); }}>Replace all</button>
          </div>
        ) : null}
      </div>
      <button className="icon-btn ghost tiny" title="Close (Esc)" aria-label="Close find" onClick={close}><Icon name="close" /></button>
    </div>
  );
}
