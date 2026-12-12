import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { docExtensions } from "../editor/extensions";
import { outlineFromDoc, outlineFromJson, plainText } from "./outline";
import { textStats } from "./stats";
import { richContent } from "../../tests/fixtures";

describe("outline and counts", () => {
  it("lists the title and every heading in order with positions to jump to", () => {
    const e = new Editor({ extensions: docExtensions(), content: richContent("assets/" + "a".repeat(64) + ".png") });
    const items = outlineFromDoc(e.state.doc);
    expect(items.map((i) => [i.level, i.text])).toEqual([[0, "Harvest Plan 2027"], [1, "Seeds"], [2, "Lists"], [3, "Notes"]]);
    for (const it of items) expect(e.state.doc.nodeAt(it.pos)?.textContent).toBe(it.text);
    expect(outlineFromJson(e.getJSON()).map((i) => i.text)).toEqual(items.map((i) => i.text));
    e.destroy();
  });

  it("counts words and characters like a word processor", () => {
    expect(textStats("")).toEqual({ words: 0, characters: 0, charactersNoSpaces: 0 });
    expect(textStats("The Tek, for the Tribe.")).toEqual({ words: 5, characters: 23, charactersNoSpaces: 19 });
    expect(textStats("don't stop — well-known 42")).toMatchObject({ words: 4 });
    expect(textStats("日本語 text")).toMatchObject({ words: 4 });
  });

  it("gets plain text from stored JSON", () => {
    const t = plainText(richContent("assets/" + "a".repeat(64) + ".png"));
    expect(t.split("\n")[0]).toBe("Harvest Plan 2027");
    expect(t).toContain("Line one\nline two");
  });
});
