/** Text clean-up shared by request schemas (§15.3: whitespace, zero-width characters, Unicode). */

export const CONTROL_CHARACTERS = /\p{Cc}/u;
/** Invisible characters people paste by accident (zero-width space/joiners, word joiner, BOM). */
export const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/g;

/** Length as people count it: emoji and other astral characters count once. */
export function codePoints(value: string): number {
  // Array.from iterates code points, not UTF-16 units.
  return Array.from(value).length;
}

/**
 * For search input: compatibility-normalised (full-width "ＲＴＸ" becomes "RTX"), without zero-width
 * or control characters, trimmed, with runs of whitespace collapsed to one space.
 */
export function normaliseSearchText(value: string): string {
  return value
    .normalize("NFKC")
    .replace(ZERO_WIDTH, "")
    .replace(/\p{Cc}/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}
