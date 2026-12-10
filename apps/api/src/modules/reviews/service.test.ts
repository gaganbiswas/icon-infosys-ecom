import { describe, expect, it } from "vitest";
import { decodeReviewCursor, encodeReviewCursor, reviewAuthor } from "./service.ts";

describe("reviewAuthor", () => {
  it.each([
    ["Anne-Marie O'Brien", "Anne-Marie O."],
    ["  jo   smith ", "jo S."],
    ["Cher", "Cher"],
    ["Zoë Ångström", "Zoë Å."],
    ["Ada 😀", "Ada 😀."],
    ["", "A customer"],
    ["   ", "A customer"],
    [null, "A customer"],
    [undefined, "A customer"],
  ])("%j → %j", (name, expected) => {
    expect(reviewAuthor(name)).toBe(expected);
  });
});

describe("review cursors", () => {
  it("round-trips and refuses anything else", () => {
    const position = {
      createdAt: new Date("2026-11-03T12:00:00.000Z"),
      id: "0190c3a0-0000-7000-8000-000000000001",
    };
    expect(decodeReviewCursor(encodeReviewCursor(position))).toEqual(position);
    for (const bad of ["abc", Buffer.from('{"v":1,"c":"x","i":"y"}').toString("base64url")]) {
      expect(() => decodeReviewCursor(bad)).toThrow("no longer valid");
    }
  });
});
