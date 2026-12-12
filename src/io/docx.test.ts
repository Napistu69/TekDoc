import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { AlignmentType, Document, FootnoteReferenceRun, Packer, Paragraph, TextRun } from "docx";
import { docToDocx, halfPoints, hexColor } from "./docxExport";
import { headerFooterText, importDocx, reportSummary } from "./docxImport";
import { AssetStore } from "../lib/assets";
import { outlineFromJson, plainText } from "../lib/outline";
import { richModel } from "../../tests/fixtures";

const xmlOk = (xml: string) => new DOMParser().parseFromString(xml, "application/xml").getElementsByTagName("parsererror").length === 0;

function hasSoffice(): boolean {
  try { execFileSync("soffice", ["--version"], { stdio: "ignore", timeout: 20000 }); return true; } catch {
    // CI sets TEKDOC_REQUIRE_SOFFICE so a missing LibreOffice fails the run instead of skipping the check.
    if (process.env.TEKDOC_REQUIRE_SOFFICE) throw new Error("TEKDOC_REQUIRE_SOFFICE is set but soffice was not found");
    return false;
  }
}

describe(".docx export", () => {
  it("writes a valid Word package with styles, lists, tables, images, links, page setup and page-number fields", async () => {
    const store = new AssetStore();
    const { bytes, warnings } = await docToDocx(richModel(store), store);
    expect(warnings).toEqual([]);
    const files = unzipSync(bytes);
    for (const name of ["[Content_Types].xml", "word/document.xml", "word/styles.xml", "word/numbering.xml", "docProps/core.xml"]) expect(files[name], name).toBeDefined();
    const doc = strFromU8(files["word/document.xml"]);
    for (const [name, f] of Object.entries(files)) if (name.endsWith(".xml") || name.endsWith(".rels")) expect(xmlOk(strFromU8(f)), name).toBe(true);
    expect(doc).toContain('w:val="Title"');
    expect(doc).toContain('w:val="Heading1"');
    expect(doc).toContain('w:val="Subtitle"');
    expect(doc).toContain("<w:numPr>");
    expect(doc).toContain("<w:tblHeader");
    expect(doc).toContain('<w:gridSpan w:val="2"/>');
    expect(doc).toMatch(/<w:vMerge w:val="restart"\/>[\s\S]*<w:vMerge\/>|<w:vMerge w:val="restart"\/>[\s\S]*<w:vMerge w:val="continue"\/>/);
    expect(doc).toContain("<w:hyperlink");
    expect(doc).toContain('<w:br w:type="page"/>');
    expect(doc).toContain('<w:pgSz w:w="12240" w:h="15840" w:orient="portrait"/>');
    expect(doc).toMatch(/<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/);
    expect(doc).toContain('w:fill="FFF59D"');
    expect(doc).toContain('<w:color w:val="E5573B"/>');
    expect(doc).toContain('w:ascii="Georgia"');
    expect(doc).toContain('<w:sz w:val="28"/>');
    expect(doc).toContain('descr="Field map"');
    expect(Object.keys(files).some((f) => /^word\/media\/.+\.png$/.test(f))).toBe(true);
    const footer = Object.entries(files).find(([n]) => /^word\/footer\d*\.xml$/.test(n));
    expect(footer).toBeDefined();
    const ftxt = strFromU8(footer![1]);
    expect(ftxt).toMatch(/PAGE/);
    expect(ftxt).toMatch(/NUMPAGES/);
    const core = strFromU8(files["docProps/core.xml"]);
    expect(core).toContain("<dc:title>Harvest Plan 2027</dc:title>");
    expect(core).not.toMatch(/<dc:creator>[^<]+<\/dc:creator>/);
    expect(core).not.toMatch(/<cp:lastModifiedBy>[^<]+<\/cp:lastModifiedBy>/);
  });

  it("writes landscape A4 with width larger than height", async () => {
    const store = new AssetStore();
    const m = richModel(store);
    m.layout = { ...m.layout, pageSize: "a4", orientation: "landscape" };
    const doc = strFromU8(unzipSync((await docToDocx(m, store)).bytes)["word/document.xml"]);
    const pg = /<w:pgSz w:w="(\d+)" w:h="(\d+)" w:orient="landscape"\/>/.exec(doc);
    expect(pg).not.toBeNull();
    expect(Number(pg![1])).toBe(16838);
    expect(Number(pg![2])).toBe(11906);
  });

  it("explains images Word can't show instead of failing", async () => {
    const store = new AssetStore();
    const m = richModel(store);
    const webp = store.add(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58, 0, 0, 0, 0, 0, 0, 0, 0, 9, 0, 0, 9, 0, 0]));
    m.content.content!.push({ type: "image", attrs: { src: webp, alt: "w", title: null, width: null, height: null } });
    const r = await docToDocx(m, store);
    expect(r.warnings.join(" ")).toMatch(/WEBP/);
  });

  it("converts colours and sizes to Word units", () => {
    expect(hexColor("#e5573b")).toBe("E5573B");
    expect(hexColor("rgb(0, 85, 0)")).toBe("005500");
    expect(hexColor("#abc")).toBe("AABBCC");
    expect(hexColor("nope")).toBeUndefined();
    expect(halfPoints("12pt")).toBe(24);
    expect(halfPoints("16px")).toBe(24);
    expect(halfPoints("2em", 11)).toBe(44);
    expect(halfPoints("big")).toBeUndefined();
  });

  it.skipIf(!hasSoffice())("opens in LibreOffice (headless) with the text intact", async () => {
    const store = new AssetStore();
    const { bytes } = await docToDocx(richModel(store), store);
    const out = join(process.cwd(), "tests", "out");
    mkdirSync(out, { recursive: true });
    const file = join(out, "export-check.docx");
    writeFileSync(file, bytes);
    execFileSync("soffice", ["--headless", "-env:UserInstallation=file://" + join(out, "lo-profile"), "--convert-to", "txt:Text", "--outdir", out, file], { stdio: "ignore", timeout: 120000 });
    const txt = readFileSync(join(out, "export-check.txt"), "utf8");
    for (const s of ["Harvest Plan 2027", "Seeds", "Glass Gem", "Squash", "The Tek, for the Tribe.", "plant(rows);"]) expect(txt).toContain(s);
  }, 180000);
});

describe(".docx import", () => {
  it("brings our own export back: headings, lists, tables, images, page setup, header and footer", async () => {
    const store = new AssetStore();
    const model = richModel(store);
    model.layout.margins = { top: 20, right: 15, bottom: 20, left: 15 };
    const { bytes } = await docToDocx(model, store);
    const fresh = new AssetStore();
    const r = await importDocx(bytes, "plan.docx", fresh);
    expect(outlineFromJson(r.content)).toEqual([{ level: 0, text: "Harvest Plan 2027" }, { level: 1, text: "Seeds" }, { level: 2, text: "Lists" }, { level: 3, text: "Notes" }]);
    const text = plainText(r.content);
    for (const s of ["Glass Gem", "Till", "Squash", "North", "The Tek, for the Tribe."]) expect(text).toContain(s);
    const json = JSON.stringify(r.content);
    expect(json).toContain('"type":"table"');
    expect(json).toContain('"type":"orderedList"');
    expect(json).toContain('"href":"https://overseer.ae"');
    expect(fresh.refs()).toHaveLength(1);
    expect(json).toContain(fresh.refs()[0]);
    expect(r.layout.pageSize).toBe("letter");
    expect(r.layout.margins).toEqual({ top: 20, right: 15, bottom: 20, left: 15 });
    expect(r.layout.footer).toBe("Page {page} of {pages}");
    expect(r.layout.header).toBe('Harvest "2027" — {page}');
    expect(r.report.items.some((i) => /Footer kept as plain text/.test(i.label))).toBe(true);
    expect(reportSummary(r.report)).toMatch(/plan\.docx/);
  });

  it("lists what was simplified in the Fidelity Report", async () => {
    const d = new Document({
      footnotes: { 1: { children: [new Paragraph("A footnote")] } },
      sections: [{ children: [
        new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "Red text", color: "FF0000", font: "Arial", size: 32 }), new FootnoteReferenceRun(1)] }),
        new Paragraph({ style: "MyOddStyle", children: [new TextRun("odd")] }),
      ] }],
      styles: { paragraphStyles: [{ id: "MyOddStyle", name: "My Odd Style", run: { bold: true } }] },
    });
    const bytes = new Uint8Array(await Packer.toArrayBuffer(d));
    const r = await importDocx(bytes, "odd.docx", new AssetStore());
    const labels = r.report.items.map((i) => i.label).join("\n");
    expect(labels).toMatch(/Footnotes and endnotes/);
    expect(labels).toMatch(/Text colours were not imported/);
    expect(labels).toMatch(/Direct font choices/);
    expect(labels).toMatch(/alignment/);
    expect(labels).toMatch(/My Odd Style/);
    expect(plainText(r.content)).toContain("Red text");
  });

  it("refuses files that aren't Word documents with a clear message", async () => {
    await expect(importDocx(new TextEncoder().encode("not a zip"), "x.docx", new AssetStore())).rejects.toThrow(/not a valid .docx/);
  });

  it("reads PAGE and NUMPAGES fields in headers and footers", () => {
    const xml = '<w:ftr><w:p><w:r><w:t xml:space="preserve">Page </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>7</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t xml:space="preserve"> of </w:t></w:r><w:fldSimple w:instr=" NUMPAGES "><w:r><w:t>9</w:t></w:r></w:fldSimple></w:p></w:ftr>';
    expect(headerFooterText(xml)).toBe("Page {page} of {pages}");
  });
});

describe("test scratch folder", () => {
  it("is ignored by git", () => {
    expect(readFileSync(".gitignore", "utf8")).toContain("tests/out/");
    expect(existsSync("package.json")).toBe(true);
  });
});
