/** Assembles the full brand palette (CLAUDE.md §18.2 steps 2–6) from logo swatches. Pure. */
import {
  AA_LARGE_AND_UI,
  AA_TEXT,
  STEPS,
  buildNeutralScale,
  buildScale,
  contrastOnWhite,
  firstPassingStep,
  pickActionShades,
  pickBrandColours,
  pickSemantic,
  snapToLogoColour,
} from "./palette.ts";
import type { Scale, SemanticName, Step, Swatch } from "./palette.ts";

export interface BrandColour {
  /** The colour as it appears in the logo (or as generated). Decorative use only if it fails contrast. */
  base: string;
  generated: boolean;
  /** Step of `scale` that holds `base` exactly. */
  baseStep: Step;
  /** Buttons (white text) and links on white: ≥ 4.5:1. */
  actionStep: Step;
  hoverStep: Step;
  /** True when `base` failed 4.5:1 and a darker shade is used for actions. */
  darkened: boolean;
  scale: Scale;
}

export interface SemanticColour {
  base: string;
  hueShift: number;
  stillClashes: boolean;
  baseStep: Step;
  /** Text, icons and solid backgrounds with white text: ≥ 4.5:1 on white. */
  strongStep: Step;
  scale: Scale;
}

export interface ContrastRow {
  token: string;
  hex: string;
  onWhite: number;
  aaText: boolean;
  aaLargeUi: boolean;
}

export interface Brand {
  primary: BrandColour;
  secondary: BrandColour;
  accent: BrandColour;
  neutral: Scale;
  semantic: Record<SemanticName, SemanticColour>;
  contrast: ContrastRow[];
  notes: string[];
}

const SEMANTIC_NAMES: readonly SemanticName[] = ["success", "warning", "error", "info"];

function brandColour(base: string, generated: boolean): BrandColour {
  const { scale, anchorStep } = buildScale(base);
  const { action, hover, darkened } = pickActionShades(scale, anchorStep);
  return {
    base,
    generated,
    baseStep: anchorStep,
    actionStep: action,
    hoverStep: hover,
    darkened,
    scale,
  };
}

function semanticColour(name: SemanticName, brandHexes: readonly string[]): SemanticColour {
  const pick = pickSemantic(name, brandHexes);
  const { scale, anchorStep } = buildScale(pick.hex);
  const strongStep = firstPassingStep(scale, anchorStep, AA_TEXT);
  if (strongStep === undefined) throw new Error(`No ${name} shade reaches ${AA_TEXT}:1 on white.`);
  return {
    base: pick.hex,
    hueShift: pick.hueShift,
    stillClashes: pick.stillClashes,
    baseStep: anchorStep,
    strongStep,
    scale,
  };
}

function contrastRows(name: string, scale: Scale): ContrastRow[] {
  return STEPS.map((step) => {
    const onWhite = contrastOnWhite(scale[step]);
    return {
      token: `${name}-${step}`,
      hex: scale[step],
      onWhite: Math.round(onWhite * 100) / 100,
      aaText: onWhite >= AA_TEXT,
      aaLargeUi: onWhite >= AA_LARGE_AND_UI,
    };
  });
}

/**
 * @param swatches Vibrant swatches (population-weighted).
 * @param logoColours Exact opaque logo pixel colours, most frequent first, used to snap swatches.
 */
export function buildBrand(swatches: readonly Swatch[], logoColours: readonly string[]): Brand {
  const snapped = swatches.map((s) => ({ ...s, hex: snapToLogoColour(s.hex, logoColours) }));
  const picks = pickBrandColours(snapped);
  const notes = [...picks.notes];

  const primary = brandColour(picks.primary.hex, false);
  const secondary = brandColour(picks.secondary.hex, picks.secondary.generated);
  const accent = brandColour(picks.accent.hex, picks.accent.generated);

  for (const [role, colour] of Object.entries({ primary, secondary, accent })) {
    if (colour.darkened) {
      notes.push(
        `${role} ${colour.base} is ${contrastOnWhite(colour.base).toFixed(2)}:1 on white (below ${AA_TEXT}:1), so buttons and links use ${role}-${colour.actionStep} ${colour.scale[colour.actionStep]}; keep the logo colour for decoration.`,
      );
    }
  }

  const brandHexes = [primary.base, secondary.base, accent.base];
  const semantic = Object.fromEntries(
    SEMANTIC_NAMES.map((name) => [name, semanticColour(name, brandHexes)]),
  ) as Record<SemanticName, SemanticColour>;
  for (const name of SEMANTIC_NAMES) {
    const s = semantic[name];
    if (s.hueShift !== 0) {
      notes.push(
        `${name} hue shifted ${s.hueShift > 0 ? "+" : ""}${s.hueShift}° to stay distinct from the brand colours${s.stillClashes ? " but still clashes; review it" : ""}.`,
      );
    }
  }

  const neutral = buildNeutralScale(primary.base);
  const contrast = [
    ...contrastRows("primary", primary.scale),
    ...contrastRows("secondary", secondary.scale),
    ...contrastRows("accent", accent.scale),
    ...contrastRows("neutral", neutral),
    ...SEMANTIC_NAMES.flatMap((name) => contrastRows(name, semantic[name].scale)),
  ];

  return { primary, secondary, accent, neutral, semantic, contrast, notes };
}
