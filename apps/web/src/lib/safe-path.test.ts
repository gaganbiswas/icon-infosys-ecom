import { describe, expect, it } from "vitest";
import { safeNextPath } from "./safe-path";

describe("safeNextPath", () => {
  it("keeps paths on this site", () => {
    expect(safeNextPath("/wishlist")).toBe("/wishlist");
    expect(safeNextPath("/p/dell-xps-13?variant=abc#reviews")).toBe(
      "/p/dell-xps-13?variant=abc#reviews",
    );
  });

  it("refuses anything that could leave the site", () => {
    for (const bad of [
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "\\\\evil.example",
      "javascript:alert(1)",
      "/ /evil",
      "",
      null,
      undefined,
      `/${"a".repeat(600)}`,
    ]) {
      expect(safeNextPath(bad)).toBe("/");
    }
  });
});
