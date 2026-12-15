import { describe, expect, it } from "vitest";
import { THEMES, contrastRatio, normalizeSettings, resolveTheme, themeKey, DEFAULT_SETTINGS } from "./theme";

describe("themes and settings", () => {
  it("ships Ember (named just 'Ember', the default) and Jungle", () => {
    expect(Object.keys(THEMES)).toEqual(["ember", "jungle"]);
    expect(THEMES.ember.label).toBe("Ember");
    expect(DEFAULT_SETTINGS.theme).toBe("ember");
    const j = THEMES.jungle.vars;
    expect(THEMES.jungle.label).toBe("Jungle");
    expect([j.text, j.accent, j.bg3, j.button]).toEqual(["#ffffff", "#55ff00", "#00aa00", "#00ff7f"]);
    expect(contrastRatio(j.buttonText, j.button)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(THEMES.ember.vars.buttonText, THEMES.ember.vars.button)).toBeGreaterThanOrEqual(4.5);
  });

  it("reads old theme names", () => {
    expect(themeKey("TekTribe Ember")).toBe("ember");
    expect(themeKey("Jungle")).toBe("jungle");
    expect(themeKey(42)).toBe("ember");
  });

  it("keeps the update check off unless switched on, and clamps everything", () => {
    const s = normalizeSettings({ updateCheck: "yes" as unknown as boolean, fontSize: 99, autosaveSeconds: 1, snapshotKeep: 9999, custom: { text: "#ABCDEF", accent: "red", background: null, button: null } });
    expect(s.updateCheck).toBe(false);
    expect(normalizeSettings({}).updateCheck).toBe(false);
    expect(normalizeSettings({ updateCheck: true }).updateCheck).toBe(true);
    expect(s.fontSize).toBe(24);
    expect(s.autosaveSeconds).toBe(5);
    expect(s.snapshotKeep).toBe(500);
    expect(s.custom).toEqual({ text: "#abcdef", accent: null, background: null, button: null });
  });

  it("applies custom colours on top of a preset with readable button text", () => {
    const v = resolveTheme(normalizeSettings({ theme: "jungle", custom: { text: null, accent: null, background: "#f4efe6", button: "#123456" } }));
    expect(v.light).toBe(true);
    expect(v.buttonText).toBe("#ffffff");
    expect(contrastRatio(v.accentText!, v.bg2)).toBeGreaterThanOrEqual(4.5);
  });
});
