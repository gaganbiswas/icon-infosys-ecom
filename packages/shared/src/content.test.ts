import { describe, expect, it } from "vitest";
import { POSTER_FORMATS, isSafePosterHref, posterQuerySchema } from "./content.ts";

const hosts = ["www.example.com"];

describe("isSafePosterHref", () => {
  it.each([
    "/",
    "/c/laptops",
    "/search?q=rtx%204070",
    "https://www.example.com/deals",
    "https://WWW.example.com/x",
  ])("allows %s", (href) => {
    expect(isSafePosterHref(href, hosts)).toBe(true);
  });

  it.each([
    "",
    "//evil.example/x",
    "/\\evil.example",
    "javascript:alert(1)",
    "data:text/html,hi",
    "http://www.example.com/x",
    "https://evil.example/x",
    "https://www.example.com.evil.example/x",
    "https://user:pass@www.example.com/",
    "c/laptops",
    "/has space",
    `/${"a".repeat(500)}`,
  ])("refuses %j", (href) => {
    expect(isSafePosterHref(href, hosts)).toBe(false);
  });
});

describe("posterQuerySchema", () => {
  it("needs a category for category banners only", () => {
    expect(posterQuerySchema.safeParse({ placement: "HOME_HERO" }).success).toBe(true);
    expect(posterQuerySchema.safeParse({ placement: "CATEGORY_BANNER" }).success).toBe(false);
    expect(
      posterQuerySchema.safeParse({ placement: "CATEGORY_BANNER", category: "laptops" }).success,
    ).toBe(true);
    expect(posterQuerySchema.safeParse({ placement: "SIDEBAR" }).success).toBe(false);
  });

  it("keeps every format within the 1920 px rendition limit", () => {
    for (const format of Object.values(POSTER_FORMATS)) {
      expect(format.desktop.width).toBeLessThanOrEqual(1920);
      expect(format.mobile.width).toBeLessThanOrEqual(1920);
    }
  });
});
