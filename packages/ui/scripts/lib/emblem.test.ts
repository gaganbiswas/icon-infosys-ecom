import { describe, expect, it } from "vitest";
import { findLeadingBlock, parseBox } from "./emblem.ts";
import type { Rgba } from "./image.ts";

/** Builds an RGBA image from rows of characters: "#" is opaque, "." is transparent. */
function image(rows: string[]): Rgba {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const data = Buffer.alloc(width * height * 4);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row.charAt(x) === "#") data[(y * width + x) * 4 + 3] = 255;
    }
  });
  return { data, width, height };
}

describe("findLeadingBlock", () => {
  it("returns the bounding box of the left-most block before a transparent gap", () => {
    const img = image(["..........", ".##....###", ".###...###", "..#....###", ".........."]);
    expect(findLeadingBlock(img, 3)).toEqual({ left: 1, top: 1, width: 3, height: 3 });
  });

  it("does not split the emblem on a gap narrower than minGap", () => {
    const img = image(["#.#....##", "#.#....##"]);
    expect(findLeadingBlock(img, 3)).toEqual({ left: 0, top: 0, width: 3, height: 2 });
  });

  it("asks for --icon-box when nothing separates an emblem from the wordmark", () => {
    expect(() => findLeadingBlock(image(["##########"]), 3)).toThrow(/--icon-box/);
  });

  it("fails on a fully transparent image", () => {
    expect(() => findLeadingBlock(image(["....", "...."]), 2)).toThrow(/no visible pixels/);
  });
});

describe("parseBox", () => {
  it("parses left,top,width,height", () => {
    expect(parseBox("0, 4,580,544")).toEqual({ left: 0, top: 4, width: 580, height: 544 });
  });

  it.each(["1,2,3", "1,2,3,4,5", "a,b,c,d", "-1,0,10,10", "0,0,1.5,10", "0,0,0,10"])(
    "rejects %s",
    (value) => {
      expect(() => parseBox(value)).toThrow();
    },
  );
});
