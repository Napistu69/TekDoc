import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { docExtensions } from "./extensions";
import { FindReplace, findMatches, findState, findStep, replaceAll, replaceCurrent, setFind } from "./find";

function make(html: string) {
  return new Editor({ extensions: [...docExtensions(), FindReplace], content: html });
}

describe("find & replace", () => {
  it("finds every match, ignoring case unless asked", () => {
    const e = make("<p>Corn and corn and CORN.</p><p>Popcorn.</p>");
    expect(findMatches(e.state.doc, "corn", { matchCase: false, wholeWord: false })).toHaveLength(4);
    expect(findMatches(e.state.doc, "corn", { matchCase: true, wholeWord: false })).toHaveLength(2);
    expect(findMatches(e.state.doc, "corn", { matchCase: false, wholeWord: true })).toHaveLength(3);
    expect(findMatches(e.state.doc, "", { matchCase: false, wholeWord: false })).toEqual([]);
    e.destroy();
  });

  it("matches across formatting but not across line breaks or images", () => {
    const e = make("<p>bo<strong>ld</strong> move</p><p>line<br>break</p>");
    const m = findMatches(e.state.doc, "bold", { matchCase: false, wholeWord: true });
    expect(m).toHaveLength(1);
    expect(e.state.doc.textBetween(m[0].from, m[0].to)).toBe("bold");
    expect(findMatches(e.state.doc, "linebreak", { matchCase: false, wholeWord: false })).toHaveLength(0);
    e.destroy();
  });

  it("treats regex characters as plain text", () => {
    const e = make("<p>a.b a+b (x) [y]</p>");
    expect(findMatches(e.state.doc, "a.b", { matchCase: false, wholeWord: false })).toHaveLength(1);
    expect(findMatches(e.state.doc, "(x)", { matchCase: false, wholeWord: false })).toHaveLength(1);
    e.destroy();
  });

  it("steps next/previous with wrap-around and highlights the current match", () => {
    const e = make("<p>one two one two one</p>");
    expect(setFind(e, "one", { matchCase: false, wholeWord: false })).toBe(3);
    expect(findState(e).index).toBe(0);
    findStep(e, 1);
    findStep(e, 1);
    expect(findState(e).index).toBe(2);
    findStep(e, 1);
    expect(findState(e).index).toBe(0);
    findStep(e, -1);
    expect(findState(e).index).toBe(2);
    e.destroy();
  });

  it("replaces one, then all in a single undo step, keeping formatting", () => {
    const e = make("<p><strong>cat</strong> cat Cat category</p>");
    setFind(e, "cat", { matchCase: false, wholeWord: true });
    expect(replaceCurrent(e, "dog")).toBe(true);
    expect(e.state.doc.textContent).toBe("dog cat Cat category");
    expect(e.getJSON().content?.[0].content?.[0]).toMatchObject({ text: "dog", marks: [{ type: "bold" }] });
    expect(replaceAll(e, "fox")).toBe(2);
    expect(e.state.doc.textContent).toBe("dog fox fox category");
    e.commands.undo();
    expect(e.state.doc.textContent).toBe("dog cat Cat category");
    e.destroy();
  });
});
