// Paged view: real page sheets drawn as ProseMirror widget decorations. The document itself is
// never changed; only the view gets spacers with the footer, the gap between sheets and the next
// header. Heights come from measuring each top-level block, then layout.ts paginate().
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { fillTemplate, pageBox, paginate, type Layout, type Pagination } from "../lib/layout";

export const PAGE_GAP = 28;
export interface PagedOptions { getLayout: () => Layout; getZoom: () => number; onPages: (p: { pages: number; pageOf: number[]; starts: number[] }) => void }
interface PagedState { key: string; result: Pagination | null; starts: number[] }

export const pagedKey = new PluginKey<PagedState>("tekdocPaged");

function el(tag: string, cls: string, style: Partial<CSSStyleDeclaration> = {}, text?: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  Object.assign(e.style, style);
  if (text !== undefined) e.textContent = text;
  return e;
}

function gapWidget(layout: Layout, remaining: number, page: number, pages: number): HTMLElement {
  const b = pageBox(layout);
  const w = el("div", "pg-break", { marginLeft: -b.left + "px", marginRight: -b.right + "px" });
  w.contentEditable = "false";
  const fill = el("div", "pg-fill", { height: remaining + b.bottom + "px", paddingLeft: b.left + "px", paddingRight: b.right + "px" });
  fill.appendChild(el("div", "pg-footer", { height: b.bottom + "px" }, fillTemplate(layout.footer, page, pages)));
  w.appendChild(fill);
  w.appendChild(el("div", "pg-gap", { height: PAGE_GAP + "px" }));
  const head = el("div", "pg-head", { height: b.top + "px", paddingLeft: b.left + "px", paddingRight: b.right + "px" });
  head.appendChild(el("div", "pg-header", {}, fillTemplate(layout.header, page + 1, pages)));
  w.appendChild(head);
  return w;
}

function endWidget(layout: Layout, remaining: number, pages: number): HTMLElement {
  const b = pageBox(layout);
  const w = el("div", "pg-break pg-end", { marginLeft: -b.left + "px", marginRight: -b.right + "px" });
  w.contentEditable = "false";
  const fill = el("div", "pg-fill", { height: remaining + b.bottom + "px", paddingLeft: b.left + "px", paddingRight: b.right + "px" });
  fill.appendChild(el("div", "pg-footer", { height: b.bottom + "px" }, fillTemplate(layout.footer, pages, pages)));
  w.appendChild(fill);
  return w;
}

/** Measure every top-level block (height plus bottom margin), in unzoomed CSS pixels. */
function measure(view: EditorView, zoom: number): { heights: number[]; breakAfter: boolean[]; starts: number[] } {
  const heights: number[] = [];
  const breakAfter: boolean[] = [];
  const starts: number[] = [];
  view.state.doc.forEach((node, offset) => {
    const dom = view.nodeDOM(offset) as HTMLElement | null;
    let h = 0;
    if (dom && dom.nodeType === 1) {
      const cs = getComputedStyle(dom);
      h = dom.getBoundingClientRect().height / (zoom || 1) + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
    }
    heights.push(h);
    breakAfter.push(node.type.name === "pageBreak");
    starts.push(offset);
  });
  return { heights, breakAfter, starts };
}

export const Paged = Extension.create<PagedOptions>({
  name: "paged",
  addOptions() {
    return { getLayout: () => { throw new Error("getLayout not set"); }, getZoom: () => 1, onPages: () => {} };
  },
  addProseMirrorPlugins() {
    const opts = this.options;
    return [
      new Plugin<PagedState>({
        key: pagedKey,
        state: {
          init: () => ({ key: "", result: null, starts: [] }),
          apply(tr, prev) {
            const meta = tr.getMeta(pagedKey) as PagedState | undefined;
            if (meta) return meta;
            if (tr.docChanged && prev.result) {
              // Keep the old spacers in place (mapped) until the next measurement replaces them.
              return { ...prev, starts: prev.starts.map((s) => tr.mapping.map(s)) };
            }
            return prev;
          },
        },
        props: {
          decorations(state) {
            const layout = opts.getLayout();
            const s = pagedKey.getState(state);
            if (layout.viewMode !== "paged" || !s?.result) return DecorationSet.empty;
            const r = s.result;
            const decos: Decoration[] = [];
            r.breaks.forEach((br, i) => {
              const pos = br.before >= s.starts.length ? state.doc.content.size : s.starts[br.before];
              if (pos === undefined || pos > state.doc.content.size) return;
              decos.push(Decoration.widget(pos, () => gapWidget(layout, br.remaining, i + 1, r.pages), { side: -1, key: "pg-" + i + "-" + Math.round(br.remaining) + "-" + r.pages + "-" + s.key, ignoreSelection: true }));
            });
            decos.push(Decoration.widget(state.doc.content.size, () => endWidget(layout, Math.max(0, pageBox(layout).contentHeight - r.lastUsed), r.pages), { side: 1, key: "pg-end-" + Math.round(r.lastUsed) + "-" + r.pages + "-" + s.key, ignoreSelection: true }));
            return DecorationSet.create(state.doc, decos);
          },
        },
        view(view) {
          let frame = 0;
          let lastKey = "";
          const run = () => {
            frame = 0;
            const layout = opts.getLayout();
            if (layout.viewMode !== "paged") { if (lastKey !== "off") { lastKey = "off"; opts.onPages({ pages: 0, pageOf: [], starts: [] }); } return; }
            const m = measure(view, opts.getZoom());
            const box = pageBox(layout);
            const result = paginate(m.heights.map((h, i) => ({ height: h, breakAfter: m.breakAfter[i] })), box.contentHeight);
            const key = JSON.stringify([layout, result.breaks, result.pages, Math.round(result.lastUsed)]);
            if (key === lastKey && pagedKey.getState(view.state)?.result) return;
            lastKey = key;
            view.dispatch(view.state.tr.setMeta(pagedKey, { key: String(key.length) + ":" + result.pages, result, starts: m.starts }).setMeta("addToHistory", false));
            opts.onPages({ pages: result.pages, pageOf: result.pageOf, starts: m.starts });
          };
          const schedule = () => { if (!frame) frame = requestAnimationFrame(run); };
          const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
          ro?.observe(view.dom);
          schedule();
          return {
            update: (_v, prevState) => { if (prevState.doc !== view.state.doc || !pagedKey.getState(view.state)?.result) schedule(); },
            destroy: () => { if (frame) cancelAnimationFrame(frame); ro?.disconnect(); },
          };
        },
      }),
    ];
  },
});

/** Ask the plugin to measure again (layout, zoom or fonts changed). */
export function repaginate(view: EditorView) {
  view.dispatch(view.state.tr.setMeta(pagedKey, { key: "reset", result: null, starts: [] }).setMeta("addToHistory", false));
}
