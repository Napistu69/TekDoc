// Images: the document stores only "assets/<sha256>.<ext>"; the bytes live in the asset store
// (and in the bundle's assets/ folder). Remote images are never loaded.
import Image from "@tiptap/extension-image";
import { ASSET_RE, assets } from "../lib/assets";

export const DocImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (el: HTMLElement) => {
          const w = el.getAttribute("data-width") ?? el.style.width ?? "";
          return /^\d{1,3}%$/.test(w) ? w : null;
        },
        renderHTML: (attrs: { width?: string | null }) => (attrs.width ? { "data-width": attrs.width, style: "width: " + attrs.width } : {}),
      },
    };
  },
  parseHTML() {
    return [{ tag: "img[src]", getAttrs: (el: HTMLElement) => (ASSET_RE.test(el.getAttribute("src") ?? "") ? null : false) }];
  },
  addNodeView() {
    return ({ node }) => {
      const img = document.createElement("img");
      img.className = "doc-img";
      img.draggable = true;
      const set = (n: typeof node) => {
        const src = String(n.attrs.src ?? "");
        img.src = assets.url(src);
        img.setAttribute("data-src", src);
        img.alt = String(n.attrs.alt ?? "");
        if (n.attrs.title) img.title = String(n.attrs.title); else img.removeAttribute("title");
        img.style.width = n.attrs.width ? String(n.attrs.width) : "";
      };
      set(node);
      return {
        dom: img,
        update: (n) => { if (n.type !== node.type) return false; set(n); return true; },
      };
    };
  },
}).configure({ inline: false, allowBase64: false });

/**
 * Clean pasted or imported HTML before the editor parses it: data: images become assets,
 * anything pointing elsewhere (web images, local paths) is replaced by its alt text.
 */
export function adoptImages(html: string, store = assets): string {
  if (!/<img/i.test(html)) return html;
  const doc = new DOMParser().parseFromString("<body>" + html + "</body>", "text/html");
  for (const img of Array.from(doc.querySelectorAll("img"))) {
    const src = img.getAttribute("src") ?? "";
    if (ASSET_RE.test(src) && store.has(src)) continue;
    if (src.startsWith("data:")) {
      const m = /^data:([^;,]+)?;base64,(.*)$/s.exec(src);
      if (m) {
        try {
          const bin = atob(m[2]);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          img.setAttribute("src", store.add(bytes, m[1]));
          continue;
        } catch { /* not an image we can keep */ }
      }
    }
    const alt = img.getAttribute("alt");
    img.replaceWith(doc.createTextNode(alt ? "[" + alt + "]" : ""));
  }
  return doc.body.innerHTML;
}
