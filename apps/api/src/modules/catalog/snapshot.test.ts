import { describe, expect, it } from "vitest";
import { priceSummary, rating, stockStatus } from "./service.ts";
import { CatalogIndex, formatSpecValue, parseFilterValue, specEntries } from "./snapshot.ts";
import type { AttributeRow, CatalogSnapshot, CategoryRow } from "./snapshot.ts";

function category(id: string, parentId: string | null, position = 0, isActive = true): CategoryRow {
  return {
    id,
    parentId,
    name: id.charAt(0).toUpperCase() + id.slice(1),
    slug: id,
    description: null,
    position,
    isActive,
    metaTitle: null,
    metaDescription: null,
  };
}

function attribute(
  categoryId: string,
  key: string,
  position: number,
  extra: Partial<AttributeRow> = {},
): AttributeRow {
  return {
    categoryId,
    key,
    label: key,
    type: "TEXT",
    unit: null,
    isFilterable: true,
    isComparable: true,
    position,
    ...extra,
  };
}

const snapshot: CatalogSnapshot = {
  categories: [
    category("software", null, 2),
    category("computers", null, 0),
    category("laptops", "computers", 0),
    category("gaming", "laptops", 0),
    category("desktops", "computers", 1),
    category("clearance", null, 1, false),
    category("old", "clearance", 0),
  ],
  attributes: [
    attribute("laptops", "ram_gb", 0, { type: "NUMBER", unit: "GB" }),
    attribute("laptops", "gpu", 1),
    attribute("laptops", "os", 2),
    attribute("gaming", "gpu", 0, { label: "Graphics card" }),
    attribute("gaming", "refresh_hz", 1, { type: "NUMBER", unit: "Hz" }),
    attribute("computers", "warranty_years", 5, { type: "NUMBER" }),
  ],
  brands: [
    { id: "b1", slug: "acme", name: "Acme" },
    { id: "b2", slug: "zenith", name: "Zenith" },
  ],
};
const index = new CatalogIndex(snapshot);

describe("CatalogIndex", () => {
  it("builds the visible tree in position order", () => {
    const shape = (nodes: ReturnType<CatalogIndex["tree"]>): unknown[] =>
      nodes.map((n) => (n.children.length ? { [n.slug]: shape(n.children) } : n.slug));
    expect(shape(index.tree())).toEqual([
      { computers: [{ laptops: ["gaming"] }, "desktops"] },
      "software",
    ]);
  });

  it("hides inactive categories and everything below them", () => {
    expect(index.categoryBySlug("clearance")).toBeUndefined();
    expect(index.categoryBySlug("old")).toBeUndefined();
    expect(index.isVisible("old")).toBe(false);
    expect(index.visibleCategoryIds().sort()).toEqual(
      ["computers", "desktops", "gaming", "laptops", "software"].sort(),
    );
    expect(index.topLevel().map((c) => c.slug)).toEqual(["computers", "software"]);
  });

  it("returns subtrees and ancestry", () => {
    expect(index.subtreeIds("laptops").sort()).toEqual(["gaming", "laptops"]);
    expect(index.ancestry("gaming").map((c) => c.slug)).toEqual(["computers", "laptops", "gaming"]);
  });

  it("inherits attributes from ancestors; an override keeps the inherited place", () => {
    expect(index.attributesFor("gaming").map((a) => [a.key, a.label])).toEqual([
      ["warranty_years", "warranty_years"],
      ["ram_gb", "ram_gb"],
      ["gpu", "Graphics card"],
      ["os", "os"],
      ["refresh_hz", "refresh_hz"],
    ]);
    expect(index.attributesFor("desktops").map((a) => a.key)).toEqual(["warranty_years"]);
  });

  it("looks brands up by slug and ID", () => {
    expect(index.brandBySlug("acme")?.id).toBe("b1");
    expect(index.brandById("b2")?.slug).toBe("zenith");
    expect(index.brandBySlug("nobody")).toBeUndefined();
  });
});

describe("spec values", () => {
  it("formats for people", () => {
    expect(formatSpecValue(16, "GB")).toBe("16 GB");
    expect(formatSpecValue(1000, "GB")).toBe("1,000 GB");
    expect(formatSpecValue(1.25, "kg")).toBe("1.25 kg");
    expect(formatSpecValue(true, null)).toBe("Yes");
    expect(formatSpecValue(false, null)).toBe("No");
    expect(formatSpecValue("Windows 11", null)).toBe("Windows 11");
  });

  it("lists defined attributes in order, skipping unknown keys and wrong kinds", () => {
    const attributes = index.attributesFor("laptops");
    expect(
      specEntries(
        { os: "Windows 11", ram_gb: 16, gpu: { nested: true }, colour: "red" },
        attributes,
      ),
    ).toEqual([
      { key: "ram_gb", label: "ram_gb", value: 16, display: "16 GB" },
      { key: "os", label: "os", value: "Windows 11", display: "Windows 11" },
    ]);
    expect(specEntries(null, attributes)).toEqual([]);
    expect(specEntries([1, 2], attributes)).toEqual([]);
  });

  it.each([
    ["16", "NUMBER", 16],
    ["-2", "NUMBER", -2],
    ["15.6", "NUMBER", 15.6],
    ["1e3", "NUMBER", undefined],
    ["16GB", "NUMBER", undefined],
    ["", "NUMBER", undefined],
    ["true", "BOOLEAN", true],
    ["false", "BOOLEAN", false],
    ["yes", "BOOLEAN", undefined],
    ["Intel Arc", "TEXT", "Intel Arc"],
    ["Black", "ENUM", "Black"],
  ] as const)("parses %j as %s", (raw, type, expected) => {
    expect(parseFilterValue(raw, type)).toBe(expected);
  });
});

describe("prices, ratings and stock", () => {
  const v = (priceMinor: number, compareAtPriceMinor: number | null = null) => ({
    priceMinor,
    compareAtPriceMinor,
    currency: "INR",
  });

  it("summarises the cheapest variant", () => {
    expect(priceSummary([v(5_000), v(3_000, 4_000), v(9_000)])).toEqual({
      price: { amountMinor: 3_000, currency: "INR" },
      compareAtPrice: { amountMinor: 4_000, currency: "INR" },
      hasPriceRange: true,
    });
    expect(priceSummary([v(3_000), v(3_000)])?.hasPriceRange).toBe(false);
    expect(priceSummary([v(3_000, 3_000)])?.compareAtPrice).toBeNull();
    expect(priceSummary([])).toBeUndefined();
  });

  it("averages ratings to one decimal place", () => {
    expect(rating(0, 0)).toEqual({ average: null, count: 0 });
    expect(rating(14, 3)).toEqual({ average: 4.7, count: 3 });
  });

  it("reports stock levels, showing quantity only when low", () => {
    expect(stockStatus(0, 5)).toEqual({ status: "OUT_OF_STOCK", quantity: null });
    expect(stockStatus(5, 5)).toEqual({ status: "LOW_STOCK", quantity: 5 });
    expect(stockStatus(6, 5)).toEqual({ status: "IN_STOCK", quantity: null });
    expect(stockStatus(1, 0)).toEqual({ status: "IN_STOCK", quantity: null });
  });
});
