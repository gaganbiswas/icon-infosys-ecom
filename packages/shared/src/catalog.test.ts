import { describe, expect, it } from "vitest";
import {
  DEFAULT_PAGE_SIZE,
  autocompleteQuerySchema,
  compareQuerySchema,
  productListQuerySchema,
  searchQuerySchema,
  slugSchema,
  specFilterSchema,
} from "./catalog.ts";

const ID_A = "0190c3a0-0000-7000-8000-000000000001";
const ID_B = "0190c3a0-0000-7000-8000-000000000002";

describe("slugSchema", () => {
  it.each(["laptops", "gaming-laptops", "rtx-4070-ti", "a"])("accepts %s", (slug) => {
    expect(slugSchema.safeParse(slug).success).toBe(true);
  });

  it.each(["", "-laptops", "laptops-", "gaming--laptops", "Laptops", "gaming_laptops", "é", "a/b"])(
    "refuses %j",
    (slug) => {
      expect(slugSchema.safeParse(slug).success).toBe(false);
    },
  );
});

describe("specFilterSchema", () => {
  it("splits on the first colon and normalises the value", () => {
    expect(specFilterSchema.parse("gpu:NVIDIA  GeForce​ RTX 4070")).toEqual({
      key: "gpu",
      value: "NVIDIA GeForce RTX 4070",
    });
    expect(specFilterSchema.parse("connector:USB-C:3.2")).toEqual({
      key: "connector",
      value: "USB-C:3.2",
    });
  });

  it.each(["ram_gb", "ram_gb:", ":16", "RAM:16", "1ram:16", `${"k".repeat(65)}:1`])(
    "refuses %j",
    (raw) => {
      expect(specFilterSchema.safeParse(raw).success).toBe(false);
    },
  );
});

describe("productListQuerySchema", () => {
  it("applies the default page size", () => {
    expect(productListQuerySchema.parse({})).toEqual({ limit: DEFAULT_PAGE_SIZE });
  });

  it("parses repeated and single parameters alike", () => {
    expect(
      productListQuerySchema.parse({
        brand: "acme",
        spec: ["ram_gb:16", "ram_gb:32"],
        minPrice: "0",
        maxPrice: "100000",
        inStock: "false",
        limit: "100",
      }),
    ).toEqual({
      brand: ["acme"],
      spec: [
        { key: "ram_gb", value: "16" },
        { key: "ram_gb", value: "32" },
      ],
      minPrice: 0,
      maxPrice: 100_000,
      inStock: false,
      limit: 100,
    });
  });

  it.each([
    { limit: "0" },
    { limit: "101" },
    { minPrice: "1e3" },
    { minPrice: " 5" },
    { minPrice: "-1" },
    { minPrice: "99999999999" },
    { minPrice: "10", maxPrice: "9" },
    { sort: "relevance" },
    { inStock: "yes" },
    { brand: Array.from({ length: 31 }, () => "acme") },
    { cursor: "not a cursor" },
    { q: "laptop" },
    { unknown: "1" },
  ])("refuses %j", (query) => {
    expect(productListQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe("searchQuerySchema", () => {
  it("normalises the query and allows relevance sorting", () => {
    expect(searchQuerySchema.parse({ q: "  RTX​  4070\tTi ", sort: "relevance" })).toMatchObject({
      q: "RTX 4070 Ti",
      sort: "relevance",
    });
  });

  it("keeps special characters people search for", () => {
    for (const q of ["C++", "i7-14700K", "O'Brien", '16" laptop']) {
      expect(searchQuerySchema.parse({ q }).q).toBe(q);
    }
  });

  it("counts length in characters, not UTF-16 units", () => {
    expect(searchQuerySchema.safeParse({ q: "😀".repeat(100) }).success).toBe(true);
    expect(searchQuerySchema.safeParse({ q: "😀".repeat(101) }).success).toBe(false);
  });

  it.each([{}, { q: "" }, { q: "   " }, { q: "​‍" }, { q: "a".repeat(101) }])(
    "refuses %j",
    (query) => {
      expect(searchQuerySchema.safeParse(query).success).toBe(false);
    },
  );
});

describe("autocompleteQuerySchema", () => {
  it("needs at least two characters after normalising", () => {
    expect(autocompleteQuerySchema.safeParse({ q: "rt" }).success).toBe(true);
    expect(autocompleteQuerySchema.safeParse({ q: " r​ " }).success).toBe(false);
    expect(autocompleteQuerySchema.safeParse({ q: "rt", limit: "3" }).success).toBe(false);
  });
});

describe("compareQuerySchema", () => {
  it("accepts one to four distinct IDs", () => {
    expect(compareQuerySchema.parse({ id: ID_A })).toEqual({ id: [ID_A] });
    expect(compareQuerySchema.parse({ id: [ID_A, ID_B] })).toEqual({ id: [ID_A, ID_B] });
  });

  it.each([
    { id: [] },
    { id: [ID_A, ID_A] },
    { id: "not-a-uuid" },
    { id: [ID_A, ID_B, ID_A.replace(/1$/, "3"), ID_A.replace(/1$/, "4"), ID_A.replace(/1$/, "5")] },
  ])("refuses %j", (query) => {
    expect(compareQuerySchema.safeParse(query).success).toBe(false);
  });
});
