import { describe, expect, it } from "vitest";
import { cssContent, DEFAULT_LAYOUT, fillTemplate, layoutProblems, mmToTwip, normalizeLayout, pageBox, pageMm, paginate, printCss } from "./layout";

describe("page setup and pagination", () => {
  it("knows the page sizes and swaps them for landscape", () => {
    const l = normalizeLayout({});
    const b = pageBox(l);
    expect(Math.round(b.width)).toBe(816);
    expect(Math.round(b.height)).toBe(1056);
    expect(Math.round(b.contentHeight)).toBe(864);
    expect(pageMm({ ...l, pageSize: "a4", orientation: "landscape" })).toEqual({ w: 297, h: 210 });
    expect(mmToTwip(215.9)).toBe(12240);
    expect(mmToTwip(279.4)).toBe(15840);
  });

  it("cleans up odd layouts and flags margins that leave no room", () => {
    const l = normalizeLayout({ pageSize: "tabloid", orientation: "sideways", margins: { top: -5, left: "x", right: 400 }, viewMode: "paged" });
    expect(l.pageSize).toBe("letter");
    expect(l.orientation).toBe("portrait");
    expect(l.margins).toEqual({ top: 0, right: 100, bottom: 25.4, left: 25.4 });
    expect(l.viewMode).toBe("paged");
    expect(layoutProblems({ ...DEFAULT_LAYOUT, pageSize: "a5", margins: { top: 10, bottom: 10, left: 70, right: 60 } })).toHaveLength(1);
  });

  it("moves a block that doesn't fit to the next page", () => {
    const r = paginate([{ height: 400 }, { height: 400 }, { height: 100 }, { height: 300 }], 864);
    expect(r.pageOf).toEqual([1, 1, 2, 2]);
    expect(r.breaks).toEqual([{ before: 2, remaining: 64 }]);
    expect(r.pages).toBe(2);
    expect(r.lastUsed).toBe(400);
  });

  it("honours manual page breaks and lets an over-tall block overflow one page", () => {
    const r = paginate([{ height: 100 }, { height: 0, breakAfter: true }, { height: 2000 }, { height: 50 }], 864);
    expect(r.pageOf).toEqual([1, 1, 2, 3]);
    expect(r.pages).toBe(3);
    const trailing = paginate([{ height: 10 }, { height: 0, breakAfter: true }], 864);
    expect(trailing.pages).toBe(2);
    expect(paginate([], 864).pages).toBe(1);
  });

  it("fills {page} and {pages}", () => {
    expect(fillTemplate("Page {page} of {pages} ({page})", 3, 9)).toBe("Page 3 of 9 (3)");
  });

  it("turns header/footer templates into safe CSS page counters", () => {
    expect(cssContent("Page {page} of {pages}")).toBe('"Page " counter(page) " of " counter(pages)');
    expect(cssContent('Say "hi" \\ {page}')).toBe('"Say \\"hi\\" \\\\ " counter(page)');
    expect(cssContent("")).toBe('""');
    const css = printCss({ ...DEFAULT_LAYOUT, pageSize: "a4", orientation: "landscape", header: "Top", footer: "{page}" });
    expect(css).toContain("size: 297mm 210mm;");
    expect(css).toContain("margin: 25.4mm 25.4mm 25.4mm 25.4mm;");
    expect(css).toContain('@top-center { content: "Top";');
    expect(css).toContain("@bottom-center { content: counter(page);");
  });
});
