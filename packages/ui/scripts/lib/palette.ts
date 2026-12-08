/**
 * Pure colour logic for `extract-brand.ts` (CLAUDE.md §18.2). No I/O here so every rule is unit-tested.
 * All colour maths goes through `culori`; contrast is WCAG 2.x relative luminance.
 */
import { clampChroma, converter, differenceCiede2000, formatHex, wcagContrast } from "culori";
import type { Oklch } from "culori";

export const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
export type Step = (typeof STEPS)[number];
export type Scale = Record<Step, string>;

/** WCAG 2.2 AA thresholds. */
export const AA_TEXT = 4.5;
export const AA_LARGE_AND_UI = 3;
/** §18.2: colours must differ by more than this CIEDE2000 distance to count as "clearly different". */
export const DISTINCT_DELTA_E = 20;

const HEX = /^#[0-9a-f]{6}$/i;
const toOklchColour = converter("oklch");
const ciede2000 = differenceCiede2000();

export function toOklch(hex: string): Oklch {
  const colour = HEX.test(hex) ? toOklchColour(hex) : undefined;
  if (!colour) throw new Error(`Expected a #rrggbb colour, got "${hex}"`);
  return colour;
}

/** Lower-case #rrggbb, clamped into sRGB by reducing chroma (keeps lightness and hue). */
export function oklchToHex(colour: Oklch): string {
  return formatHex(clampChroma(colour, "oklch"));
}

export function deltaE(a: string, b: string): number {
  return ciede2000(a, b);
}

export function contrast(a: string, b: string): number {
  return wcagContrast(a, b);
}

export function contrastOnWhite(hex: string): number {
  return contrast(hex, "#ffffff");
}

export function hueOf(hex: string): number {
  return toOklch(hex).h ?? 0;
}

/** Shortest distance between two hues on the colour wheel, 0–180. */
export function hueDistance(a: number, b: number): number {
  const d = Math.abs((((a - b) % 360) + 360) % 360);
  return d > 180 ? 360 - d : d;
}

/**
 * §18.2 step 2: near-white, near-black and grey colours are not brand colours; they become neutrals.
 * Transparent pixels never reach this point (filtered while reading the image).
 */
export function isNeutral(hex: string): boolean {
  const { l, c } = toOklch(hex);
  return l >= 0.95 || l <= 0.15 || c < 0.04;
}

export interface Swatch {
  hex: string;
  population: number;
}

/**
 * Quantisers return approximate colours. Snap each swatch to the most frequent real logo pixel colour
 * within `maxDeltaE` so tokens carry the exact logo colour. `logoColours` must be sorted by count, desc.
 */
export function snapToLogoColour(
  hex: string,
  logoColours: readonly string[],
  maxDeltaE = 8,
): string {
  for (const candidate of logoColours) {
    if (deltaE(hex, candidate) <= maxDeltaE) return candidate.toLowerCase();
  }
  return hex.toLowerCase();
}

/** Merge swatches that are the same colour (ΔE < 2), summing population; sorted by population, desc. */
export function mergeSwatches(swatches: readonly Swatch[]): Swatch[] {
  const merged: Swatch[] = [];
  for (const swatch of swatches) {
    const same = merged.find((m) => deltaE(m.hex, swatch.hex) < 2);
    if (same) {
      same.population += swatch.population;
    } else {
      merged.push({ hex: swatch.hex.toLowerCase(), population: swatch.population });
    }
  }
  return merged.sort((a, b) => b.population - a.population);
}

export type BrandRole = "primary" | "secondary" | "accent";

export interface BrandPick {
  hex: string;
  /** True when the logo did not contain a suitable colour and one was generated (§18.2 step 3). */
  generated: boolean;
}

export interface BrandPicks {
  primary: BrandPick;
  secondary: BrandPick;
  accent: BrandPick;
  notes: string[];
}

/** Hues already "taken" by semantic colours, so generated brand hues stay distinguishable from them. */
export const SEMANTIC_BASES = {
  success: { l: 0.627, c: 0.17, h: 149.2 },
  warning: { l: 0.666, c: 0.157, h: 58.3 },
  error: { l: 0.577, c: 0.215, h: 27.3 },
  info: { l: 0.546, c: 0.215, h: 262.9 },
} as const;
export type SemanticName = keyof typeof SEMANTIC_BASES;

/** The hue (whole degrees) furthest from every hue in `taken`. Ties go to the lowest hue. */
export function freestHue(taken: readonly number[]): number {
  let best = 0;
  let bestGap = -1;
  for (let h = 0; h < 360; h++) {
    const gap = Math.min(...taken.map((t) => hueDistance(h, t)));
    if (gap > bestGap) {
      best = h;
      bestGap = gap;
    }
  }
  return best;
}

/**
 * A harmonious generated colour: the freest hue on the wheel, with lightness and chroma borrowed from
 * the primary so it sits in the same visual family.
 */
export function generateHarmonious(primaryHex: string, takenHues: readonly number[]): string {
  const primary = toOklch(primaryHex);
  const h = freestHue(takenHues);
  const l = Math.min(Math.max(primary.l, 0.55), 0.68);
  const c = Math.max(primary.c, 0.15);
  return oklchToHex({ mode: "oklch", l, c, h });
}

/** §18.2 step 3: choose primary, secondary and accent from population-weighted swatches. */
export function pickBrandColours(swatches: readonly Swatch[]): BrandPicks {
  const candidates = mergeSwatches(swatches.filter((s) => s.population > 0 && !isNeutral(s.hex)));
  const first = candidates[0];
  if (!first) {
    throw new Error("The logo has no saturated colour to use as the primary brand colour.");
  }
  const notes: string[] = [];
  const semanticHues = Object.values(SEMANTIC_BASES).map((s) => s.h);

  const secondaryFound = candidates
    .slice(1)
    .find((c) => deltaE(c.hex, first.hex) > DISTINCT_DELTA_E);
  const secondary: BrandPick = secondaryFound
    ? { hex: secondaryFound.hex, generated: false }
    : {
        hex: generateHarmonious(first.hex, [hueOf(first.hex), ...semanticHues]),
        generated: true,
      };
  if (secondary.generated) {
    notes.push("The logo has one brand colour; the secondary colour was generated.");
  }

  const used = [first.hex, secondary.hex];
  const accentFound = candidates
    .filter((c) => used.every((u) => deltaE(c.hex, u) > DISTINCT_DELTA_E))
    .sort((a, b) => toOklch(b.hex).c - toOklch(a.hex).c)[0];
  const accent: BrandPick = accentFound
    ? { hex: accentFound.hex, generated: false }
    : {
        hex: generateHarmonious(first.hex, [...used.map(hueOf), ...semanticHues]),
        generated: true,
      };
  if (accent.generated) {
    notes.push(
      "The logo has no third distinct colour; the accent was generated with culori at the hue furthest from the brand and semantic colours.",
    );
  }

  return { primary: { hex: first.hex, generated: false }, secondary, accent, notes };
}

// Target OKLCH lightness per step, and chroma as a fraction of the base colour's chroma.
const SCALE_LIGHTNESS: Record<Step, number> = {
  50: 0.97,
  100: 0.935,
  200: 0.88,
  300: 0.8,
  400: 0.71,
  500: 0.62,
  600: 0.53,
  700: 0.45,
  800: 0.38,
  900: 0.31,
  950: 0.24,
};
const SCALE_CHROMA: Record<Step, number> = {
  50: 0.12,
  100: 0.22,
  200: 0.4,
  300: 0.62,
  400: 0.85,
  500: 1,
  600: 1,
  700: 0.92,
  800: 0.82,
  900: 0.7,
  950: 0.58,
};

export interface BuiltScale {
  scale: Scale;
  /** The step that holds the exact base colour. */
  anchorStep: Step;
}

/** The step whose target lightness is closest to the colour's lightness. */
export function nearestStep(hex: string): Step {
  const { l } = toOklch(hex);
  let best: Step = 500;
  for (const step of STEPS) {
    if (Math.abs(SCALE_LIGHTNESS[step] - l) < Math.abs(SCALE_LIGHTNESS[best] - l)) best = step;
  }
  return best;
}

/**
 * §18.2 step 4: a 50–950 tint/shade scale in OKLCH at the base hue. The step nearest the base colour's
 * lightness holds the exact base colour, so the logo colour itself is a token.
 */
export function buildScale(baseHex: string): BuiltScale {
  const base = toOklch(baseHex);
  const anchorStep = nearestStep(baseHex);
  const entries = STEPS.map((step) => {
    if (step === anchorStep) return [step, baseHex.toLowerCase()] as const;
    const colour: Oklch = {
      mode: "oklch",
      l: SCALE_LIGHTNESS[step],
      c: base.c * SCALE_CHROMA[step],
      h: base.h ?? 0,
    };
    return [step, oklchToHex(colour)] as const;
  });
  return { scale: Object.fromEntries(entries) as Scale, anchorStep };
}

const NEUTRAL_LIGHTNESS: Record<Step, number> = {
  50: 0.985,
  100: 0.967,
  200: 0.922,
  300: 0.87,
  400: 0.708,
  500: 0.556,
  600: 0.439,
  700: 0.371,
  800: 0.269,
  900: 0.205,
  950: 0.145,
};
const NEUTRAL_CHROMA: Record<Step, number> = {
  50: 0.002,
  100: 0.003,
  200: 0.005,
  300: 0.007,
  400: 0.011,
  500: 0.013,
  600: 0.013,
  700: 0.012,
  800: 0.01,
  900: 0.008,
  950: 0.006,
};

/** §18.2 step 4: neutral greys tinted slightly toward the primary hue. */
export function buildNeutralScale(primaryHex: string): Scale {
  const h = hueOf(primaryHex);
  const entries = STEPS.map(
    (step) =>
      [
        step,
        oklchToHex({ mode: "oklch", l: NEUTRAL_LIGHTNESS[step], c: NEUTRAL_CHROMA[step], h }),
      ] as const,
  );
  return Object.fromEntries(entries) as Scale;
}

export interface SemanticPick {
  hex: string;
  /** Degrees the hue was rotated away from a clashing brand colour; 0 when unchanged. */
  hueShift: number;
  /** True if no shift within the limit cleared the clash. */
  stillClashes: boolean;
}

const MAX_SEMANTIC_SHIFT = 45;
const SEMANTIC_SHIFT_STEP = 5;

/**
 * §18.2 step 5: fixed semantic colours. If one is within ΔE 20 of a brand colour, rotate its hue away
 * from that brand colour in 5° steps (max 45°) until it is clearly different.
 */
export function pickSemantic(name: SemanticName, brandHexes: readonly string[]): SemanticPick {
  const base = SEMANTIC_BASES[name];
  const at = (shift: number): string =>
    oklchToHex({ mode: "oklch", l: base.l, c: base.c, h: (base.h + shift + 360) % 360 });
  const clashing = (hex: string): string | undefined =>
    brandHexes.find((b) => deltaE(hex, b) <= DISTINCT_DELTA_E);

  const original = at(0);
  const clash = clashing(original);
  if (!clash) return { hex: original, hueShift: 0, stillClashes: false };

  // Rotate in the direction that increases the hue distance to the clashing brand colour.
  const brandHue = hueOf(clash);
  const direction = hueDistance(base.h + 1, brandHue) > hueDistance(base.h, brandHue) ? 1 : -1;
  for (let shift = SEMANTIC_SHIFT_STEP; shift <= MAX_SEMANTIC_SHIFT; shift += SEMANTIC_SHIFT_STEP) {
    const hex = at(shift * direction);
    if (!clashing(hex)) return { hex, hueShift: shift * direction, stillClashes: false };
  }
  return {
    hex: at(MAX_SEMANTIC_SHIFT * direction),
    hueShift: MAX_SEMANTIC_SHIFT * direction,
    stillClashes: true,
  };
}

/** The lightest step at or after `from` (going darker) that meets `ratio` against white. */
export function firstPassingStep(scale: Scale, from: Step, ratio: number): Step | undefined {
  return STEPS.slice(STEPS.indexOf(from)).find((step) => contrastOnWhite(scale[step]) >= ratio);
}

export interface ActionShades {
  /** Button background with white text, and link colour on white: ≥ 4.5:1. */
  action: Step;
  /** One step darker than `action` (or `action` itself at 950), for hover/pressed states. */
  hover: Step;
  /** True when the raw logo colour failed and a darker shade was substituted (§18.2 step 6). */
  darkened: boolean;
}

/**
 * §18.2 step 6: use the raw logo colour for buttons and links if white text on it reaches 4.5:1;
 * otherwise the nearest darker shade from its scale that does.
 */
export function pickActionShades(scale: Scale, anchorStep: Step): ActionShades {
  const action = firstPassingStep(scale, anchorStep, AA_TEXT);
  if (action === undefined) {
    throw new Error(`No shade of ${scale[anchorStep]} reaches ${AA_TEXT}:1 against white.`);
  }
  // Hover goes darker so white text keeps at least the action's contrast; 950 has nowhere to go.
  const hover = STEPS[STEPS.indexOf(action) + 1] ?? action;
  return { action, hover, darkened: action !== anchorStep };
}
