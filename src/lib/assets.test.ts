import { describe, expect, it } from "vitest";
import { AssetStore, ASSET_RE, imageSize, sniffMime } from "./assets";
import { PNG_3x2 } from "../../tests/fixtures";

describe("assets", () => {
  it("names images by content hash, so the same bytes give the same file", () => {
    const s = new AssetStore();
    const a = s.add(PNG_3x2);
    const b = s.add(PNG_3x2.slice());
    expect(a).toBe(b);
    expect(a).toMatch(ASSET_RE);
    expect(a.endsWith(".png")).toBe(true);
    expect(s.refs()).toEqual([a]);
  });
  it("sniffs type and size from the bytes", () => {
    expect(sniffMime(PNG_3x2)).toBe("image/png");
    expect(imageSize(PNG_3x2)).toEqual({ width: 3, height: 2 });
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x2c, 0x01, 0x90, 0x03]);
    expect(sniffMime(jpeg)).toBe("image/jpeg");
    expect(imageSize(jpeg)).toEqual({ width: 400, height: 300 });
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x0a, 0x00, 0x05, 0x00]);
    expect(imageSize(gif)).toEqual({ width: 10, height: 5 });
  });
  it("refuses things that are not images", () => {
    expect(() => new AssetStore().add(new TextEncoder().encode("hello"))).toThrow(/not a supported image/);
  });
});
