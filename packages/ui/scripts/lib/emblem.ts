/**
 * Square icons cannot use the wide "ICON Infosys" lockup, so they are cut from the emblem: the first
 * block of visible pixels from the left, separated from the wordmark by fully transparent columns.
 * Approved by the owner (CLAUDE.md §18.4). Pure functions so the rule is unit-tested.
 */
import type { Rgba } from "./image.ts";

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

function columnHasInk(image: Rgba, x: number): boolean {
  for (let y = 0; y < image.height; y++) {
    if ((image.data[(y * image.width + x) * 4 + 3] ?? 0) > 0) return true;
  }
  return false;
}

function rowHasInk(image: Rgba, y: number, left: number, right: number): boolean {
  for (let x = left; x <= right; x++) {
    if ((image.data[(y * image.width + x) * 4 + 3] ?? 0) > 0) return true;
  }
  return false;
}

/**
 * Bounding box of the leading (left-most) block of visible pixels. A block ends at a run of at least
 * `minGap` fully transparent columns (default: 1% of the width, at least 4 px).
 */
export function findLeadingBlock(
  image: Rgba,
  minGap = Math.max(4, Math.round(image.width / 100)),
): Box {
  let left = -1;
  let right = -1;
  let emptyRun = 0;
  for (let x = 0; x < image.width; x++) {
    if (columnHasInk(image, x)) {
      if (left === -1) left = x;
      right = x;
      emptyRun = 0;
    } else if (left !== -1 && ++emptyRun >= minGap) {
      break;
    }
  }
  if (left === -1) throw new Error("The image has no visible pixels.");
  if (right === image.width - 1 || emptyRun < minGap) {
    throw new Error(
      "Could not find a transparent gap separating an emblem from the wordmark. Pass --icon-box=left,top,width,height.",
    );
  }

  let top = 0;
  while (top < image.height && !rowHasInk(image, top, left, right)) top++;
  let bottom = image.height - 1;
  while (bottom > top && !rowHasInk(image, bottom, left, right)) bottom--;
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

/** Parses "left,top,width,height" (non-negative integers, positive size) from the CLI. */
export function parseBox(value: string): Box {
  const parts = value.split(",").map((p) => p.trim());
  const numbers = parts.map(Number);
  if (parts.length !== 4 || numbers.some((n) => !Number.isInteger(n) || n < 0)) {
    throw new Error(
      `--icon-box must be four non-negative integers "left,top,width,height", got "${value}".`,
    );
  }
  const [left = 0, top = 0, width = 0, height = 0] = numbers;
  if (width === 0 || height === 0) throw new Error("--icon-box width and height must be positive.");
  return { left, top, width, height };
}
