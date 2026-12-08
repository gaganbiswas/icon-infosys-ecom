import { describe, expect, it } from "vitest";
import { buildBrand } from "./brand.ts";
import { toBrandJson, toThemeCss } from "./emit.ts";
import { AA_TEXT, STEPS, contrastOnWhite, deltaE } from "./palette.ts";

const INDIGO = "#393185";
const ORANGE = "#ef7f1a";
// Swatches as Vibrant reports them for the Icon Infosys logo (quantised, before snapping).
const LOGO_SWATCHES = [
  { hex: "#ec7c1c", population: 110420 },
  { hex: "#3c3484", population: 260374 },
  { hex: "#f4b884", population: 0 },
  { hex: "#8d470b", population: 0 },
];
const LOGO_PIXELS = [INDIGO, ORANGE];

describe("buildBrand", () => {
  const brand = buildBrand(LOGO_SWATCHES, LOGO_PIXELS);

  it("uses the exact logo colours: indigo primary, orange secondary", () => {
    expect(brand.primary.base).toBe(INDIGO);
    expect(brand.secondary.base).toBe(ORANGE);
    expect(brand.primary.scale[brand.primary.baseStep]).toBe(INDIGO);
    expect(brand.secondary.scale[brand.secondary.baseStep]).toBe(ORANGE);
  });

  it("generates and flags the accent for a two-colour logo", () => {
    expect(brand.accent.generated).toBe(true);
    expect(deltaE(brand.accent.base, INDIGO)).toBeGreaterThan(20);
    expect(deltaE(brand.accent.base, ORANGE)).toBeGreaterThan(20);
    expect(brand.notes.some((n) => n.includes("accent was generated"))).toBe(true);
  });

  it("every action and semantic strong shade reaches 4.5:1 on white", () => {
    for (const c of [brand.primary, brand.secondary, brand.accent]) {
      expect(contrastOnWhite(c.scale[c.actionStep])).toBeGreaterThanOrEqual(AA_TEXT);
    }
    for (const s of Object.values(brand.semantic)) {
      expect(contrastOnWhite(s.scale[s.strongStep])).toBeGreaterThanOrEqual(AA_TEXT);
    }
  });

  it("keeps indigo for buttons and darkens orange, with a note", () => {
    expect(brand.primary.darkened).toBe(false);
    expect(brand.secondary.darkened).toBe(true);
    expect(brand.notes.some((n) => n.startsWith(`secondary ${ORANGE}`))).toBe(true);
  });

  it("keeps semantic colours clearly different from the brand colours", () => {
    for (const s of Object.values(brand.semantic)) {
      for (const b of [INDIGO, ORANGE, brand.accent.base])
        expect(deltaE(s.base, b)).toBeGreaterThan(20);
    }
  });

  it("reports contrast for every step of every scale", () => {
    // primary, secondary, accent, neutral and four semantic scales.
    expect(brand.contrast).toHaveLength(8 * STEPS.length);
  });
});

describe("emitters", () => {
  const brand = buildBrand(LOGO_SWATCHES, LOGO_PIXELS);
  const source = { file: "brand/logo.png", sha256: "a".repeat(64) };

  it("theme.css removes Tailwind's default palette, sets a light colour scheme, and defines tokens", () => {
    const css = toThemeCss(brand, source);
    expect(css).toContain("--color-*: initial;");
    expect(css).toContain("color-scheme: light;");
    expect(css).toContain(`--color-primary: ${INDIGO};`);
    expect(css).toContain(`--color-secondary-logo: ${ORANGE};`);
    expect(css).toContain("--color-neutral-900:");
    expect(css).not.toMatch(/prefers-color-scheme|dark:/);
  });

  it("brand.json records the source and the theme colour", () => {
    const json = toBrandJson(brand, source) as { source: unknown; themeColor: string };
    expect(json.source).toEqual(source);
    expect(json.themeColor).toBe(INDIGO);
  });
});
