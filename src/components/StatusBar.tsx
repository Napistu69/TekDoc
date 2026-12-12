import type { TextStats } from "../lib/stats";
import type { ViewMode } from "../lib/layout";
import { Icon } from "./Icon";

export function StatusBar({ stats, sel, page, pages, viewMode, zoom, saveState, message, onZoom, onView }: {
  stats: TextStats; sel: TextStats | null; page: number; pages: number; viewMode: ViewMode; zoom: number; saveState: string; message: string; onZoom(z: number): void; onView(v: ViewMode): void;
}) {
  const fmt = (n: number) => n.toLocaleString();
  return (
    <div className="status" role="status">
      <span className="st-stats">
        <span><b>{fmt(stats.words)}</b> words</span>
        <span><b>{fmt(stats.characters)}</b> characters</span>
        {sel && sel.characters > 0 ? <span className="st-sel">{fmt(sel.words)} words, {fmt(sel.characters)} characters selected</span> : null}
      </span>
      <span className="st-msg ellipsis">{message}</span>
      {viewMode === "paged" && pages > 0 ? <span className="st-page">Page {page} of {pages}</span> : null}
      <button className="st-btn" title="Switch Pageless / Paged" onClick={() => onView(viewMode === "paged" ? "pageless" : "paged")}><Icon name={viewMode === "paged" ? "page" : "pageless"} />{viewMode === "paged" ? "Paged" : "Pageless"}</button>
      <span className="st-zoom">
        <button className="icon-btn tiny ghost" aria-label="Zoom out" title="Zoom out (Ctrl+-)" onClick={() => onZoom(zoom - 0.1)}><Icon name="minus" /></button>
        <button className="st-btn" title="Reset zoom (Ctrl+0)" onClick={() => onZoom(1)}>{Math.round(zoom * 100)}%</button>
        <button className="icon-btn tiny ghost" aria-label="Zoom in" title="Zoom in (Ctrl+=)" onClick={() => onZoom(zoom + 0.1)}><Icon name="plus" /></button>
      </span>
      <span className="st-saved">{saveState}</span>
    </div>
  );
}
