import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

export type MenuItem = { label: string; icon?: string; kbd?: string; onClick(): void; disabled?: boolean; danger?: boolean } | "sep" | { heading: string };

/** A small dropdown menu. Closes on outside click, Esc, or picking an item. */
export function Menu({ label, icon, items, title, className }: { label?: string; icon?: string; items: MenuItem[]; title: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className={"menu " + (className ?? "")} ref={ref}>
      <button className={"tool" + (label ? " tool-label" : "") + (open ? " on" : "")} title={title} aria-label={title} aria-haspopup="menu" aria-expanded={open} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(!open)}>
        {icon ? <Icon name={icon} /> : null}{label ? <span>{label}</span> : null}<Icon name="down" />
      </button>
      {open ? (
        <div className="menu-pop glass" role="menu">
          {items.map((it, i) => {
            if (it === "sep") return <div key={i} className="menu-sep" />;
            if ("heading" in it) return <div key={i} className="menu-head">{it.heading}</div>;
            return (
              <button key={i} role="menuitem" className={"menu-item" + (it.danger ? " danger" : "")} disabled={it.disabled} onMouseDown={(e) => e.preventDefault()} onClick={() => { setOpen(false); it.onClick(); }}>
                <span className="mi-icon">{it.icon ? <Icon name={it.icon} /> : null}</span>
                <span className="mi-label ellipsis">{it.label}</span>
                {it.kbd ? <kbd>{it.kbd}</kbd> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
