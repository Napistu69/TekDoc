import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { parseBundle, referencedAssets, serializeBundle, stableStringify, FORMAT_VERSION, type BundlePart } from "./bundle";
import { AssetStore } from "./assets";
import { docExtensions } from "../editor/extensions";
import { richModel, PNG_3x2 } from "../../tests/fixtures";

const bytesOf = (parts: BundlePart[]) => parts.map((p) => [p.name, p.text ?? Array.from(p.bytes ?? []).join(",")]);

describe(".tkdoc bundle", () => {
  it("writes JSON with sorted keys at every level, so the same document gives the same bytes", () => {
    const a = stableStringify({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: null }, u: undefined });
    expect(a).toBe('{\n  "a": {\n    "c": null,\n    "d": [\n      3,\n      {\n        "y": 2,\n        "z": 1\n      }\n    ]\n  },\n  "b": 1\n}\n');
    expect(stableStringify(JSON.parse(a))).toBe(a);
  });

  it("round-trips byte-for-byte: serialize, parse, serialize", () => {
    const store = new AssetStore();
    const model = richModel(store);
    const first = serializeBundle(model, (r) => store.get(r)?.bytes);
    expect(first.map((p) => p.name)).toEqual(["manifest.json", "content.json", "styles.json", "layout.json", "comments.json", store.refs()[0]]);
    const parsed = parseBundle(first);
    expect(parsed.warnings).toEqual([]);
    const second = serializeBundle(parsed.model, (r) => parsed.assets.get(r));
    expect(bytesOf(second)).toEqual(bytesOf(first));
  });

  it("survives a trip through the live editor unchanged (the schema knows every node)", () => {
    const store = new AssetStore();
    const model = richModel(store);
    const editor = new Editor({ extensions: docExtensions(), content: model.content });
    const back = editor.getJSON();
    editor.destroy();
    expect(stableStringify(back)).toBe(stableStringify(model.content));
  });

  it("only writes images the document uses", () => {
    const store = new AssetStore();
    const model = richModel(store);
    const unused = store.add(new Uint8Array([...PNG_3x2.slice(0, 40), 1, 2, 3]), "image/png");
    const parts = serializeBundle(model, (r) => store.get(r)?.bytes);
    expect(parts.some((p) => p.name === unused)).toBe(false);
    expect([...referencedAssets(model.content)]).toEqual([store.refs().find((r) => r !== unused)]);
  });

  it("opens damaged or old bundles with defaults and plain-language warnings", () => {
    const parsed = parseBundle([{ name: "content.json", text: '{"type":"doc","content":[{"type":"paragraph"}]}' }, { name: "layout.json", text: "{broken" }]);
    expect(parsed.model.layout.pageSize).toBe("letter");
    expect(parsed.model.comments).toEqual({ version: 1, threads: [] });
    expect(parsed.warnings.join(" ")).toMatch(/manifest.json was missing/);
    expect(parsed.warnings.join(" ")).toMatch(/layout.json could not be read/);
    expect(() => parseBundle([{ name: "manifest.json", text: "{}" }])).toThrow(/no readable content.json/);
    const newer = parseBundle([{ name: "content.json", text: '{"type":"doc","content":[]}' }, { name: "manifest.json", text: JSON.stringify({ formatVersion: FORMAT_VERSION + 1 }) }]);
    expect(newer.warnings.join(" ")).toMatch(/newer TekDoc/);
  });

  it("reserves an empty comments.json hook for v0.2", () => {
    const store = new AssetStore();
    const parts = serializeBundle(richModel(store), (r) => store.get(r)?.bytes);
    expect(parts.find((p) => p.name === "comments.json")?.text).toBe('{\n  "threads": [],\n  "version": 1\n}\n');
  });
});
