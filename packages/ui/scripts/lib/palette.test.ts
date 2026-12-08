import { describe, expect, it } from "vitest";
import {
  AA_TEXT,
  STEPS,
  buildNeutralScale,
  buildScale,
  contrastOnWhite,
  deltaE,
  freestHue,
  hueDistance,
  hueOf,
  isNeutral,
  mergeSwatches,
  nearestStep,
  pickActionShades,
  pickBrandColours,
  pickSemantic,
  snapToLogoColour,
  toOklch,
} from "./palette.ts";

const INDIGO = "#393185";
const ORANGE = "#ef7f1a";

describe("toOklch", () => {
  it("rejects anything that is not #rrggbb", () => {
    expect(() => toOklch("red")).toThrow();
    expect(() => toOklch("#fff")).toThrow();
    expect(() => toOklch("#12345g")).toThrow();
  });
});

describe("contrastOnWhite", () => {
  it("matches known WCAG ratios", () => {
    expect(contrastOnWhite("#000000")).toBeCloseTo(21, 5);
    expect(contrastOnWhite("#ffffff")).toBeCloseTo(1, 5);
    expect(contrastOnWhite(INDIGO)).toBeCloseTo(10.76, 2);
    expect(contrastOnWhite(ORANGE)).toBeCloseTo(2.72, 2);
  });
});

describe("hueDistance", () => {
  it("wraps around the colour wheel", () => {
    expect(hueDistance(350, 10)).toBe(20);
    expect(hueDistance(10, 350)).toBe(20);
    expect(hueDistance(0, 180)).toBe(180);
    expect(hueDistance(-30, 30)).toBe(60);
  });
});

describe("isNeutral", () => {
  it("treats near-white, near-black and greys as neutrals", () => {
    expect(isNeutral("#ffffff")).toBe(true);
    expect(isNeutral("#fafafa")).toBe(true);
    expect(isNeutral("#000000")).toBe(true);
    expect(isNeutral("#111111")).toBe(true);
    expect(isNeutral("#808080")).toBe(true);
  });

  it("keeps saturated colours", () => {
    expect(isNeutral(INDIGO)).toBe(false);
    expect(isNeutral(ORANGE)).toBe(false);
  });
});

describe("snapToLogoColour", () => {
  it("snaps a quantised swatch to the exact logo colour", () => {
    expect(snapToLogoColour("#3c3484", [INDIGO, ORANGE])).toBe(INDIGO);
    expect(snapToLogoColour("#ec7c1c", [INDIGO, ORANGE])).toBe(ORANGE);
  });

  it("prefers the most frequent logo colour when several are close", () => {
    expect(snapToLogoColour("#3c3484", ["#3a3286", INDIGO])).toBe("#3a3286");
  });

  it("keeps the swatch when no logo colour is close", () => {
    expect(snapToLogoColour("#00ff00", [INDIGO, ORANGE])).toBe("#00ff00");
  });
});

describe("mergeSwatches", () => {
  it("merges identical colours and sorts by population", () => {
    const merged = mergeSwatches([
      { hex: ORANGE, population: 10 },
      { hex: INDIGO, population: 15 },
      { hex: "#EF7F1A", population: 10 },
    ]);
    expect(merged).toEqual([
      { hex: ORANGE, population: 20 },
      { hex: INDIGO, population: 15 },
    ]);
  });
});

describe("pickBrandColours", () => {
  it("picks the most populous saturated colour as primary and a distinct one as secondary", () => {
    const picks = pickBrandColours([
      { hex: ORANGE, population: 100 },
      { hex: INDIGO, population: 250 },
      { hex: "#ffffff", population: 900 },
    ]);
    expect(picks.primary).toEqual({ hex: INDIGO, generated: false });
    expect(picks.secondary).toEqual({ hex: ORANGE, generated: false });
  });

  it("ignores zero-population (generator-invented) swatches", () => {
    const picks = pickBrandColours([
      { hex: INDIGO, population: 10 },
      { hex: "#2a9d8f", population: 0 },
    ]);
    expect(picks.secondary.generated).toBe(true);
  });

  it("skips a second colour that is too close to the primary (ΔE ≤ 20)", () => {
    const picks = pickBrandColours([
      { hex: INDIGO, population: 100 },
      { hex: "#3f3790", population: 90 },
      { hex: ORANGE, population: 10 },
    ]);
    expect(picks.secondary.hex).toBe(ORANGE);
  });

  it("uses a third distinct logo colour as accent, choosing the most vibrant", () => {
    const picks = pickBrandColours([
      { hex: INDIGO, population: 100 },
      { hex: ORANGE, population: 50 },
      { hex: "#6b8e6b", population: 30 },
      { hex: "#e0115f", population: 20 },
    ]);
    expect(picks.accent).toEqual({ hex: "#e0115f", generated: false });
    expect(picks.notes).toEqual([]);
  });

  it("generates and flags missing colours for a one-colour logo", () => {
    const picks = pickBrandColours([{ hex: INDIGO, population: 100 }]);
    expect(picks.secondary.generated).toBe(true);
    expect(picks.accent.generated).toBe(true);
    expect(deltaE(picks.secondary.hex, INDIGO)).toBeGreaterThan(20);
    expect(deltaE(picks.accent.hex, picks.secondary.hex)).toBeGreaterThan(20);
    expect(picks.notes).toHaveLength(2);
  });

  it("fails when the logo has no saturated colour at all", () => {
    expect(() => pickBrandColours([{ hex: "#000000", population: 5 }])).toThrow(
      /no saturated colour/,
    );
    expect(() => pickBrandColours([])).toThrow();
  });
});

describe("freestHue", () => {
  it("returns the middle of the largest gap", () => {
    expect(freestHue([0, 90, 180])).toBe(270);
    expect(freestHue([10])).toBe(190);
  });
});

describe("buildScale", () => {
  it("has all 11 steps, lightest to darkest, with the exact base colour at the nearest step", () => {
    const { scale, anchorStep } = buildScale(ORANGE);
    expect(Object.keys(scale).map(Number)).toEqual([...STEPS]);
    expect(anchorStep).toBe(nearestStep(ORANGE));
    expect(scale[anchorStep]).toBe(ORANGE);
    const lightness = STEPS.map((s) => toOklch(scale[s]).l);
    for (let i = 1; i < lightness.length; i++) {
      expect(lightness[i]).toBeLessThan(lightness[i - 1] ?? Infinity);
    }
  });

  it("keeps the base hue across the scale", () => {
    const { scale } = buildScale(INDIGO);
    for (const step of [100, 300, 500, 700, 900] as const) {
      expect(hueDistance(hueOf(scale[step]), hueOf(INDIGO))).toBeLessThan(8);
    }
  });

  it("produces valid hex for every step, even for very saturated colours", () => {
    const { scale } = buildScale("#00ff00");
    for (const step of STEPS) expect(scale[step]).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("buildNeutralScale", () => {
  it("is near-grey, tinted toward the primary hue, and runs light to dark", () => {
    const scale = buildNeutralScale(INDIGO);
    for (const step of STEPS) expect(toOklch(scale[step]).c).toBeLessThan(0.02);
    expect(hueDistance(hueOf(scale[500]), hueOf(INDIGO))).toBeLessThan(15);
    expect(contrastOnWhite(scale[900])).toBeGreaterThan(AA_TEXT);
    expect(contrastOnWhite(scale[600])).toBeGreaterThan(AA_TEXT);
  });
});

describe("pickActionShades", () => {
  it("uses the raw logo colour when white text on it reaches 4.5:1", () => {
    const { scale, anchorStep } = buildScale(INDIGO);
    const shades = pickActionShades(scale, anchorStep);
    expect(shades.action).toBe(anchorStep);
    expect(shades.darkened).toBe(false);
    expect(STEPS.indexOf(shades.hover)).toBe(STEPS.indexOf(shades.action) + 1);
  });

  it("darkens to the nearest passing shade when the raw colour fails", () => {
    const { scale, anchorStep } = buildScale(ORANGE);
    const shades = pickActionShades(scale, anchorStep);
    expect(shades.darkened).toBe(true);
    expect(STEPS.indexOf(shades.action)).toBeGreaterThan(STEPS.indexOf(anchorStep));
    expect(contrastOnWhite(scale[shades.action])).toBeGreaterThanOrEqual(AA_TEXT);
    const lighter = STEPS[STEPS.indexOf(shades.action) - 1];
    if (lighter !== undefined && STEPS.indexOf(lighter) >= STEPS.indexOf(anchorStep)) {
      expect(contrastOnWhite(scale[lighter])).toBeLessThan(AA_TEXT);
    }
  });

  it("hover keeps at least the action's contrast", () => {
    for (const hex of [INDIGO, ORANGE, "#00818c", "#e0115f"]) {
      const { scale, anchorStep } = buildScale(hex);
      const { action, hover } = pickActionShades(scale, anchorStep);
      expect(contrastOnWhite(scale[hover])).toBeGreaterThanOrEqual(contrastOnWhite(scale[action]));
    }
  });
});

describe("pickSemantic", () => {
  it("keeps the fixed colour when it does not clash", () => {
    const pick = pickSemantic("error", [INDIGO, ORANGE]);
    expect(pick.hueShift).toBe(0);
    expect(pick.stillClashes).toBe(false);
  });

  it("rotates warning amber away from an orange brand colour until clearly different", () => {
    const pick = pickSemantic("warning", [INDIGO, ORANGE]);
    expect(pick.hueShift).toBeGreaterThan(0);
    expect(pick.stillClashes).toBe(false);
    expect(deltaE(pick.hex, ORANGE)).toBeGreaterThan(20);
    expect(deltaE(pickSemantic("warning", [INDIGO, ORANGE]).hex, ORANGE)).toBeGreaterThan(20);
  });

  it("rotates in the direction that moves away from the clashing hue", () => {
    // A red-orange brand colour sits below amber's hue, so amber must rotate upward (toward yellow).
    const pick = pickSemantic("warning", ["#e8590c"]);
    expect(pick.hueShift).toBeGreaterThanOrEqual(0);
  });
});
