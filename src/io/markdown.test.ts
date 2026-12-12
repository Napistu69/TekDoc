import { describe, expect, it } from "vitest";
import { docToMarkdown, markdownToDoc, markdownToHtml } from "./markdown";
import { AssetStore } from "../lib/assets";
import { richModel, PNG_3x2 } from "../../tests/fixtures";
import { stableStringify } from "../lib/bundle";

const SAMPLE = [
  "# Harvest",
  "",
  "Plain **bold** _italic_ ~~gone~~ <u>under</u> <mark>glow</mark> `code` and [a link](https://overseer.ae).",
  "",
  "## Lists",
  "",
  "- Corn",
  "  - Glass Gem",
  "- Beans",
  "",
  "1. Till",
  "2. Sow",
  "",
  "- [x] Order seed",
  "- [ ] Fix fence",
  "",
  "> The Tek, for the Tribe.",
  "",
  "```js",
  "let rows = 12;",
  "```",
  "",
  "| Crop | Rows |",
  "| --- | --- |",
  "| Squash | 4 |",
  "",
  '<div data-type="page-break"></div>',
  "",
  "Literal \\*stars\\* and 2. mid-line",
  "",
  "2\\. not a list",
  "",
  "---",
  "",
].join("\n");

describe("markdown", () => {
  it("round-trips Markdown through the editor schema unchanged", async () => {
    const store = new AssetStore();
    const doc = await markdownToDoc(SAMPLE, undefined, store);
    expect(docToMarkdown(doc)).toBe(SAMPLE);
  });

  it("is stable when exported, imported and exported again", async () => {
    const store = new AssetStore();
    const model = richModel(store);
    const md1 = docToMarkdown(model.content);
    const doc2 = await markdownToDoc(md1, async () => null, store);
    const md2 = docToMarkdown(doc2);
    expect(md2).toBe(md1);
    expect(md1).toContain("- [x] Order seed");
    expect(md1).toContain("| Crop | Rows |   |");
    expect(md1).toContain("![Field map](assets/");
    expect(md1).toContain("Line one<br>\nline two");
  });

  it("turns GFM task lists into TekDoc task items", () => {
    const html = markdownToHtml("- [x] done\n- [ ] todo\n");
    expect(html).toContain('data-type="taskList"');
    expect(html).toContain('data-checked="true"');
    expect(html).not.toContain("<input");
  });

  it("loads local images next to the file, never from the web", async () => {
    const store = new AssetStore();
    const asked: string[] = [];
    const doc = await markdownToDoc("![map](pics/map.png)\n\n![web](https://example.com/x.png)\n", async (p) => { asked.push(p); return PNG_3x2; }, store);
    expect(asked).toEqual(["pics/map.png"]);
    const json = stableStringify(doc);
    expect(json).toContain(store.refs()[0]);
    expect(json).not.toContain("example.com");
  });
});
