/**
 * Opaque pagination cursors: the last sort key and product ID of the previous page, plus the
 * sort and text mode they belong to, so a cursor cannot be replayed against a different order.
 */
import type { ProductSort } from "@icon/shared/catalog";
import { PRODUCT_SORTS } from "@icon/shared/catalog";
import { z } from "zod";
import { AppError } from "../../lib/errors.ts";
import type { CursorPosition, TextMode } from "./engine.ts";

const cursorSchema = z.strictObject({
  v: z.literal(1),
  s: z.enum(PRODUCT_SORTS),
  m: z.enum(["none", "full", "fuzzy"]),
  k: z.union([z.number(), z.iso.datetime()]),
  i: z.uuid(),
});

export type CursorMode = TextMode | "none";

export const invalidCursor = () =>
  new AppError(
    400,
    "INVALID_CURSOR",
    "This page link is no longer valid. Start from the first page.",
  );

export function encodeCursor(
  sort: ProductSort,
  mode: CursorMode,
  position: CursorPosition,
): string {
  return Buffer.from(
    JSON.stringify({ v: 1, s: sort, m: mode, k: position.key, i: position.id }),
  ).toString("base64url");
}

export function decodeCursor(
  cursor: string,
  sort: ProductSort,
): { mode: CursorMode; position: CursorPosition } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw invalidCursor();
  }
  const result = cursorSchema.safeParse(parsed);
  if (!result.success || result.data.s !== sort) throw invalidCursor();
  const { m, k, i } = result.data;
  const textual = typeof k === "string";
  // Only "newest" pages by timestamp; every other order by a number.
  if (textual !== (sort === "newest")) throw invalidCursor();
  return { mode: m, position: { key: k, id: i } };
}
