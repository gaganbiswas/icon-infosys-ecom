import { describe, expect, it } from "vitest";
import { activeFilterCount, cleanListingParams, listingHref, toApiParams } from "./listing-params";

describe("cleanListingParams", () => {
  it("keeps known filters, de-duplicates lists and drops unknown keys", () => {
    const { params, dropped } = cleanListingParams(
      {
        brand: ["dell", "dell", "hp"],
        spec: "ram_gb:16",
        inStock: "true",
        utm_source: "x",
        sort: "price_asc",
      },
      { allowRelevance: false },
    );
    expect(params).toEqual({
      brand: ["dell", "hp"],
      spec: ["ram_gb:16"],
      inStock: "true",
      sort: "price_asc",
    });
    expect(dropped).toBe(false);
  });

  it("treats false checkboxes as unticked", () => {
    expect(
      cleanListingParams({ inStock: "false", onSale: "false" }, { allowRelevance: false }).params,
    ).toEqual({});
  });

  it("clears values the API would refuse, and says so", () => {
    const result = cleanListingParams(
      { brand: "Not A Slug!", minPrice: "-5", maxPrice: "1e3", sort: "cheapest", inStock: "yes" },
      { allowRelevance: false },
    );
    expect(result.params).toEqual({});
    expect(result.dropped).toBe(true);
  });

  it("drops the lower bound of a price range that is upside down", () => {
    const result = cleanListingParams(
      { minPrice: "500", maxPrice: "100", brand: "dell" },
      { allowRelevance: false },
    );
    expect(result.params).toEqual({ brand: ["dell"], maxPrice: "100" });
    expect(result.dropped).toBe(true);
  });

  it("allows relevance sorting only for search", () => {
    expect(cleanListingParams({ sort: "relevance" }, { allowRelevance: true }).params.sort).toBe(
      "relevance",
    );
    expect(cleanListingParams({ sort: "relevance" }, { allowRelevance: false })).toEqual({
      params: {},
      dropped: true,
    });
  });
});

describe("prices", () => {
  it("turns whole rupees into paise for the API", () => {
    expect(toApiParams({ minPrice: "20000", maxPrice: "150000", brand: ["dell"] }, 2)).toEqual({
      minPrice: "2000000",
      maxPrice: "15000000",
      brand: ["dell"],
    });
  });

  it("drops prices beyond what the API accepts", () => {
    expect(toApiParams({ maxPrice: "900000000" }, 2)).toEqual({});
  });
});

describe("activeFilterCount and listingHref", () => {
  it("counts filters, not sorting, and a price range once", () => {
    expect(
      activeFilterCount({
        brand: ["a", "b"],
        minPrice: "1",
        maxPrice: "2",
        sort: "newest",
        onSale: "true",
      }),
    ).toBe(4);
  });

  it("builds shareable links", () => {
    expect(listingHref("/search", { q: "rtx 4070", brand: ["asus"], sort: "price_asc" })).toBe(
      "/search?q=rtx+4070&brand=asus&sort=price_asc",
    );
    expect(listingHref("/c/laptops", {})).toBe("/c/laptops");
  });
});
