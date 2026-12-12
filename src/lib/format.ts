// Small display helpers.
export function baseName(p: string): string { return p.split(/[\\/]/).pop() ?? p; }
export function dirName(p: string): string { const i = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\")); return i >= 0 ? p.slice(0, i) : ""; }
export function stem(p: string): string { const b = baseName(p).replace(/[\\/]+$/, ""); const i = b.lastIndexOf("."); return i > 0 ? b.slice(0, i) : b; }
export function extOf(p: string): string { const b = baseName(p.replace(/[\\/]+$/, "")); const i = b.lastIndexOf("."); return i > 0 ? b.slice(i + 1).toLowerCase() : ""; }
/** Replace a path's extension (or add one). */
export function withExt(p: string, ext: string): string {
  const clean = p.replace(/[\\/]+$/, "");
  const b = baseName(clean);
  const i = b.lastIndexOf(".");
  return (i > 0 ? clean.slice(0, clean.length - (b.length - i)) : clean) + "." + ext;
}
/** Is version a newer than b? ("v0.2.0" vs "0.1.0"). */
export function newerVersion(a: string, b: string): boolean {
  const pa = a.replace(/^v/, "").split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.replace(/^v/, "").split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return false;
}
export function fmtWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
