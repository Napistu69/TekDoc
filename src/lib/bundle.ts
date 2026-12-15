// The .tkdoc bundle: plain JSON files plus images, as a zip or as a folder.
// See docs/FORMAT.md. The same parts are written either way; Rust does the actual disk work.
import type { JSONContent } from "@tiptap/core";
import { DEFAULT_LAYOUT, normalizeLayout, type Layout } from "./layout";
import { DEFAULT_STYLES, normalizeStyles, type DocStyles } from "./styles";
import { ASSET_RE } from "./assets";

export const FORMAT_VERSION = 1;
export const APP_NAME = "TekDoc";
export const APP_VERSION = "0.1.1";

export interface Manifest {
  format: "tkdoc";
  formatVersion: number;
  app: string;
  appVersion: string;
  title: string;
  created: string;
  modified: string;
}
/** Reserved for v0.2 comments and suggestions. Always written so older files stay forward-readable. */
export interface Comments { version: 1; threads: unknown[] }
export interface DocModel { manifest: Manifest; content: JSONContent; styles: DocStyles; layout: Layout; comments: Comments }
export interface BundlePart { name: string; text?: string; bytes?: Uint8Array }

export const PART_NAMES = ["manifest.json", "content.json", "styles.json", "layout.json", "comments.json"] as const;

/** JSON with keys sorted at every level, 2-space indent and a final newline: same input, same bytes. */
export function stableStringify(value: unknown): string {
  const norm = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map((x) => (x === undefined ? null : norm(x)));
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(o).sort()) if (o[k] !== undefined) out[k] = norm(o[k]);
      return out;
    }
    if (typeof v === "number" && !Number.isFinite(v)) return null;
    return v;
  };
  return JSON.stringify(norm(value), null, 2) + "\n";
}

export function newManifest(title = "Untitled", now = new Date().toISOString()): Manifest {
  return { format: "tkdoc", formatVersion: FORMAT_VERSION, app: APP_NAME, appVersion: APP_VERSION, title, created: now, modified: now };
}

export const EMPTY_DOC: JSONContent = { type: "doc", content: [{ type: "paragraph" }] };

export function newModel(title = "Untitled"): DocModel {
  return { manifest: newManifest(title), content: structuredClone(EMPTY_DOC), styles: structuredClone(DEFAULT_STYLES), layout: structuredClone(DEFAULT_LAYOUT), comments: { version: 1, threads: [] } };
}

/** Every asset reference used by a document. */
export function referencedAssets(content: JSONContent): Set<string> {
  const out = new Set<string>();
  const walk = (n: JSONContent) => {
    if (n.type === "image" && typeof n.attrs?.src === "string" && ASSET_RE.test(n.attrs.src)) out.add(n.attrs.src);
    (n.content ?? []).forEach(walk);
  };
  walk(content);
  return out;
}

/** The parts to write. Only assets the document uses are included. */
export function serializeBundle(model: DocModel, getAsset: (ref: string) => Uint8Array | undefined): BundlePart[] {
  const parts: BundlePart[] = [
    { name: "manifest.json", text: stableStringify(model.manifest) },
    { name: "content.json", text: stableStringify(model.content) },
    { name: "styles.json", text: stableStringify(model.styles) },
    { name: "layout.json", text: stableStringify(model.layout) },
    { name: "comments.json", text: stableStringify(model.comments) },
  ];
  for (const ref of [...referencedAssets(model.content)].sort()) {
    const bytes = getAsset(ref);
    if (bytes) parts.push({ name: ref, bytes });
  }
  return parts;
}

export interface ParsedBundle { model: DocModel; assets: Map<string, Uint8Array>; warnings: string[] }

function parseJson(text: string | undefined, name: string, warnings: string[]): unknown {
  if (text === undefined) return undefined;
  try { return JSON.parse(text); } catch { warnings.push(name + " could not be read and was replaced with defaults."); return undefined; }
}

/** Read parts back into a model. Missing or damaged optional parts fall back to defaults with a warning. */
export function parseBundle(parts: BundlePart[]): ParsedBundle {
  const warnings: string[] = [];
  const byName = new Map(parts.map((p) => [p.name, p]));
  const text = (n: string) => { const p = byName.get(n); return p?.text ?? (p?.bytes ? new TextDecoder().decode(p.bytes) : undefined); };
  const content = parseJson(text("content.json"), "content.json", []) as JSONContent | undefined;
  if (!content || content.type !== "doc") throw new Error("This .tkdoc has no readable content.json, so it can't be opened.");
  const m = (parseJson(text("manifest.json"), "manifest.json", warnings) ?? {}) as Partial<Manifest>;
  if (!byName.has("manifest.json")) warnings.push("manifest.json was missing; a new one will be written on save.");
  const now = new Date().toISOString();
  const manifest: Manifest = {
    format: "tkdoc",
    formatVersion: Number.isFinite(Number(m.formatVersion)) ? Number(m.formatVersion) : FORMAT_VERSION,
    app: typeof m.app === "string" ? m.app : APP_NAME,
    appVersion: typeof m.appVersion === "string" ? m.appVersion : APP_VERSION,
    title: typeof m.title === "string" ? m.title : "Untitled",
    created: typeof m.created === "string" ? m.created : now,
    modified: typeof m.modified === "string" ? m.modified : now,
  };
  if (manifest.formatVersion > FORMAT_VERSION) warnings.push("This file was made by a newer TekDoc (format " + manifest.formatVersion + "). Some parts may not show.");
  const comments = parseJson(text("comments.json"), "comments.json", warnings) as Comments | undefined;
  const assetsOut = new Map<string, Uint8Array>();
  for (const p of parts) if (ASSET_RE.test(p.name) && p.bytes) assetsOut.set(p.name, p.bytes);
  for (const ref of referencedAssets(content)) if (!assetsOut.has(ref)) warnings.push("Image " + ref + " is missing from the bundle.");
  return {
    model: {
      manifest,
      content,
      styles: normalizeStyles(parseJson(text("styles.json"), "styles.json", warnings)),
      layout: normalizeLayout(parseJson(text("layout.json"), "layout.json", warnings)),
      comments: comments && Array.isArray(comments.threads) ? { version: 1, threads: comments.threads } : { version: 1, threads: [] },
    },
    assets: assetsOut,
    warnings,
  };
}
