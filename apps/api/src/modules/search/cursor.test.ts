import type { ProductSort } from "@icon/shared/catalog";
import { describe, expect, it } from "vitest";
import { AppError } from "../../lib/errors.ts";
import { decodeCursor, encodeCursor } from "./cursor.ts";

const ID = "0190c3a0-0000-7000-8000-000000000001";
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

function expectInvalid(run: () => unknown) {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("INVALID_CURSOR");
    return;
  }
  throw new Error("expected INVALID_CURSOR");
}

describe("pagination cursors", () => {
  it("round-trips numeric and timestamp positions", () => {
    const price = encodeCursor("price_asc", "full", { key: 2_999, id: ID });
    expect(decodeCursor(price, "price_asc")).toEqual({
      mode: "full",
      position: { key: 2_999, id: ID },
    });
    const at = "2026-11-03T12:00:00.000Z";
    const newest = encodeCursor("newest", "none", { key: at, id: ID });
    expect(decodeCursor(newest, "newest")).toEqual({ mode: "none", position: { key: at, id: ID } });
  });

  it("is URL-safe", () => {
    expect(encodeCursor("relevance", "fuzzy", { key: 0.123456789, id: ID })).toMatch(/^[\w-]+$/);
  });

  it("refuses a cursor from another sort", () => {
    const cursor = encodeCursor("price_asc", "none", { key: 1, id: ID });
    expectInvalid(() => decodeCursor(cursor, "price_desc"));
  });

  it.each<[string, ProductSort, string]>([
    ["not base64 JSON", "newest", "%%%"],
    ["garbage", "newest", "abc"],
    [
      "wrong version",
      "newest",
      encode({ v: 2, s: "newest", m: "none", k: "2026-11-03T12:00:00Z", i: ID }),
    ],
    ["unknown mode", "rating", encode({ v: 1, s: "rating", m: "magic", k: 1, i: ID })],
    ["extra fields", "rating", encode({ v: 1, s: "rating", m: "none", k: 1, i: ID, x: 1 })],
    ["bad id", "rating", encode({ v: 1, s: "rating", m: "none", k: 1, i: "1; DROP TABLE" })],
    ["number for newest", "newest", encode({ v: 1, s: "newest", m: "none", k: 5, i: ID })],
    [
      "text for price",
      "price_asc",
      encode({ v: 1, s: "price_asc", m: "none", k: "2026-11-03T12:00:00Z", i: ID }),
    ],
    ["non-date text", "newest", encode({ v: 1, s: "newest", m: "none", k: "yesterday", i: ID })],
  ])("refuses %s", (_name, sort, cursor) => {
    expectInvalid(() => decodeCursor(cursor, sort));
  });
});
