// One interface over two backends: the Rust side inside the desktop app (Tauri), and an
// in-memory backend for the browser preview, screenshots and tests.
import type { FileKind, OpenedBundle, PdfOptions, Settings, SnapshotData, SnapshotMeta, WirePart } from "./types";
import { DEFAULT_SETTINGS, normalizeSettings } from "./theme";
import { newerVersion, extOf } from "./format";
import { APP_VERSION } from "./bundle";

export const isDesktop = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
export const VERSION = APP_VERSION;
export const REPO = "Napistu69/TekDoc";
export const LINKS = { github: "https://github.com/Napistu69/TekDoc", overseer: "https://overseer.ae" };

export type SaveKind = "tkdoc" | "docx" | "md" | "html" | "pdf";
const FILTERS: Record<SaveKind, { name: string; extensions: string[] }> = {
  tkdoc: { name: "TekDoc document", extensions: ["tkdoc"] },
  docx: { name: "Word document", extensions: ["docx"] },
  md: { name: "Markdown", extensions: ["md"] },
  html: { name: "Web page", extensions: ["html"] },
  pdf: { name: "PDF", extensions: ["pdf"] },
};

export interface Api {
  desktop: boolean;
  pathKind(path: string): Promise<FileKind>;
  openBundle(path: string): Promise<OpenedBundle>;
  saveBundle(path: string, folder: boolean, parts: WirePart[]): Promise<void>;
  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, bytes: Uint8Array): Promise<void>;
  writeExport(path: string, bytes: Uint8Array, extras: { name: string; bytes: Uint8Array }[]): Promise<void>;
  snapshotCreate(path: string, content: string, layout: string, label: string, reason: string, words: number, keep: number): Promise<SnapshotMeta>;
  snapshotList(path: string): Promise<SnapshotMeta[]>;
  snapshotRead(path: string, id: string): Promise<SnapshotData>;
  pdfSupported(): Promise<boolean>;
  exportPdf(path: string, options: PdfOptions): Promise<void>;
  startupFile(): Promise<string | null>;
  getSettings(): Promise<Settings>;
  setSettings(s: Settings): Promise<void>;
  pickOpen(): Promise<string | null>;
  pickSave(suggested: string, kind: SaveKind): Promise<string | null>;
  openUrl(url: string): Promise<void>;
  ask(message: string, title: string, ok: string, cancel: string): Promise<boolean>;
  onOpenFiles(cb: (paths: string[], at?: { x: number; y: number }) => void): () => void;
}

import { bytesToB64 } from "./b64";

async function tauriApi(): Promise<Api> {
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  const dialog = await import("@tauri-apps/plugin-dialog");
  const opener = await import("@tauri-apps/plugin-opener");
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");
  return {
    desktop: true,
    pathKind: (path) => invoke("path_kind", { path }),
    openBundle: (path) => invoke("open_bundle", { path }),
    saveBundle: (path, folder, parts) => invoke("save_bundle", { path, folder, parts }),
    readFile: async (path) => new Uint8Array(await invoke<ArrayBuffer>("read_file", { path })),
    writeFile: (path, bytes) => invoke("write_file", { path, b64: bytesToB64(bytes) }),
    writeExport: (path, bytes, extras) => invoke("write_export", { path, b64: bytesToB64(bytes), extras: extras.map((e) => ({ name: e.name, b64: bytesToB64(e.bytes) })) }),
    snapshotCreate: (path, content, layout, label, reason, words, keep) => invoke("snapshot_create", { path, content, layout, label, reason, words, keep }),
    snapshotList: (path) => invoke("snapshot_list", { path }),
    snapshotRead: (path, id) => invoke("snapshot_read", { path, id }),
    pdfSupported: () => invoke("pdf_supported"),
    exportPdf: (path, options) => invoke("export_pdf", { path, options }),
    startupFile: () => invoke("startup_file"),
    getSettings: async () => normalizeSettings(await invoke<Settings>("get_settings")),
    setSettings: (settings) => invoke("set_settings", { settings }),
    pickOpen: async () => {
      const p = await dialog.open({ multiple: false, directory: false, filters: [{ name: "Documents", extensions: ["tkdoc", "docx", "md", "markdown"] }, { name: "TekDoc", extensions: ["tkdoc"] }, { name: "Word", extensions: ["docx"] }, { name: "Markdown", extensions: ["md", "markdown"] }] });
      return typeof p === "string" ? p : null;
    },
    pickSave: async (suggested, kind) => (await dialog.save({ defaultPath: suggested, filters: [FILTERS[kind]] })) ?? null,
    openUrl: (url) => opener.openUrl(url),
    ask: (message, title, ok, cancel) => dialog.ask(message, { title, kind: "warning", okLabel: ok, cancelLabel: cancel }),
    onOpenFiles: (cb) => {
      const offs: (() => void)[] = [];
      let alive = true;
      void listen<string[]>("open-files", (e) => cb(e.payload)).then((u) => (alive ? offs.push(u) : u()));
      void getCurrentWebview().onDragDropEvent((e) => {
        if (e.payload.type === "drop") cb(e.payload.paths, { x: e.payload.position.x / window.devicePixelRatio, y: e.payload.position.y / window.devicePixelRatio });
      }).then((u) => (alive ? offs.push(u) : u()));
      return () => { alive = false; offs.forEach((u) => u()); };
    },
  };
}

/** Browser preview: files live in memory for the session. */
export function memoryApi(): Api {
  const files = new Map<string, Uint8Array>();
  const bundles = new Map<string, { folder: boolean; parts: WirePart[] }>();
  const snaps = new Map<string, SnapshotData[]>();
  let settings = normalizeSettings(DEFAULT_SETTINGS);
  let n = 0;
  return {
    desktop: false,
    pathKind: async (p) => (bundles.has(p) ? (bundles.get(p)!.folder ? "tkdoc-folder" : "tkdoc") : ({ docx: "docx", md: "markdown", markdown: "markdown", html: "html", tkdoc: "tkdoc" } as Record<string, FileKind>)[extOf(p)] ?? "unknown"),
    openBundle: async (p) => { const b = bundles.get(p); if (!b) throw new Error("No such document: " + p); return structuredClone(b); },
    saveBundle: async (p, folder, parts) => { bundles.set(p, { folder, parts: structuredClone(parts) }); },
    readFile: async (p) => { const f = files.get(p); if (!f) throw new Error("No such file: " + p); return f; },
    writeFile: async (p, b) => { files.set(p, b); },
    writeExport: async (p, b, extras) => { files.set(p, b); for (const e of extras) files.set(p.replace(/[^/\\]+$/, "") + e.name, e.bytes); },
    snapshotCreate: async (p, content, layout, label, reason, words) => {
      const meta: SnapshotMeta = { id: new Date().toISOString().replace(/[-:.]/g, "") + "-" + reason + "-" + ++n, created: new Date().toISOString(), label, reason, words };
      const list = snaps.get(p) ?? [];
      list.push({ meta, content: JSON.parse(content), layout: JSON.parse(layout) });
      snaps.set(p, list);
      return meta;
    },
    snapshotList: async (p) => (snaps.get(p) ?? []).map((s) => s.meta).reverse(),
    snapshotRead: async (p, id) => { const s = (snaps.get(p) ?? []).find((x) => x.meta.id === id); if (!s) throw new Error("Snapshot not found"); return s; },
    pdfSupported: async () => false,
    exportPdf: async () => { throw new Error("PDF export needs the desktop app."); },
    startupFile: async () => null,
    getSettings: async () => settings,
    setSettings: async (s) => { settings = s; },
    pickOpen: async () => null,
    pickSave: async (suggested) => "/preview/" + suggested,
    openUrl: async (url) => { window.open(url, "_blank", "noopener"); },
    ask: async (message) => window.confirm(message),
    onOpenFiles: () => () => {},
  };
}

export async function getApi(): Promise<Api> {
  return isDesktop ? tauriApi() : memoryApi();
}

/** Optional update check. Only ever called when the user switched it on in Settings (or clicks the button). */
export async function checkForUpdate(current: string): Promise<{ latest: string; url: string } | null> {
  const res = await fetch("https://api.github.com/repos/" + REPO + "/releases/latest", { headers: { Accept: "application/vnd.github+json" } });
  if (!res.ok) throw new Error("GitHub said " + res.status);
  const j = (await res.json()) as { tag_name?: string; html_url?: string };
  if (!j.tag_name) return null;
  return newerVersion(j.tag_name, current) ? { latest: j.tag_name.replace(/^v/, ""), url: j.html_url ?? LINKS.github + "/releases" } : null;
}
