import { describe, expect, it } from "vitest";
import { docToHtml } from "./htmlExport";
import { htmlToDoc } from "./htmlToDoc";
import { AssetStore } from "../lib/assets";
import { richModel } from "../../tests/fixtures";
import { stableStringify } from "../lib/bundle";

describe("standalone HTML export", () => {
  it("is one self-contained page with images inlined and the page setup in print CSS", () => {
    const store = new AssetStore();
    const model = richModel(store);
    model.manifest.title = "Plan <b>&</b>";
    const html = docToHtml(model, store);
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain("<title>Plan &lt;b&gt;&amp;&lt;/b&gt;</title>");
    expect(html).toContain('src="data:image/png;base64,');
    expect(html).not.toMatch(/src="assets\//);
    expect(html).toContain("size: 215.9mm 279.4mm;");
    expect(html).toContain('@bottom-center { content: "Page " counter(page) " of " counter(pages);');
    expect(html).toContain('class="page-break"');
    expect(html).toContain('<p class="doc-title">Harvest Plan 2027</p>');
    expect(html).not.toMatch(/https?:\/\/(?!overseer\.ae)/);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    expect(parsed.querySelectorAll("table th")).toHaveLength(2);
    expect(parsed.querySelector("td[rowspan='2']")?.textContent).toBe("Squash");
  });

  it("reads back into the same document (apart from inlined images)", () => {
    const store = new AssetStore();
    const model = richModel(store);
    const html = docToHtml(model, store);
    const article = new DOMParser().parseFromString(html, "text/html").querySelector("article")!.innerHTML;
    const back = htmlToDoc(article, store);
    expect(stableStringify(back)).toBe(stableStringify(model.content));
  });
});
