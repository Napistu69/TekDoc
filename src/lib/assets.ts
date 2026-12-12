// Images live in the document bundle as assets/<sha256>.<ext>. The editor stores only that
// reference; this store holds the bytes and hands out blob URLs for display.
import { sha256Hex } from "./sha256";
import { bytesToDataUrl } from "./b64";

export const MIME_EXT: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/bmp": "bmp", "image/svg+xml": "svg",
};
export const EXT_MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", svg: "image/svg+xml" };
export const ASSET_RE = /^assets\/[0-9a-f]{64}\.(png|jpg|gif|webp|bmp|svg)$/;

/** Sniff an image type from its first bytes (file names and clipboard types can lie). */
export function sniffMime(b: Uint8Array): string | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  if (b.length >= 2 && b[0] === 0x42 && b[1] === 0x4d) return "image/bmp";
  const head = new TextDecoder().decode(b.subarray(0, 256)).trimStart();
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "image/svg+xml";
  return null;
}

/** Pixel size from the image header (PNG, JPEG, GIF, BMP, WebP). */
export function imageSize(b: Uint8Array): { width: number; height: number } | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const mime = sniffMime(b);
  try {
    if (mime === "image/png") return { width: dv.getUint32(16), height: dv.getUint32(20) };
    if (mime === "image/gif") return { width: dv.getUint16(6, true), height: dv.getUint16(8, true) };
    if (mime === "image/bmp") return { width: Math.abs(dv.getInt32(18, true)), height: Math.abs(dv.getInt32(22, true)) };
    if (mime === "image/jpeg") {
      let i = 2;
      while (i < b.length) {
        if (b[i] !== 0xff) return null;
        const marker = b[i + 1];
        const len = dv.getUint16(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { height: dv.getUint16(i + 5), width: dv.getUint16(i + 7) };
        i += 2 + len;
      }
    }
    if (mime === "image/webp") {
      const fmt = String.fromCharCode(b[12], b[13], b[14], b[15]);
      if (fmt === "VP8X") return { width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
      if (fmt === "VP8 ") return { width: dv.getUint16(26, true) & 0x3fff, height: dv.getUint16(28, true) & 0x3fff };
      if (fmt === "VP8L") { const bits = dv.getUint32(21, true); return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }; }
    }
  } catch { /* fall through */ }
  return null;
}

export interface Asset { ref: string; mime: string; bytes: Uint8Array }

export class AssetStore {
  private map = new Map<string, Asset>();
  private urls = new Map<string, string>();
  private listeners = new Set<() => void>();

  /** Add bytes; returns the stable reference "assets/<sha256>.<ext>". Same bytes give the same reference. */
  add(bytes: Uint8Array, mimeHint?: string): string {
    const mime = sniffMime(bytes) ?? mimeHint ?? "application/octet-stream";
    const ext = MIME_EXT[mime];
    if (!ext) throw new Error("That file is not a supported image (PNG, JPEG, GIF, WebP, BMP or SVG).");
    const ref = "assets/" + sha256Hex(bytes) + "." + ext;
    if (!this.map.has(ref)) { this.map.set(ref, { ref, mime, bytes }); this.listeners.forEach((l) => l()); }
    return ref;
  }
  /** Load an asset read from a bundle (name already "assets/..."). */
  put(ref: string, bytes: Uint8Array): void {
    const ext = ref.split(".").pop() ?? "";
    this.map.set(ref, { ref, mime: EXT_MIME[ext] ?? "application/octet-stream", bytes });
  }
  get(ref: string): Asset | undefined { return this.map.get(ref); }
  has(ref: string): boolean { return this.map.has(ref); }
  refs(): string[] { return [...this.map.keys()].sort(); }
  /** A URL the webview can show. Blob URLs in the app; data URLs where Blob URLs are missing. */
  url(ref: string): string {
    const a = this.map.get(ref);
    if (!a) return "";
    const cached = this.urls.get(ref);
    if (cached) return cached;
    let u: string;
    if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function" && typeof Blob !== "undefined") {
      u = URL.createObjectURL(new Blob([a.bytes as BlobPart], { type: a.mime }));
    } else u = bytesToDataUrl(a.bytes, a.mime);
    this.urls.set(ref, u);
    return u;
  }
  dataUrl(ref: string): string { const a = this.map.get(ref); return a ? bytesToDataUrl(a.bytes, a.mime) : ""; }
  clear(): void {
    for (const u of this.urls.values()) if (u.startsWith("blob:")) URL.revokeObjectURL(u);
    this.urls.clear();
    this.map.clear();
  }
  onChange(fn: () => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
}

/** The one store the editor's image view reads from. */
export const assets = new AssetStore();
