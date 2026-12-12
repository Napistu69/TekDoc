import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { Placeholder } from "@tiptap/extensions";
import { EditorState, Selection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import type { JSONContent } from "@tiptap/core";
import { getApi, checkForUpdate, LINKS, VERSION, type Api } from "./lib/api";
import { applyTheme, DEFAULT_SETTINGS, normalizeSettings } from "./lib/theme";
import type { Settings, SnapshotMeta, WirePart } from "./lib/types";
import { assets } from "./lib/assets";
import { b64ToBytes, bytesToB64 } from "./lib/b64";
import { EMPTY_DOC, newModel, parseBundle, referencedAssets, serializeBundle, stableStringify, type BundlePart, type DocModel } from "./lib/bundle";
import { fillTemplate, mmToIn, normalizeLayout, pageBox, pageMm, printCss, type Layout, type ViewMode } from "./lib/layout";
import { stylesCss } from "./lib/styles";
import { textStats, type TextStats } from "./lib/stats";
import { baseName, dirName, stem, withExt } from "./lib/format";
import { docExtensions } from "./editor/extensions";
import { adoptImages } from "./editor/image";
import { FindReplace } from "./editor/find";
import { Paged, repaginate } from "./editor/paged";
import { CONTENT_CSS, docBodyHtml, docToHtml } from "./io/htmlExport";
import { docToMarkdown, markdownToDoc } from "./io/markdown";
import { docToDocx } from "./io/docxExport";
import { importDocx, reportSummary, type FidelityReport } from "./io/docxImport";
import { TitleBar } from "./components/TitleBar";
import { Toolbar } from "./components/Toolbar";
import { FindBar } from "./components/FindBar";
import { Outline } from "./components/Outline";
import { StatusBar } from "./components/StatusBar";
import { Banner, Modal } from "./components/Modal";
import type { MenuItem } from "./components/Menu";
import { AboutDialog, FidelityDialog, HistoryDrawer, ImageAltDialog, LinkDialog, PageSetupDialog, PreviewDialog, SaveVersionDialog, SettingsDialog } from "./components/Dialogs";

export const PRINT_APP_CSS = [
  "html, body, #root, .app, .shell, .workspace, .doc-scroll, .doc-col { height: auto !important; overflow: visible !important; display: block !important; background: #fff !important; padding: 0 !important; margin: 0 !important; position: static !important; }",
  ".titlebar, .toolbar, .findbar, .outline, .drawer, .status, .banner, .backdrop, .pg-break, .pg-first-head, .menu-pop, .ProseMirror-gapcursor, .column-resize-handle { display: none !important; }",
  ".paper { width: auto !important; padding: 0 !important; margin: 0 !important; box-shadow: none !important; zoom: 1 !important; min-height: 0 !important; border: 0 !important; border-radius: 0 !important; }",
  ".find-hit { background: none !important; } .ProseMirror-selectednode { outline: none !important; } .tekdoc p.is-editor-empty::before { content: none !important; }",
  ".tekdoc .page-break { break-after: page; border: 0 !important; height: 0; margin: 0 !important; } .tekdoc .page-break::after { content: none !important; }",
  ".tekdoc .tableWrapper { overflow: visible !important; }",
  "body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }",
].join("\n");

type DocMeta = Omit<DocModel, "content">;
type Prompt = { title: string; text: string; resolve(v: "save" | "discard" | "cancel"): void };
type ModalName = null | "settings" | "about" | "setup" | "link" | "image" | "version" | "fidelity";

const toWire = (parts: BundlePart[]): WirePart[] => parts.map((p) => (p.text !== undefined ? { name: p.name, text: p.text } : { name: p.name, b64: bytesToB64(p.bytes ?? new Uint8Array()) }));
const fromWire = (parts: WirePart[]): BundlePart[] => parts.map((p) => (p.text !== undefined ? { name: p.name, text: p.text } : { name: p.name, bytes: b64ToBytes(p.b64 ?? "") }));
const joinPath = (dir: string, rel: string) => (dir ? dir + (dir.includes("\\") ? "\\" : "/") : "") + rel.replace(/^\.\//, "").replace(/\//g, dir.includes("\\") ? "\\" : "/");
const isImagePath = (p: string) => /\.(png|jpe?g|gif|webp|bmp)$/i.test(p);
const isDocPath = (p: string) => /\.(tkdoc|docx|md|markdown)[\\/]?$/i.test(p);
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function resetHistory(editor: Editor) {
  const s = editor.state;
  editor.view.updateState(EditorState.create({ doc: s.doc, plugins: s.plugins, selection: Selection.atStart(s.doc) }));
}

export default function App() {
  const [api, setApi] = useState<Api | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  useEffect(() => {
    void getApi().then(async (a) => {
      const s = normalizeSettings(await a.getSettings().catch(() => DEFAULT_SETTINGS));
      applyTheme(s);
      setSettings(s);
      setApi(a);
    });
  }, []);
  const save = useCallback((s: Settings) => { applyTheme(s); setSettings(s); void api?.setSettings(s); }, [api]);
  if (!api) return <div className="app loading"><div className="brand brand-md"><span className="tek">Tek</span><span className="doc">Doc</span></div></div>;
  return <Workspace api={api} settings={settings} onSettings={save} />;
}

function Workspace({ api, settings, onSettings }: { api: Api; settings: Settings; onSettings(s: Settings): void }) {
  const fresh = useMemo(() => newModel(), []);
  const [meta, setMeta] = useState<DocMeta>(() => ({ manifest: fresh.manifest, styles: fresh.styles, layout: fresh.layout, comments: fresh.comments }));
  const [path, setPath] = useState<string | null>(null);
  const [folder, setFolder] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState("");
  const [modal, setModal] = useState<ModalName>(null);
  const [find, setFind] = useState<false | "find" | "replace">(false);
  const [history, setHistory] = useState(false);
  const [preview, setPreview] = useState<{ meta: SnapshotMeta; html: string } | null>(null);
  const [report, setReport] = useState<FidelityReport | null>(null);
  const [banner, setBanner] = useState<{ tone: "warn" | "info"; text: string; action?: { label: string; run(): void } } | null>(null);
  const [message, setMessage] = useState("");
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [pagesInfo, setPagesInfo] = useState<{ pages: number; pageOf: number[]; starts: number[] }>({ pages: 0, pageOf: [], starts: [] });
  const [zoom, setZoom] = useState(1);
  const [stats, setStats] = useState<TextStats>({ words: 0, characters: 0, charactersNoSpaces: 0 });
  const [sel, setSel] = useState<TextStats | null>(null);
  const [selFrom, setSelFrom] = useState(0);

  const layoutRef = useRef<Layout>(meta.layout);
  const zoomRef = useRef(1);
  const rev = useRef(0);
  const savedRev = useRef(0);
  const saving = useRef(false);
  const lastSnap = useRef("");
  const statsTimer = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const live = useRef({ path, folder, settings, meta, api });
  live.current = { path, folder, settings, meta, api };

  const flash = useCallback((m: string) => { setMessage(m); window.setTimeout(() => setMessage((cur) => (cur === m ? "" : cur)), 6000); }, []);
  const fail = useCallback((what: string, e: unknown) => setBanner({ tone: "warn", text: what + ": " + errText(e) }), []);

  const insertImages = useCallback((view: EditorView, list: { bytes: Uint8Array; name: string; type?: string }[], pos?: number) => {
    let tr = view.state.tr;
    for (const f of list) {
      try {
        const node = view.state.schema.nodes.image.create({ src: assets.add(f.bytes, f.type), alt: stem(f.name) });
        if (pos !== undefined) tr = tr.replaceRangeWith(pos, pos, node); else tr = tr.replaceSelectionWith(node);
      } catch (e) { flash(errText(e)); }
    }
    if (tr.docChanged) view.dispatch(tr.scrollIntoView());
  }, [flash]);

  const readFiles = (files: File[]) => Promise.all(files.map(async (f) => ({ bytes: new Uint8Array(await f.arrayBuffer()), name: f.name, type: f.type })));

  const editor = useEditor({
    extensions: [
      ...docExtensions({ resizableTables: true }),
      Placeholder.configure({ placeholder: "Start writing… (type # for a heading, - for a list, > for a quote)" }),
      FindReplace,
      Paged.configure({ getLayout: () => layoutRef.current, getZoom: () => zoomRef.current, onPages: (p) => setPagesInfo(p) }),
    ],
    content: EMPTY_DOC,
    editorProps: {
      attributes: { class: "tekdoc", spellcheck: "true" },
      transformPastedHTML: (html) => adoptImages(html),
      handlePaste: (view, event) => {
        const files = Array.from(event.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
        if (!files.length) return false;
        void readFiles(files).then((l) => insertImages(view, l));
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved) return false;
        const files = Array.from(event.dataTransfer?.files ?? []).filter((f) => f.type.startsWith("image/"));
        if (!files.length) return false;
        const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
        void readFiles(files).then((l) => insertImages(view, l, pos));
        return true;
      },
      handleClick: (view, pos, event) => {
        if (!(event.ctrlKey || event.metaKey)) return false;
        const link = view.state.doc.resolve(pos).marks().find((m) => m.type.name === "link");
        if (!link) return false;
        void live.current.api.openUrl(String(link.attrs.href));
        return true;
      },
    },
    onUpdate: ({ editor: e }) => {
      rev.current++;
      setDirty(rev.current !== savedRev.current);
      window.clearTimeout(statsTimer.current);
      statsTimer.current = window.setTimeout(() => setStats(textStats(e.state.doc.textBetween(0, e.state.doc.content.size, "\n", " "))), 150);
    },
    onSelectionUpdate: ({ editor: e }) => {
      const { from, to, empty } = e.state.selection;
      setSelFrom(from);
      setSel(empty ? null : textStats(e.state.doc.textBetween(from, to, "\n", " ")));
    },
  });

  // ---------- loading and saving ----------
  const load = useCallback((model: DocModel, opts: { path: string | null; folder: boolean; bundleAssets?: Map<string, Uint8Array> }) => {
    if (!editor) return;
    if (opts.bundleAssets) { assets.clear(); for (const [r, b] of opts.bundleAssets) assets.put(r, b); }
    const { content, ...rest } = model;
    layoutRef.current = rest.layout;
    setMeta(rest);
    editor.commands.setContent(content, { emitUpdate: false });
    resetHistory(editor);
    rev.current = 0;
    const isEmpty = JSON.stringify(content) === JSON.stringify(EMPTY_DOC);
    savedRev.current = opts.path || isEmpty ? 0 : -1;
    setDirty(rev.current !== savedRev.current);
    setPath(opts.path);
    setFolder(opts.folder);
    lastSnap.current = stableStringify(content);
    setStats(textStats(editor.state.doc.textBetween(0, editor.state.doc.content.size, "\n", " ")));
    setSaveState(opts.path ? "Saved" : "");
    repaginate(editor.view);
  }, [editor]);

  const currentModel = useCallback((title?: string): DocModel => {
    const m = live.current.meta;
    return { ...m, manifest: { ...m.manifest, title: title ?? m.manifest.title, modified: new Date().toISOString() }, content: editor!.getJSON() };
  }, [editor]);

  const remember = useCallback((p: string) => {
    const s = live.current.settings;
    onSettings({ ...s, recent: [p, ...s.recent.filter((x) => x !== p)].slice(0, 12) });
  }, [onSettings]);

  const saveTo = useCallback(async (target: string, asFolder: boolean, silent = false): Promise<boolean> => {
    if (!editor || saving.current) return false;
    saving.current = true;
    const startRev = rev.current;
    try {
      const cur = live.current.meta.manifest.title;
      const model = currentModel(!cur || cur === "Untitled" ? stem(target) : cur);
      setSaveState(silent ? "Autosaving…" : "Saving…");
      await api.saveBundle(target, asFolder, toWire(serializeBundle(model, (r) => assets.get(r)?.bytes)));
      setMeta((m) => ({ ...m, manifest: model.manifest }));
      const changedPath = target !== live.current.path;
      setPath(target);
      setFolder(asFolder);
      savedRev.current = startRev;
      setDirty(rev.current !== startRev);
      setSaveState("Saved " + new Date().toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }));
      if (changedPath) remember(target);
      if (!silent) flash("Saved " + baseName(target) + (asFolder ? " (folder)" : ""));
      return true;
    } catch (e) {
      setSaveState("Not saved");
      fail("Could not save", e);
      return false;
    } finally {
      saving.current = false;
    }
  }, [api, editor, currentModel, remember, flash, fail]);

  const saveAs = useCallback(async (asFolder: boolean): Promise<boolean> => {
    const name = (stem(live.current.path ?? "") || live.current.meta.manifest.title || "Untitled").replace(/[\\/:*?"<>|]/g, "-") + ".tkdoc";
    const target = await api.pickSave(name, "tkdoc");
    if (!target) return false;
    return saveTo(withExt(target, "tkdoc"), asFolder);
  }, [api, saveTo]);

  const saveNow = useCallback(async (): Promise<boolean> => {
    const { path: p, folder: f } = live.current;
    return p ? saveTo(p, f) : saveAs(false);
  }, [saveTo, saveAs]);

  const ask = useCallback((title: string, text: string) => new Promise<"save" | "discard" | "cancel">((resolve) => setPrompt({ title, text, resolve })), []);

  /** True when it's fine to replace the open document. */
  const confirmDiscard = useCallback(async (why: string): Promise<boolean> => {
    if (rev.current === savedRev.current) return true;
    const name = live.current.path ? baseName(live.current.path) : live.current.meta.manifest.title || "Untitled";
    const r = await ask("Unsaved changes", "Save changes to " + name + " before " + why + "?");
    if (r === "cancel") return false;
    if (r === "discard") return true;
    return saveNow();
  }, [ask, saveNow]);

  const newDoc = useCallback(async () => {
    if (!(await confirmDiscard("starting a new document"))) return;
    assets.clear();
    setReport(null);
    setBanner(null);
    load(newModel(), { path: null, folder: false });
  }, [confirmDiscard, load]);

  const openPath = useCallback(async (p: string) => {
    if (!editor) return;
    if (!(await confirmDiscard("opening another document"))) return;
    try {
      const kind = await api.pathKind(p);
      setReport(null);
      setBanner(null);
      if (kind === "tkdoc" || kind === "tkdoc-folder") {
        const b = await api.openBundle(p);
        const parsed = parseBundle(fromWire(b.parts));
        load(parsed.model, { path: p, folder: b.folder, bundleAssets: parsed.assets });
        if (parsed.warnings.length) setBanner({ tone: "warn", text: parsed.warnings.join(" ") });
        remember(p);
      } else if (kind === "docx") {
        const bytes = await api.readFile(p);
        assets.clear();
        const r = await importDocx(bytes, baseName(p), assets);
        const m = newModel(stem(p));
        m.content = r.content;
        m.layout = { ...r.layout, viewMode: live.current.meta.layout.viewMode };
        load(m, { path: null, folder: false });
        setReport(r.report);
        setBanner({ tone: r.report.items.some((i) => i.level === "warn") ? "warn" : "info", text: reportSummary(r.report) + " Save keeps it as a new .tkdoc; your .docx is untouched.", action: { label: "Fidelity report", run: () => setModal("fidelity") } });
        remember(p);
      } else if (kind === "markdown") {
        const text = new TextDecoder().decode(await api.readFile(p));
        assets.clear();
        const dir = dirName(p);
        const content = await markdownToDoc(text, (rel) => api.readFile(joinPath(dir, rel)), assets);
        const m = newModel(stem(p));
        m.content = content;
        load(m, { path: null, folder: false });
        setBanner({ tone: "info", text: "Opened " + baseName(p) + " from Markdown. Save keeps it as a new .tkdoc; use Export → Markdown to write .md again." });
        remember(p);
      } else {
        setBanner({ tone: "warn", text: "TekDoc opens .tkdoc documents (file or folder), Word .docx and Markdown .md files. " + baseName(p) + " isn't one of those." });
      }
    } catch (e) {
      fail("Could not open " + baseName(p), e);
    }
  }, [api, editor, confirmDiscard, load, remember, fail]);

  const openDialog = useCallback(async () => { const p = await api.pickOpen(); if (p) await openPath(p); }, [api, openPath]);

  // ---------- export ----------
  const exportAs = useCallback(async (kind: "docx" | "md" | "html" | "pdf") => {
    if (!editor) return;
    const base = (stem(live.current.path ?? "") || live.current.meta.manifest.title || "Untitled").replace(/[\\/:*?"<>|]/g, "-");
    try {
      if (kind === "pdf" && !(await api.pdfSupported())) {
        flash("Choose “Save as PDF” (or “Microsoft Print to PDF”) in the print dialog.");
        window.print();
        return;
      }
      const target = await api.pickSave(base + "." + kind, kind);
      if (!target) return;
      const model = currentModel();
      if (kind === "docx") {
        const r = await docToDocx(model, assets);
        await api.writeFile(withExt(target, "docx"), r.bytes);
        if (r.warnings.length) setBanner({ tone: "warn", text: "Exported to Word with notes: " + r.warnings.join(" ") });
      } else if (kind === "md") {
        const out = withExt(target, "md");
        const dirNameForImages = stem(out) + "-assets";
        const used = [...referencedAssets(model.content)];
        const md = docToMarkdown(model.content, (ref) => dirNameForImages + "/" + ref.slice("assets/".length));
        await api.writeExport(out, new TextEncoder().encode(md), used.map((r) => ({ name: dirNameForImages + "/" + r.slice("assets/".length), bytes: assets.get(r)!.bytes })).filter((x) => x.bytes));
      } else if (kind === "html") {
        await api.writeFile(withExt(target, "html"), new TextEncoder().encode(docToHtml(model, assets)));
      } else {
        const l = model.layout;
        const dims = pageMm(l);
        const oldTitle = document.title;
        document.title = model.manifest.title || "Untitled";
        try {
          await api.exportPdf(withExt(target, "pdf"), { widthIn: mmToIn(dims.w), heightIn: mmToIn(dims.h), landscape: l.orientation === "landscape", marginTopIn: mmToIn(l.margins.top), marginRightIn: mmToIn(l.margins.right), marginBottomIn: mmToIn(l.margins.bottom), marginLeftIn: mmToIn(l.margins.left) });
        } finally { document.title = oldTitle; }
      }
      flash("Exported " + baseName(target));
    } catch (e) {
      fail("Export failed", e);
    }
  }, [api, editor, currentModel, flash, fail]);

  // ---------- versions ----------
  const takeSnapshot = useCallback(async (reason: "auto" | "manual" | "before-restore", label = ""): Promise<boolean> => {
    const { path: p, settings: s } = live.current;
    if (!p || !editor) return false;
    const content = stableStringify(editor.getJSON());
    if (reason === "auto" && content === lastSnap.current) return false;
    try {
      const words = textStats(editor.state.doc.textBetween(0, editor.state.doc.content.size, "\n", " ")).words;
      await api.snapshotCreate(p, content, stableStringify(live.current.meta.layout), label, reason, words, s.snapshotKeep);
      lastSnap.current = content;
      if (reason === "manual") flash("Version saved" + (label ? ": " + label : "") + ".");
      return true;
    } catch (e) {
      if (reason !== "auto") fail("Could not save the version", e);
      return false;
    }
  }, [api, editor, flash, fail]);

  const restore = useCallback(async (m: SnapshotMeta) => {
    const p = live.current.path;
    if (!p || !editor) return;
    try {
      const data = await api.snapshotRead(p, m.id);
      await takeSnapshot("before-restore", "Before restoring " + (m.label || m.created));
      const layout = normalizeLayout(data.layout);
      layoutRef.current = layout;
      setMeta((x) => ({ ...x, layout }));
      editor.commands.setContent(data.content as JSONContent, { emitUpdate: true });
      repaginate(editor.view);
      setHistory(false);
      flash("Restored the version from " + new Date(m.created).toLocaleString() + ". Ctrl+Z undoes it; Save keeps it.");
    } catch (e) { fail("Could not restore", e); }
  }, [api, editor, takeSnapshot, flash, fail]);

  const showPreview = useCallback(async (m: SnapshotMeta) => {
    const p = live.current.path;
    if (!p) return;
    try {
      const data = await api.snapshotRead(p, m.id);
      setPreview({ meta: m, html: docBodyHtml(data.content as JSONContent, (r) => assets.url(r)) });
    } catch (e) { fail("Could not open the version", e); }
  }, [api, fail]);

  // ---------- layout ----------
  const setLayout = useCallback((l: Layout) => {
    layoutRef.current = l;
    setMeta((m) => ({ ...m, layout: l }));
    rev.current++;
    setDirty(true);
    if (editor) repaginate(editor.view);
  }, [editor]);
  const setView = useCallback((v: ViewMode) => setLayout({ ...layoutRef.current, viewMode: v }), [setLayout]);
  const changeZoom = useCallback((z: number) => {
    const nz = Math.round(Math.min(2, Math.max(0.5, z)) * 10) / 10;
    zoomRef.current = nz;
    setZoom(nz);
  }, []);
  useEffect(() => { if (editor) repaginate(editor.view); }, [zoom, editor, meta.styles]);
  useEffect(() => { editor?.view.dom.setAttribute("spellcheck", settings.spellcheck ? "true" : "false"); }, [editor, settings.spellcheck]);

  // ---------- link and image dialogs ----------
  const linkInfo = () => {
    if (!editor) return { href: "", text: "", hasSelection: false };
    const { from, to, empty } = editor.state.selection;
    return { href: String(editor.getAttributes("link").href ?? ""), text: editor.state.doc.textBetween(from, to, " "), hasSelection: !empty };
  };
  const applyLink = (href: string, text: string) => {
    if (!editor) return;
    const { empty } = editor.state.selection;
    if (editor.isActive("link")) editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    else if (empty) editor.chain().focus().insertContent({ type: "text", text: text || href, marks: [{ type: "link", attrs: { href } }] }).run();
    else editor.chain().focus().setLink({ href }).run();
  };

  // ---------- timers: autosave and snapshots ----------
  useEffect(() => {
    if (!settings.autosave) return;
    const t = window.setInterval(() => {
      const { path: p, folder: f } = live.current;
      if (p && rev.current !== savedRev.current && !saving.current) void saveTo(p, f, true);
    }, settings.autosaveSeconds * 1000);
    return () => window.clearInterval(t);
  }, [settings.autosave, settings.autosaveSeconds, saveTo]);
  useEffect(() => {
    const t = window.setInterval(() => void takeSnapshot("auto"), settings.snapshotMinutes * 60000);
    return () => window.clearInterval(t);
  }, [settings.snapshotMinutes, takeSnapshot]);

  // ---------- startup, files from outside, window close ----------
  const started = useRef(false);
  useEffect(() => {
    if (!editor || started.current) return;
    started.current = true;
    void api.startupFile().then((p) => { if (p) void openPath(p); });
    if (settings.updateCheck) {
      void checkForUpdate(VERSION).then((u) => { if (u) setBanner({ tone: "info", text: "TekDoc " + u.latest + " is out.", action: { label: "Open GitHub", run: () => void api.openUrl(LINKS.github + "/releases") } }); }).catch(() => {});
    }
  }, [api, editor, openPath, settings.updateCheck]);

  useEffect(() => api.onOpenFiles((paths, at) => {
    const doc = paths.find(isDocPath);
    if (doc) { void openPath(doc); return; }
    const imgs = paths.filter(isImagePath);
    if (imgs.length && editor) {
      void Promise.all(imgs.map(async (p) => ({ bytes: await api.readFile(p), name: baseName(p) }))).then((list) => {
        const pos = at ? editor.view.posAtCoords({ left: at.x, top: at.y })?.pos : undefined;
        insertImages(editor.view, list, pos);
      }).catch((e) => fail("Could not add the image", e));
    }
  }), [api, editor, openPath, insertImages, fail]);

  const closeWindow = useCallback(async () => {
    if (!(await confirmDiscard("closing"))) return;
    if (api.desktop) { const { getCurrentWindow } = await import("@tauri-apps/api/window"); await getCurrentWindow().destroy(); }
  }, [api, confirmDiscard]);
  useEffect(() => {
    if (!api.desktop) return;
    let off: (() => void) | undefined;
    void import("@tauri-apps/api/window").then(async ({ getCurrentWindow }) => {
      off = await getCurrentWindow().onCloseRequested((e) => {
        if (rev.current === savedRev.current) return;
        e.preventDefault();
        void closeWindow();
      });
    });
    return () => off?.();
  }, [api, closeWindow]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (!api.desktop && rev.current !== savedRev.current) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [api]);

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      const run = (f: () => void) => { e.preventDefault(); f(); };
      if (k === "n") run(() => void newDoc());
      else if (k === "o") run(() => void openDialog());
      else if (k === "s" && e.shiftKey) run(() => void saveAs(false));
      else if (k === "s") run(() => void saveNow());
      else if (k === "p") run(() => window.print());
      else if (k === "f") run(() => setFind("find"));
      else if (k === "h") run(() => setFind("replace"));
      else if (k === "k") run(() => setModal("link"));
      else if (k === "=" || k === "+") run(() => changeZoom(zoomRef.current + 0.1));
      else if (k === "-") run(() => changeZoom(zoomRef.current - 0.1));
      else if (k === "0") run(() => changeZoom(1));
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [newDoc, openDialog, saveAs, saveNow, changeZoom]);

  if (!editor) return null;

  const layout = meta.layout;
  const paged = layout.viewMode === "paged";
  const box = pageBox(layout);
  const fileName = path ? baseName(path.replace(/[\\/]+$/, "")) : (meta.manifest.title || "Untitled") + (report ? " (from Word)" : "");
  let page = 1;
  pagesInfo.starts.forEach((s, i) => { if (s <= selFrom) page = pagesInfo.pageOf[i] ?? page; });
  const fileItems: MenuItem[] = [
    { label: "New", icon: "newdoc", kbd: "Ctrl+N", onClick: () => void newDoc() },
    { label: "Open…", icon: "open", kbd: "Ctrl+O", onClick: () => void openDialog() },
    { label: "Save", icon: "save", kbd: "Ctrl+S", onClick: () => void saveNow() },
    { label: "Save as…", icon: "save", kbd: "Ctrl+Shift+S", onClick: () => void saveAs(false) },
    { label: "Save as folder…", icon: "folder", onClick: () => void saveAs(true) },
    "sep",
    { label: "Save version…", icon: "bookmark", disabled: !path, onClick: () => setModal("version") },
    { label: "Version history", icon: "history", onClick: () => setHistory(true) },
    "sep",
    { heading: "Export" },
    { label: "Word (.docx)", icon: "export", onClick: () => void exportAs("docx") },
    { label: "PDF", icon: "pdf", onClick: () => void exportAs("pdf") },
    { label: "Markdown (.md)", icon: "export", onClick: () => void exportAs("md") },
    { label: "Web page (.html)", icon: "export", onClick: () => void exportAs("html") },
    "sep",
    { label: "Page setup…", icon: "setup", onClick: () => setModal("setup") },
    { label: "Print…", icon: "printer", kbd: "Ctrl+P", onClick: () => window.print() },
    ...(report ? [{ label: "Fidelity report", icon: "warn", onClick: () => setModal("fidelity") } as MenuItem] : []),
    ...(settings.recent.length ? ["sep" as const, { heading: "Recent" } as MenuItem, ...settings.recent.slice(0, 6).map((r) => ({ label: baseName(r.replace(/[\\/]+$/, "")), icon: "file", onClick: () => void openPath(r) }))] : []),
  ];
  const showOutline = settings.showOutline;
  const imgAttrs = editor.isActive("image") ? editor.getAttributes("image") : null;
  const li = modal === "link" ? linkInfo() : null;

  return (
    <div className="app">
      <style>{stylesCss(meta.styles, ".tekdoc") + "\n" + CONTENT_CSS}</style>
      <style media="print">{printCss(layout) + PRINT_APP_CSS}</style>
      <TitleBar fileName={fileName} dirty={dirty} onSettings={() => setModal("settings")} onAbout={() => setModal("about")} onClose={() => void closeWindow()} />
      <div className="shell">
        <Toolbar editor={editor} fileItems={fileItems} viewMode={layout.viewMode} outline={showOutline} onView={setView} onPageSetup={() => setModal("setup")}
          onLink={() => setModal("link")} onImage={() => fileInput.current?.click()} onImageAlt={() => setModal("image")} onFind={() => setFind(find ? false : "find")}
          onOutline={() => onSettings({ ...settings, showOutline: !showOutline })} onHistory={() => setHistory(!history)} />
        {banner ? <Banner tone={banner.tone} onDismiss={() => setBanner(null)} actions={banner.action ? <button className="btn small ghost" onClick={banner.action.run}>{banner.action.label}</button> : undefined}>{banner.text}</Banner> : null}
        {find ? <FindBar editor={editor} replace={find === "replace"} onClose={() => setFind(false)} onMessage={flash} /> : null}
        <div className="workspace">
          {showOutline ? <Outline editor={editor} onClose={() => onSettings({ ...settings, showOutline: false })} /> : null}
          <div className={"doc-scroll" + (paged ? " paged" : "")}>
            <div className="doc-col">
              <div className={"paper " + (paged ? "paged" : "pageless")} style={paged ? { width: box.width + "px", padding: box.top + "px " + box.right + "px 0 " + box.left + "px", zoom } : { zoom }}>
                {paged ? <div className="pg-first-head" style={{ height: box.top + "px", paddingLeft: box.left + "px", paddingRight: box.right + "px" }}><div className="pg-header">{fillTemplate(layout.header, 1, Math.max(1, pagesInfo.pages))}</div></div> : null}
                <EditorContent editor={editor} />
              </div>
            </div>
          </div>
        </div>
        <StatusBar stats={stats} sel={sel} page={page} pages={pagesInfo.pages} viewMode={layout.viewMode} zoom={zoom} saveState={dirty ? (path ? (settings.autosave ? "Unsaved changes (autosave on)" : "Unsaved changes") : "Not saved yet") : saveState} message={message} onZoom={changeZoom} onView={setView} />
      </div>
      <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/bmp" multiple hidden onChange={async (e) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = "";
        if (files.length) insertImages(editor.view, await readFiles(files));
      }} />
      {history ? <HistoryDrawer api={api} path={path} onClose={() => setHistory(false)} onPreview={(m) => void showPreview(m)} onRestore={(m) => void restore(m)} onSaveVersion={() => setModal("version")} /> : null}
      {modal === "settings" ? <SettingsDialog settings={settings} onSave={onSettings} onClose={() => setModal(null)} /> : null}
      {modal === "about" ? <AboutDialog api={api} onClose={() => setModal(null)} /> : null}
      {modal === "setup" ? <PageSetupDialog layout={layout} onApply={setLayout} onClose={() => setModal(null)} /> : null}
      {modal === "link" && li ? <LinkDialog initialHref={li.href} initialText={li.text} hasSelection={li.hasSelection} onApply={applyLink} onRemove={() => editor.chain().focus().extendMarkRange("link").unsetLink().run()} onClose={() => setModal(null)} /> : null}
      {modal === "image" && imgAttrs ? <ImageAltDialog alt={String(imgAttrs.alt ?? "")} width={(imgAttrs.width as string | null) ?? null} onApply={(alt, width) => editor.chain().focus().updateAttributes("image", { alt, width }).run()} onClose={() => setModal(null)} /> : null}
      {modal === "version" ? <SaveVersionDialog onSave={(label) => void takeSnapshot("manual", label)} onClose={() => setModal(null)} /> : null}
      {modal === "fidelity" && report ? <FidelityDialog report={report} onClose={() => setModal(null)} /> : null}
      {preview ? <PreviewDialog title={"Version: " + (preview.meta.label || new Date(preview.meta.created).toLocaleString())} html={preview.html} onRestore={() => void restore(preview.meta)} onClose={() => setPreview(null)} /> : null}
      {prompt ? (
        <Modal title={prompt.title} onClose={() => { prompt.resolve("cancel"); setPrompt(null); }}>
          <p>{prompt.text}</p>
          <div className="row-btns">
            <button className="btn" autoFocus onClick={() => { prompt.resolve("save"); setPrompt(null); }}>Save</button>
            <button className="btn ghost" onClick={() => { prompt.resolve("discard"); setPrompt(null); }}>Don't save</button>
            <button className="btn ghost" onClick={() => { prompt.resolve("cancel"); setPrompt(null); }}>Cancel</button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
