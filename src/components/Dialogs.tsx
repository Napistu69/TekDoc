import { useEffect, useState } from "react";
import type { Api } from "../lib/api";
import { LINKS, VERSION, checkForUpdate } from "../lib/api";
import type { Settings, SnapshotMeta } from "../lib/types";
import { FONT_FAMILIES, MAX_FONT, MIN_FONT, THEMES, normalizeSettings, resolveTheme } from "../lib/theme";
import { PAGE_SIZES, layoutProblems, normalizeLayout, pageMm, type Layout, type PageSize } from "../lib/layout";
import type { FidelityReport } from "../io/docxImport";
import { fmtWhen } from "../lib/format";
import { Modal } from "./Modal";
import { Icon } from "./Icon";

// ---------------- Settings ----------------
export function SettingsDialog({ settings, onSave, onClose }: { settings: Settings; onSave(s: Settings): void; onClose(): void }) {
  const [s, setS] = useState<Settings>(settings);
  const set = (patch: Partial<Settings>) => { const next = normalizeSettings({ ...s, ...patch }); setS(next); onSave(next); };
  const setCustom = (k: keyof Settings["custom"], v: string | null) => set({ custom: { ...s.custom, [k]: v } });
  const now = resolveTheme(s);
  const current = { text: now.text, accent: now.accent, background: now.bg2, button: now.button };
  return (
    <Modal title="Settings" onClose={onClose} wide>
      <section className="set-group">
        <h3>Look</h3>
        <div className="theme-cards">
          {Object.entries(THEMES).map(([k, t]) => (
            <button key={k} className={"theme-card" + (s.theme === k ? " on" : "")} aria-pressed={s.theme === k} onClick={() => set({ theme: k, custom: { text: null, accent: null, background: null, button: null } })}
              style={{ background: "linear-gradient(150deg, " + t.vars.bg1 + ", " + t.vars.bg2 + " 55%, " + t.vars.bg3 + ")", color: t.vars.text }}>
              <span className="tc-chip" style={{ background: t.vars.button, color: t.vars.buttonText }}>Aa</span>{t.label}
            </button>
          ))}
        </div>
        <div className="color-row">
          {(["text", "accent", "background", "button"] as const).map((k) => (
            <label key={k} className="pick">
              <span>{k === "text" ? "Text" : k === "accent" ? "Accent" : k === "background" ? "Background" : "Buttons"}</span>
              <input type="color" value={s.custom[k] ?? current[k]} onChange={(e) => setCustom(k, e.target.value)} aria-label={k + " colour"} />
              {s.custom[k] ? <button className="btn ghost small" onClick={() => setCustom(k, null)}>Reset</button> : <span className="muted small">theme</span>}
            </label>
          ))}
        </div>
        <div className="form-row">
          <label>App font
            <select value={s.fontFamily} onChange={(e) => set({ fontFamily: e.target.value })}>{FONT_FAMILIES.map((f) => <option key={f}>{f}</option>)}</select>
          </label>
          <label>App text size <b>{s.fontSize}px</b>
            <input type="range" min={MIN_FONT} max={MAX_FONT} value={s.fontSize} onChange={(e) => set({ fontSize: Number(e.target.value) })} />
          </label>
          <label className="check"><input type="checkbox" checked={s.spellcheck} onChange={(e) => set({ spellcheck: e.target.checked })} /> Spell check while I type</label>
        </div>
        <p className="hint">These change TekDoc's own look. Your document's fonts and sizes are set with the toolbar and stay the same on every computer.</p>
      </section>
      <section className="set-group">
        <h3>Safety net</h3>
        <label className="check"><input type="checkbox" checked={s.autosave} onChange={(e) => set({ autosave: e.target.checked })} /> Autosave my document while I work (only files already saved as .tkdoc)</label>
        <div className="form-row">
          <label className="inline">Autosave every <input type="number" min={5} max={600} value={s.autosaveSeconds} onChange={(e) => set({ autosaveSeconds: Number(e.target.value) || 30 })} /> seconds</label>
          <label className="inline">Keep a version every <input type="number" min={1} max={240} value={s.snapshotMinutes} onChange={(e) => set({ snapshotMinutes: Number(e.target.value) || 10 })} /> minutes when something changed</label>
          <label className="inline">Keep the last <input type="number" min={5} max={500} value={s.snapshotKeep} onChange={(e) => set({ snapshotKeep: Number(e.target.value) || 40 })} /> automatic versions</label>
        </div>
        <p className="hint">Versions live inside the document (its history/ folder), so they travel with it. Versions you name with “Save version” are never deleted automatically.</p>
      </section>
      <section className="set-group">
        <h3>Updates</h3>
        <label className="check"><input type="checkbox" checked={s.updateCheck} onChange={(e) => set({ updateCheck: e.target.checked })} /> Check GitHub for a newer TekDoc when I start the app</label>
        <p className="hint">Off unless you switch it on. When on, TekDoc asks github.com for the latest release number of Napistu69/TekDoc and nothing else. No data about you or your documents is ever sent.</p>
      </section>
    </Modal>
  );
}

// ---------------- About ----------------
export function AboutDialog({ api, onClose }: { api: Api; onClose(): void }) {
  const [update, setUpdate] = useState("");
  const check = async () => {
    setUpdate("Checking…");
    try { const u = await checkForUpdate(VERSION); setUpdate(u ? "Version " + u.latest + " is out." : "You have the latest version."); }
    catch { setUpdate("Could not reach GitHub."); }
  };
  return (
    <Modal title="About" onClose={onClose}>
      <div className="about">
        <img src="/icon.png" alt="" className="about-icon" />
        <div className="brand brand-lg"><span className="tek">Tek</span><span className="doc">Doc</span></div>
        <p className="muted">Version {VERSION} · MIT licence</p>
        <p>A word processor that works offline and keeps your documents yours. Writes, prints and saves; opens Word (.docx) and Markdown; exports Word, PDF, Markdown and web pages. No accounts, no tracking, no internet needed.</p>
        <p className="hint">Editor: Tiptap and ProseMirror (MIT). Word export: docx (MIT). Word import: mammoth (BSD-2). App shell: Tauri (MIT/Apache-2.0). Full list in NOTICE.</p>
        <div className="row-btns center">
          <button className="btn" onClick={() => void api.openUrl(LINKS.github)}>GitHub</button>
          <button className="btn ghost" onClick={() => void api.openUrl(LINKS.overseer)}>overseer.ae</button>
          <button className="btn ghost" onClick={() => void check()}>Check for updates</button>
        </div>
        {update ? <p className="hint">{update}</p> : null}
        <p className="hint">Part of the TekTribe ecosystem. This is the Tek, for the Tribe.</p>
      </div>
    </Modal>
  );
}

// ---------------- Page setup ----------------
export function PageSetupDialog({ layout, onApply, onClose }: { layout: Layout; onApply(l: Layout): void; onClose(): void }) {
  const [l, setL] = useState<Layout>(layout);
  const [unit, setUnit] = useState<"in" | "mm">(layout.pageSize === "letter" || layout.pageSize === "legal" ? "in" : "mm");
  const f = unit === "in" ? 25.4 : 1;
  const set = (patch: Partial<Layout>) => setL(normalizeLayout({ ...l, ...patch }));
  const margin = (k: keyof Layout["margins"], v: string) => set({ margins: { ...l.margins, [k]: (Number(v) || 0) * f } });
  const shown = (mm: number) => (unit === "in" ? Math.round((mm / 25.4) * 100) / 100 : Math.round(mm * 10) / 10);
  const dims = pageMm(l);
  const problems = layoutProblems(l);
  const aspect = dims.w / dims.h;
  return (
    <Modal title="Page setup" onClose={onClose} wide>
      <div className="setup-grid">
        <div className="form-col">
          <div className="form-row">
            <label>Paper size
              <select value={l.pageSize} onChange={(e) => set({ pageSize: e.target.value as PageSize })}>
                {(Object.keys(PAGE_SIZES) as PageSize[]).map((k) => <option key={k} value={k}>{PAGE_SIZES[k].label}</option>)}
              </select>
            </label>
            <div className="seg" role="group" aria-label="Orientation">
              <button className={l.orientation === "portrait" ? "on" : ""} onClick={() => set({ orientation: "portrait" })}>Portrait</button>
              <button className={l.orientation === "landscape" ? "on" : ""} onClick={() => set({ orientation: "landscape" })}>Landscape</button>
            </div>
          </div>
          <div className="form-row">
            <span className="muted small">Margins in</span>
            <div className="seg" role="group" aria-label="Units">
              <button className={unit === "in" ? "on" : ""} onClick={() => setUnit("in")}>inches</button>
              <button className={unit === "mm" ? "on" : ""} onClick={() => setUnit("mm")}>mm</button>
            </div>
          </div>
          <div className="form-row margins">
            {(["top", "bottom", "left", "right"] as const).map((k) => (
              <label key={k}>{k[0].toUpperCase() + k.slice(1)}
                <input type="number" step={unit === "in" ? 0.05 : 1} min={0} value={shown(l.margins[k])} onChange={(e) => margin(k, e.target.value)} />
              </label>
            ))}
          </div>
          <label>Header (top of every page)
            <input type="text" value={l.header} placeholder="e.g. Harvest Plan — {page}" onChange={(e) => set({ header: e.target.value })} />
          </label>
          <label>Footer (bottom of every page)
            <input type="text" value={l.footer} placeholder="e.g. Page {page} of {pages}" onChange={(e) => set({ footer: e.target.value })} />
          </label>
          <p className="hint">Use <code>{"{page}"}</code> for the page number and <code>{"{pages}"}</code> for the total. Headers and footers show in Paged view, print, PDF and Word export. Press Ctrl+Enter in the document for a page break.</p>
          {problems.map((p) => <p key={p} className="warn-text small">{p}</p>)}
        </div>
        <div className="setup-preview" aria-hidden="true">
          <div className="mini-page" style={{ aspectRatio: String(aspect), width: aspect >= 1 ? "100%" : 100 * aspect + "%" }}>
            <div className="mini-content" style={{ top: (l.margins.top / dims.h) * 100 + "%", bottom: (l.margins.bottom / dims.h) * 100 + "%", left: (l.margins.left / dims.w) * 100 + "%", right: (l.margins.right / dims.w) * 100 + "%" }} />
          </div>
          <p className="hint">{Math.round(dims.w)} × {Math.round(dims.h)} mm</p>
        </div>
      </div>
      <div className="row-btns">
        <button className="btn" onClick={() => { onApply(l); onClose(); }}>Apply</button>
        <button className="btn ghost" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}

// ---------------- Link ----------------
export function normalizeHref(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  if (/^(https?:|mailto:)/i.test(v)) return v;
  if (/^[\w.+-]+@[\w-]+\.[\w.-]+$/.test(v)) return "mailto:" + v;
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return null;
  return "https://" + v.replace(/^\/+/, "");
}

export function LinkDialog({ initialHref, initialText, hasSelection, onApply, onRemove, onClose }: { initialHref: string; initialText: string; hasSelection: boolean; onApply(href: string, text: string): void; onRemove(): void; onClose(): void }) {
  const [href, setHref] = useState(initialHref);
  const [text, setText] = useState(initialText);
  const ok = normalizeHref(href);
  return (
    <Modal title={initialHref ? "Edit link" : "Insert link"} onClose={onClose}>
      <form className="form-col" onSubmit={(e) => { e.preventDefault(); if (ok) { onApply(ok, text); onClose(); } }}>
        <label>Web address or email<input type="text" autoFocus value={href} placeholder="overseer.ae" onChange={(e) => setHref(e.target.value)} /></label>
        {!hasSelection ? <label>Text to show<input type="text" value={text} placeholder="(the address)" onChange={(e) => setText(e.target.value)} /></label> : null}
        {href && !ok ? <p className="warn-text small">Only web (http, https) and email links are allowed.</p> : null}
        <p className="hint">Ctrl+click a link in the document to open it in your browser.</p>
        <div className="row-btns">
          <button className="btn" type="submit" disabled={!ok}>{initialHref ? "Update" : "Insert"}</button>
          {initialHref ? <button className="btn ghost danger" type="button" onClick={() => { onRemove(); onClose(); }}>Remove link</button> : null}
          <button className="btn ghost" type="button" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}

// ---------------- Image alt text ----------------
export function ImageAltDialog({ alt, width, onApply, onClose }: { alt: string; width: string | null; onApply(alt: string, width: string | null): void; onClose(): void }) {
  const [a, setA] = useState(alt);
  const [w, setW] = useState<string | null>(width);
  return (
    <Modal title="Image" onClose={onClose}>
      <form className="form-col" onSubmit={(e) => { e.preventDefault(); onApply(a.trim(), w); onClose(); }}>
        <label>Alt text (describes the image for screen readers and when it can't be shown)
          <textarea rows={3} autoFocus value={a} onChange={(e) => setA(e.target.value)} placeholder="e.g. Map of the north field with four rows of squash" />
        </label>
        <div className="form-row">
          <span className="muted small">Width</span>
          <div className="seg" role="group" aria-label="Image width">
            {[null, "25%", "50%", "75%", "100%"].map((v) => <button type="button" key={v ?? "auto"} className={w === v ? "on" : ""} onClick={() => setW(v)}>{v ?? "Original"}</button>)}
          </div>
        </div>
        <div className="row-btns"><button className="btn" type="submit">Apply</button><button className="btn ghost" type="button" onClick={onClose}>Cancel</button></div>
      </form>
    </Modal>
  );
}

// ---------------- Save version ----------------
export function SaveVersionDialog({ onSave, onClose }: { onSave(label: string): void; onClose(): void }) {
  const [label, setLabel] = useState("");
  return (
    <Modal title="Save version" onClose={onClose}>
      <form className="form-col" onSubmit={(e) => { e.preventDefault(); onSave(label.trim()); onClose(); }}>
        <label>Name (optional)<input type="text" autoFocus maxLength={120} value={label} placeholder="e.g. Sent to the council" onChange={(e) => setLabel(e.target.value)} /></label>
        <p className="hint">A copy of the document as it is right now goes into its history. Named versions are kept forever; you can restore any of them from Version history.</p>
        <div className="row-btns"><button className="btn" type="submit">Save version</button><button className="btn ghost" type="button" onClick={onClose}>Cancel</button></div>
      </form>
    </Modal>
  );
}

// ---------------- Fidelity report ----------------
export function FidelityDialog({ report, onClose }: { report: FidelityReport; onClose(): void }) {
  const warns = report.items.filter((i) => i.level === "warn");
  const infos = report.items.filter((i) => i.level === "info");
  return (
    <Modal title="Fidelity report" onClose={onClose} wide>
      <p>What changed when <b>{report.file}</b> came into TekDoc. Your original file was not touched.</p>
      {report.items.length === 0 ? <p className="hint">Nothing was lost or simplified.</p> : null}
      {warns.length ? <h3>Simplified or left out</h3> : null}
      <ul className="report-list">
        {warns.map((i, k) => <li key={"w" + k} className="warn"><Icon name="warn" /><span>{i.label}{i.count && i.count > 1 ? <span className="muted"> ({i.count}×)</span> : null}</span></li>)}
      </ul>
      {infos.length ? <h3>Kept, with small changes</h3> : null}
      <ul className="report-list">
        {infos.map((i, k) => <li key={"i" + k}><Icon name="check" /><span>{i.label}{i.count && i.count > 1 ? <span className="muted"> ({i.count}×)</span> : null}</span></li>)}
      </ul>
      <p className="hint">Tip: Save as .tkdoc to keep everything exactly as you see it now. Use Export → Word (.docx) when you need to send a Word file.</p>
      <div className="row-btns"><button className="btn" onClick={onClose}>Got it</button></div>
    </Modal>
  );
}

// ---------------- Version history ----------------
export function HistoryDrawer({ api, path, onPreview, onRestore, onSaveVersion, onClose }: { api: Api; path: string | null; onPreview(m: SnapshotMeta): void; onRestore(m: SnapshotMeta): void; onSaveVersion(): void; onClose(): void }) {
  const [list, setList] = useState<SnapshotMeta[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!path) { setList([]); return; }
    api.snapshotList(path).then(setList).catch((e) => setErr(String(e)));
  }, [api, path]);
  return (
    <aside className="drawer glass" aria-label="Version history">
      <div className="modal-head">
        <h2>Version history</h2>
        <button className="icon-btn ghost" aria-label="Close" title="Close" onClick={onClose}><Icon name="close" /></button>
      </div>
      <div className="pad">
        <button className="btn small" disabled={!path} onClick={onSaveVersion}><Icon name="bookmark" />Save version…</button>
        {!path ? <p className="hint">Save the document as .tkdoc first. Versions are kept inside the document.</p> : null}
        {err ? <p className="warn-text small">{err}</p> : null}
      </div>
      <ul className="snap-list">
        {list === null ? <li className="hint pad">Loading…</li> : list.length === 0 && path ? <li className="hint pad">No versions yet. TekDoc keeps one every few minutes while you work.</li> : null}
        {(list ?? []).map((m) => (
          <li key={m.id} className="snap">
            <div className="snap-info">
              <b className="ellipsis">{m.label || (m.reason === "auto" ? "Automatic" : m.reason === "before-restore" ? "Before restore" : "Version")}</b>
              <span className="muted small">{fmtWhen(m.created)} · {m.words.toLocaleString()} words</span>
            </div>
            <div className="row-btns">
              <button className="btn ghost small" onClick={() => onPreview(m)}>View</button>
              <button className="btn small" onClick={() => onRestore(m)}>Restore</button>
            </div>
          </li>
        ))}
      </ul>
    </aside>
  );
}

export function PreviewDialog({ title, html, onRestore, onClose }: { title: string; html: string; onRestore(): void; onClose(): void }) {
  return (
    <Modal title={title} onClose={onClose} wide className="preview-modal">
      <div className="preview-paper tekdoc" dangerouslySetInnerHTML={{ __html: html }} />
      <div className="row-btns"><button className="btn" onClick={() => { onRestore(); onClose(); }}>Restore this version</button><button className="btn ghost" onClick={onClose}>Close</button></div>
    </Modal>
  );
}
