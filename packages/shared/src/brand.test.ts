import { describe, expect, it } from "vitest";
import { BRAND, BRAND_NAME, adminPageTitle, pageTitle } from "./brand.ts";

describe("brand", () => {
  it("uses the settled store name", () => {
    expect(BRAND_NAME).toBe("Icon Infosys");
    expect(BRAND.shortName).toBe("Icon Infosys");
    expect(BRAND.adminTitle).toBe("Icon Infosys Admin");
  });

  it("suffixes page titles with the store name", () => {
    expect(pageTitle("ThinkPad X1 Carbon")).toBe("ThinkPad X1 Carbon | Icon Infosys");
  });

  it("returns the bare store name for a missing or blank page title", () => {
    expect(pageTitle()).toBe("Icon Infosys");
    expect(pageTitle("   ")).toBe("Icon Infosys");
  });

  it("trims surrounding whitespace", () => {
    expect(pageTitle("  Cart ")).toBe("Cart | Icon Infosys");
  });

  it("builds admin titles", () => {
    expect(adminPageTitle("Orders")).toBe("Orders | Icon Infosys Admin");
    expect(adminPageTitle()).toBe("Icon Infosys Admin");
  });
});
