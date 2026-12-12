// Find & Replace: a ProseMirror plugin that highlights every match, plus pure helpers.
import { Extension } from "@tiptap/core";
import type { Editor } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";

export interface FindOptions { matchCase: boolean; wholeWord: boolean }
export interface Match { from: number; to: number }
interface FindState { query: string; opts: FindOptions; matches: Match[]; index: number }

const WORDCH = /[\p{L}\p{N}_]/u;
const escapeRe = (s: string) => s.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&");

/** Every match of query in the document's text, one text block at a time. */
export function findMatches(doc: PMNode, query: string, opts: FindOptions): Match[] {
  if (!query) return [];
  const re = new RegExp(escapeRe(query), "gu" + (opts.matchCase ? "" : "i"));
  const out: Match[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let text = "";
    const map: number[] = [];
    node.forEach((child, offset) => {
      const start = pos + 1 + offset;
      if (child.isText) {
        const t = child.text ?? "";
        for (let i = 0; i < t.length; i++) map.push(start + i);
        text += t;
      } else {
        map.push(start);
        text += "\uFFFC";
      }
    });
    map.push(pos + 1 + node.content.size);
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      if (m[0].length === 0) { re.lastIndex++; continue; }
      const a = m.index, b = m.index + m[0].length;
      if (m[0].includes("\uFFFC")) continue;
      if (opts.wholeWord && ((a > 0 && WORDCH.test(text[a - 1])) || (b < text.length && WORDCH.test(text[b])))) continue;
      out.push({ from: map[a], to: map[b - 1] + 1 });
    }
    return false;
  });
  return out;
}

export const findKey = new PluginKey<FindState>("tekdocFind");
const EMPTY: FindState = { query: "", opts: { matchCase: false, wholeWord: false }, matches: [], index: -1 };

export const FindReplace = Extension.create({
  name: "findReplace",
  addProseMirrorPlugins() {
    return [
      new Plugin<FindState>({
        key: findKey,
        state: {
          init: () => EMPTY,
          apply(tr: Transaction, prev: FindState, _old: EditorState, state: EditorState): FindState {
            const meta = tr.getMeta(findKey) as Partial<FindState> | undefined;
            if (meta) {
              const query = meta.query ?? prev.query;
              const opts = meta.opts ?? prev.opts;
              const matches = meta.query !== undefined || meta.opts !== undefined || tr.docChanged ? findMatches(state.doc, query, opts) : prev.matches;
              const index = meta.index !== undefined ? meta.index : Math.min(prev.index, matches.length - 1);
              return { query, opts, matches, index: matches.length ? Math.max(index, 0) : -1 };
            }
            if (tr.docChanged && prev.query) {
              const matches = findMatches(state.doc, prev.query, prev.opts);
              return { ...prev, matches, index: matches.length ? Math.min(Math.max(prev.index, 0), matches.length - 1) : -1 };
            }
            return prev;
          },
        },
        props: {
          decorations(state) {
            const s = findKey.getState(state);
            if (!s || !s.matches.length) return DecorationSet.empty;
            return DecorationSet.create(state.doc, s.matches.map((m, i) => Decoration.inline(m.from, m.to, { class: i === s.index ? "find-hit find-current" : "find-hit" })));
          },
        },
      }),
    ];
  },
});

export function findState(editor: Editor): FindState { return findKey.getState(editor.state) ?? EMPTY; }

export function setFind(editor: Editor, query: string, opts: FindOptions): number {
  const sel = editor.state.selection.from;
  const matches = findMatches(editor.state.doc, query, opts);
  const idx = matches.findIndex((m) => m.from >= sel);
  editor.view.dispatch(editor.state.tr.setMeta(findKey, { query, opts, index: idx < 0 ? 0 : idx }).setMeta("addToHistory", false));
  return matches.length;
}

function select(editor: Editor, m: Match) {
  const tr = editor.state.tr.setSelection(TextSelection.create(editor.state.doc, m.from, m.to)).scrollIntoView();
  editor.view.dispatch(tr);
}

/** Move to the next (dir 1) or previous (dir -1) match, wrapping around. */
export function findStep(editor: Editor, dir: 1 | -1): Match | null {
  const s = findState(editor);
  if (!s.matches.length) return null;
  const n = s.matches.length;
  const index = s.index < 0 ? 0 : (s.index + dir + n) % n;
  editor.view.dispatch(editor.state.tr.setMeta(findKey, { index }).setMeta("addToHistory", false));
  select(editor, s.matches[index]);
  return s.matches[index];
}

export function replaceCurrent(editor: Editor, text: string): boolean {
  const s = findState(editor);
  const m = s.matches[s.index];
  if (!m) return false;
  const tr = editor.state.tr;
  if (text) tr.insertText(text, m.from, m.to); else tr.delete(m.from, m.to);
  editor.view.dispatch(tr);
  const next = findState(editor);
  if (next.matches.length) {
    const i = next.matches.findIndex((x) => x.from >= m.from + text.length);
    const index = i < 0 ? 0 : i;
    editor.view.dispatch(editor.state.tr.setMeta(findKey, { index }).setMeta("addToHistory", false));
    select(editor, next.matches[index]);
  }
  return true;
}

/** Replace every match in one undo step. Returns how many were replaced. */
export function replaceAll(editor: Editor, text: string): number {
  const s = findState(editor);
  const matches = findMatches(editor.state.doc, s.query, s.opts);
  if (!matches.length) return 0;
  const tr = editor.state.tr;
  for (let i = matches.length - 1; i >= 0; i--) {
    const m = matches[i];
    if (text) tr.insertText(text, m.from, m.to); else tr.delete(m.from, m.to);
  }
  editor.view.dispatch(tr);
  return matches.length;
}
