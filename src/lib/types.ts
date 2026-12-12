// Shapes shared with the Rust side (src-tauri). Field names match what Rust sends.
export interface Custom { text: string | null; accent: string | null; background: string | null; button: string | null }
export interface Settings {
  theme: string; custom: Custom; fontFamily: string; fontSize: number;
  autosave: boolean; autosaveSeconds: number; snapshotMinutes: number; snapshotKeep: number;
  spellcheck: boolean; showOutline: boolean; updateCheck: boolean; recent: string[];
}
/** A bundle part on the wire: JSON parts as text, images as base64. */
export interface WirePart { name: string; text?: string; b64?: string }
export interface OpenedBundle { folder: boolean; parts: WirePart[] }
export interface SnapshotMeta { id: string; created: string; label: string; reason: string; words: number }
export interface SnapshotData { meta: SnapshotMeta; content: unknown; layout: unknown }
export type FileKind = "tkdoc" | "tkdoc-folder" | "docx" | "markdown" | "html" | "unknown";
export interface PdfOptions { widthIn: number; heightIn: number; landscape: boolean; marginTopIn: number; marginRightIn: number; marginBottomIn: number; marginLeftIn: number }
