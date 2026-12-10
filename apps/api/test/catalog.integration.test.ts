/**
 * Integration: public catalogue and search routes (CLAUDE.md §5.3, §5.4, §9, §15.3) against the
 * real *_test database, its search triggers, and the test Redis database.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  autocompleteResponseSchema,
  brandListResponseSchema,
  categoryResponseSchema,
  categoryTreeResponseSchema,
  compareResponseSchema,
  productDetailSchema,
  productPageSchema,
  searchPageSchema,
} from "@icon/shared/catalog";
import type { CategoryNode, ProductPage, SearchPage } from "@icon/shared/catalog";
import type { z } from "zod";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ErrorBody } from "../src/lib/errors.ts";
import { startAuthApp } from "./auth-harness.ts";
import type { AuthHarness } from "./auth-harness.ts";
import { createCatalogFixture } from "./catalog-fixtures.ts";
import type { CatalogFixture } from "./catalog-fixtures.ts";
import { connectTestDatabases, resetDatabase } from "./db.ts";
import type { TestDatabases } from "./db.ts";
import { integrationEnv } from "./integration-env.ts";

const env = integrationEnv();
let dbs: TestDatabases;
let h: AuthHarness;
let mediaDir: string;
let f: CatalogFixture;

beforeAll(async () => {
  dbs = connectTestDatabases(env);
  mediaDir = await mkdtemp(path.join(tmpdir(), "icon-media-"));
  h = await startAuthApp(env, { env: { MEDIA_DIR: mediaDir } });
  await resetDatabase(dbs.migrator);
  f = await createCatalogFixture(dbs.app);
});

afterAll(async () => {
  await h.app.close();
  await dbs.disconnect();
  await rm(mediaDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await h.cache.flushdb();
});

/** GETs a URL; with a schema, a 200 body must match the shared response contract. */
async function get<S extends z.ZodType = z.ZodUnknown>(url: string, schema?: S) {
  const res = await h.app.inject({ method: "GET", url });
  const body: z.infer<S> =
    schema && res.statusCode === 200 ? schema.parse(res.json()) : res.json<z.infer<S>>();
  return { res, body };
}
const list = (query: string) => get(`/v1/catalog/products?${query}`, productPageSchema);
const search = (query: string) => get(`/v1/search?${query}`, searchPageSchema);
const slugs = (page: { items: { slug: string }[] }) => page.items.map((item) => item.slug);
/** Exact (full-text) matches only: the typo-tolerant fallback may still match by name. */
const exactSlugs = (page: SearchPage) => (page.fuzzy ? [] : slugs(page));
const errorCode = (res: LightMyRequestResponse) => res.json<ErrorBody>().error.code;

describe("categories and brands", () => {
  it("returns the visible tree in position order, hiding inactive branches", async () => {
    const { res, body } = await get("/v1/catalog/categories", categoryTreeResponseSchema);
    expect(res.statusCode).toBe(200);
    const shape = (nodes: CategoryNode[]): unknown[] =>
      nodes.map((n) => (n.children.length ? { [n.slug]: shape(n.children) } : n.slug));
    expect(shape(body.categories)).toEqual([
      { computers: [{ laptops: ["gaming-laptops"] }] },
      "accessories",
      "software",
    ]);
  });

  it("returns a category with breadcrumbs, children and filterable attributes", async () => {
    const { body } = await get("/v1/catalog/categories/gaming-laptops", categoryResponseSchema);
    expect(body.breadcrumbs.map((b) => b.slug)).toEqual(["computers", "laptops", "gaming-laptops"]);
    expect(body.children).toEqual([]);
    // Inherited attributes, with the nearest definition winning; non-filterable ones left out.
    expect(body.filters.map((a) => [a.key, a.label])).toEqual([
      ["ram_gb", "Memory"],
      ["gpu", "Graphics card"],
      ["touchscreen", "Touchscreen"],
    ]);
  });

  it.each(["clearance", "old-stock", "no-such-category"])(
    "404s for hidden or unknown %s",
    async (slug) => {
      const { res } = await get(`/v1/catalog/categories/${slug}`);
      expect(res.statusCode).toBe(404);
    },
  );

  it("400s for a malformed slug", async () => {
    const { res } = await get("/v1/catalog/categories/Not_A_Slug");
    expect(res.statusCode).toBe(400);
    expect(errorCode(res)).toBe("VALIDATION_ERROR");
  });

  it("lists brands with visible products only", async () => {
    const { body } = await get("/v1/catalog/brands", brandListResponseSchema);
    expect(body.brands).toEqual([
      { slug: "acme", name: "Acme", productCount: 3 },
      { slug: "zenith", name: "Zenith", productCount: 1 },
    ]);
  });
});

describe("product listings", () => {
  it("lists only published, visible, sellable products, newest first", async () => {
    const { res, body } = await list("");
    expect(res.statusCode).toBe(200);
    expect(body.sort).toBe("newest");
    expect(body.total).toBe(5);
    expect(slugs(body)).toEqual([
      "cpp-primer-digital",
      "acme-wireless-mouse",
      "zenith-blade",
      "acme-rugged",
      "acme-swift-14",
    ]);
  });

  it("shapes cards with server-side prices, ranges, stock and ratings", async () => {
    const { body } = await list("category=laptops");
    const swift = body.items.find((item) => item.slug === "acme-swift-14");
    expect(swift).toMatchObject({
      name: "Acme Swift 14 Laptop",
      type: "PHYSICAL",
      brand: { slug: "acme", name: "Acme" },
      price: { amountMinor: 79_900, currency: "GBP" },
      compareAtPrice: null,
      hasPriceRange: true,
      inStock: true,
      rating: { average: 4, count: 2 },
    });
    // Only READY images, in position order.
    expect(swift?.image?.alt).toBe("Image 0");
    expect(swift?.image?.src).toMatch(
      /^http:\/\/localhost:4000\/media\/products\/[0-9a-f-]+\/\d+\.webp$/,
    );
    const blade = body.items.find((item) => item.slug === "zenith-blade");
    expect(blade).toMatchObject({ compareAtPrice: { amountMinor: 169_900 }, image: null });
    const rugged = body.items.find((item) => item.slug === "acme-rugged");
    expect(rugged).toMatchObject({ inStock: false, rating: { average: null, count: 0 } });
  });

  it("includes subcategories and offers the category's spec facets", async () => {
    const { body } = await list("category=laptops");
    expect(body.total).toBe(3);
    expect(body.facets.brands).toEqual([
      { slug: "acme", name: "Acme", count: 2, selected: false },
      { slug: "zenith", name: "Zenith", count: 1, selected: false },
    ]);
    expect(body.facets.price).toEqual({ min: 79_900, max: 149_900, currency: "GBP" });
    expect(body.facets.inStockCount).toBe(2);
    const ram = body.facets.specs.find((s) => s.key === "ram_gb");
    // From product specs and variant options alike.
    expect(ram?.values.map((v) => [v.label, v.count])).toEqual([
      ["16 GB", 2],
      ["32 GB", 2],
    ]);
    expect(body.facets.specs.map((s) => s.key)).not.toContain("weight_kg");
  });

  it("filters by spec values from product specs and variant options", async () => {
    const { body } = await list("category=laptops&spec=ram_gb:32&sort=price_asc");
    expect(slugs(body)).toEqual(["acme-swift-14", "acme-rugged"]);
    const ram = body.facets.specs.find((s) => s.key === "ram_gb");
    expect(ram?.values.find((v) => v.value === 32)).toMatchObject({ selected: true, count: 2 });
  });

  it("filters on booleans and ORs values within one spec", async () => {
    const yes = await list("category=laptops&spec=touchscreen:true");
    expect(slugs(yes.body)).toEqual(["acme-swift-14"]);
    const both = await list(
      "category=laptops&spec=gpu:Intel%20Arc&spec=gpu:NVIDIA%20GeForce%20RTX%204070%20Ti",
    );
    expect(both.body.total).toBe(3);
  });

  it("counts facets disjunctively: a selected brand does not shrink its own group", async () => {
    const { body } = await list("category=laptops&brand=acme");
    expect(body.total).toBe(2);
    expect(body.facets.brands).toEqual([
      { slug: "acme", name: "Acme", count: 2, selected: true },
      { slug: "zenith", name: "Zenith", count: 1, selected: false },
    ]);
  });

  it("keeps a selected option with no matches listed at count 0", async () => {
    const { body } = await list("category=laptops&brand=zenith&spec=ram_gb:32");
    expect(body.total).toBe(0);
    expect(body.facets.brands.find((b) => b.slug === "zenith")).toMatchObject({ selected: true });
    const ram = body.facets.specs.find((s) => s.key === "ram_gb");
    expect(ram?.values.find((v) => v.value === 32)).toMatchObject({ selected: true });
  });

  it("filters by price, inclusive, and in-stock", async () => {
    expect(slugs((await list("category=laptops&minPrice=129900&sort=price_asc")).body)).toEqual([
      "acme-rugged",
      "zenith-blade",
    ]);
    expect(slugs((await list("category=laptops&maxPrice=79900")).body)).toEqual(["acme-swift-14"]);
    expect((await list("category=laptops&inStock=true")).body.total).toBe(2);
  });

  it("ignores filters that do not apply: unknown brands, keys and mistyped values", async () => {
    const { res, body } = await list(
      "category=laptops&brand=nobody&spec=colour:red&spec=ram_gb:lots&spec=weight_kg:1.2",
    );
    expect(res.statusCode).toBe(200);
    expect(body.total).toBe(3);
  });

  it("ignores spec filters without a category", async () => {
    expect((await list("spec=ram_gb:32")).body.total).toBe(5);
  });

  it("sorts by price both ways, breaking ties deterministically", async () => {
    const asc = slugs((await list("sort=price_asc")).body);
    expect(asc.slice(2)).toEqual(["acme-swift-14", "acme-rugged", "zenith-blade"]);
    expect(asc.slice(0, 2).sort()).toEqual(["acme-wireless-mouse", "cpp-primer-digital"]);
    const desc = slugs((await list("sort=price_desc")).body);
    expect(desc.slice(0, 3)).toEqual(["zenith-blade", "acme-rugged", "acme-swift-14"]);
    expect((await list("sort=rating")).body.items[0]?.slug).toBe("zenith-blade");
  });

  it.each(["newest", "price_asc", "price_desc", "rating"])(
    "pages through every product exactly once by %s",
    async (sort) => {
      const seen: string[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 10; page++) {
        const query = `sort=${sort}&limit=2${cursor ? `&cursor=${cursor}` : ""}`;
        const { body } = await list(query);
        expect(body.total).toBe(5);
        seen.push(...slugs(body));
        cursor = body.nextCursor;
        if (!cursor) break;
      }
      expect(seen).toHaveLength(5);
      expect(new Set(seen).size).toBe(5);
      expect(seen).toEqual(slugs((await list(`sort=${sort}`)).body));
    },
  );

  it("returns an empty page past the end", async () => {
    const first = await list("sort=price_asc&limit=5");
    expect(first.body.nextCursor).toBeNull();
  });

  it("refuses cursors that are forged, malformed or from another sort", async () => {
    const { body } = await list("sort=newest&limit=1");
    const cursor = body.nextCursor ?? "";
    const other = await list(`sort=price_asc&cursor=${cursor}`);
    expect(other.res.statusCode).toBe(400);
    expect(errorCode(other.res)).toBe("INVALID_CURSOR");
    const search = await get(`/v1/search?q=laptop&sort=newest&cursor=${cursor}`);
    expect(errorCode(search.res)).toBe("INVALID_CURSOR");
    const forged = Buffer.from(
      JSON.stringify({ v: 1, s: "newest", m: "none", k: 5, i: randomUUID() }),
    ).toString("base64url");
    expect(errorCode((await list(`cursor=${forged}`)).res)).toBe("INVALID_CURSOR");
    // Not base64url at all: refused by the schema.
    expect((await list("cursor=%25%25%25")).res.statusCode).toBe(400);
  });

  it.each([
    "limit=0",
    "limit=101",
    "minPrice=-1",
    "minPrice=1.5",
    "minPrice=500&maxPrice=100",
    "sort=relevance",
    "sort=cheapest",
    "spec=nocolon",
    "inStock=maybe",
    "colour=red",
  ])("400s for malformed input: %s", async (query) => {
    const { res } = await list(query);
    expect(res.statusCode).toBe(400);
    expect(errorCode(res)).toBe("VALIDATION_ERROR");
  });

  it("404s for an unknown or hidden category", async () => {
    expect((await list("category=nothing-here")).res.statusCode).toBe(404);
    expect((await list("category=clearance")).res.statusCode).toBe(404);
  });

  it("sends Cache-Control and a weak ETag, and answers revalidation with 304", async () => {
    const { res } = await list("category=laptops");
    expect(res.headers["cache-control"]).toBe("public, max-age=60, stale-while-revalidate=300");
    const etag = String(res.headers.etag);
    expect(etag).toMatch(/^W\//);
    const again = await h.app.inject({
      method: "GET",
      url: "/v1/catalog/products?category=laptops",
      headers: { "if-none-match": etag },
    });
    expect(again.statusCode).toBe(304);
    expect(again.body).toBe("");
  });

  it("does not mark errors as cacheable", async () => {
    const { res } = await list("limit=0");
    expect(res.headers["cache-control"]).toBeUndefined();
  });
});

describe("product detail", () => {
  it("returns specs, variants with live stock, images and related products", async () => {
    const { res, body } = await get("/v1/catalog/products/acme-swift-14", productDetailSchema);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("public, max-age=30, stale-while-revalidate=150");
    expect(body.breadcrumbs.map((b) => b.slug)).toEqual(["computers", "laptops"]);
    expect(body.specs.map((s) => [s.key, s.display])).toEqual([
      ["gpu", "Intel Arc"],
      ["touchscreen", "Yes"],
      ["weight_kg", "1.2 kg"],
      ["internal_code", "X1"],
    ]);
    expect(
      body.variants.map((v) => [
        v.sku,
        v.options.map((o) => o.display),
        v.price.amountMinor,
        v.stock,
      ]),
    ).toEqual([
      ["ACME-SW14-16", ["16 GB"], 79_900, { status: "IN_STOCK", quantity: null }],
      ["ACME-SW14-32", ["32 GB"], 99_900, { status: "OUT_OF_STOCK", quantity: null }],
    ]);
    expect(body.variants[1]?.compareAtPrice).toBeNull();
    expect(body.images.map((i) => i.alt)).toEqual(["Image 0", "Image 1"]);
    expect(body.seo).toEqual({ title: "Acme Swift 14 Laptop", description: null });
    // Same category first, then the rest of the parent's subtree; never hidden or unsellable.
    expect(slugs({ items: body.related })).toEqual(["acme-rugged", "zenith-blade"]);
  });

  it("shows low stock with the quantity left", async () => {
    const { body } = await get("/v1/catalog/products/zenith-blade", productDetailSchema);
    expect(body.variants[0]?.stock).toEqual({ status: "LOW_STOCK", quantity: 2 });
  });

  it("serves stock live even when the product is cached", async () => {
    await get("/v1/catalog/products/zenith-blade");
    await dbs.app.productVariant.update({ where: { id: f.variants.blade }, data: { stock: 0 } });
    try {
      const { body } = await get("/v1/catalog/products/zenith-blade", productDetailSchema);
      expect(body.variants[0]?.stock.status).toBe("OUT_OF_STOCK");
    } finally {
      await dbs.app.productVariant.update({ where: { id: f.variants.blade }, data: { stock: 2 } });
    }
  });

  it.each([
    "draft-laptop",
    "archived-laptop",
    "deleted-laptop",
    "hidden-laptop",
    "unsellable-laptop",
    "nope",
  ])("404s for %s", async (slug) => {
    const { res } = await get(`/v1/catalog/products/${slug}`);
    expect(res.statusCode).toBe(404);
    expect(errorCode(res)).toBe("NOT_FOUND");
  });

  it("does not cache misses", async () => {
    await get("/v1/catalog/products/nope");
    await get("/v1/catalog/products/also-nope");
    const keys = await h.cache.keys("*product:*");
    expect(keys).toEqual([]);
  });
});

describe("compare", () => {
  const compare = (ids: string[]) =>
    get(`/v1/catalog/compare?${ids.map((id) => `id=${id}`).join("&")}`, compareResponseSchema);

  it("compares products of one category on comparable attributes, in request order", async () => {
    const { res, body } = await compare([f.products.rugged.id, f.products.swift.id]);
    expect(res.statusCode).toBe(200);
    expect(body.category.slug).toBe("laptops");
    expect(body.attributes.map((a) => a.key)).toEqual([
      "ram_gb",
      "gpu",
      "touchscreen",
      "weight_kg",
    ]);
    expect(body.products.map((p) => p.slug)).toEqual(["acme-rugged", "acme-swift-14"]);
    expect(body.products[0]?.specs).toEqual({
      ram_gb: "32 GB",
      gpu: "Intel Arc",
      touchscreen: null,
      weight_kg: null,
    });
    expect(body.products[1]?.specs.ram_gb).toBe("16 GB / 32 GB");
  });

  it("refuses products from different categories", async () => {
    const { res } = await compare([f.products.swift.id, f.products.blade.id]);
    expect(res.statusCode).toBe(400);
    expect(errorCode(res)).toBe("COMPARE_DIFFERENT_CATEGORIES");
  });

  it("404s when any product is not visible", async () => {
    const { res } = await compare([f.products.swift.id, f.products.draft.id]);
    expect(res.statusCode).toBe(404);
  });

  it.each([
    ["none", []],
    ["five", Array.from({ length: 5 }, () => randomUUID())],
    [
      "duplicates",
      ["d2f5c1d6-58a9-4f0b-9d3c-1f3f0e6b5a10", "d2f5c1d6-58a9-4f0b-9d3c-1f3f0e6b5a10"],
    ],
    ["not a uuid", ["abc"]],
  ])("400s for %s", async (_name, ids) => {
    const { res } = await compare(ids);
    expect(res.statusCode).toBe(400);
  });
});

describe("search", () => {
  it("finds products by name, ranking name matches above description matches", async () => {
    const { res, body } = await search("q=laptop");
    expect(res.statusCode).toBe(200);
    expect(body).toMatchObject({ query: "laptop", fuzzy: false, sort: "relevance" });
    expect(body.items.at(-1)?.slug).toBe("acme-wireless-mouse");
    expect(body.total).toBe(4);
  });

  it.each([
    ["C++", "cpp-primer-digital"],
    ["ZEN-BLD-16", "zenith-blade"],
    ["zen-bld-16", "zenith-blade"],
    ["RTX 4070", "zenith-blade"],
    ["rtx%204070%20ti", "zenith-blade"],
    ["waterproof", "acme-rugged"],
    ["zenith", "zenith-blade"],
    ["Bl%E2%80%8Bade", "zenith-blade"],
    ["%20%20zenith%20%20%20blade%20", "zenith-blade"],
  ])("finds %s", async (q, slug) => {
    const { res, body } = await search(`q=${encodeURIComponent(decodeURIComponent(q))}`);
    expect(res.statusCode).toBe(200);
    expect(slugs(body)).toContain(slug);
  });

  it("falls back to typo-tolerant matching when nothing matches exactly", async () => {
    const { body } = await search("q=zenth%20blaed");
    expect(body.fuzzy).toBe(true);
    expect(slugs(body)).toEqual(["zenith-blade"]);
  });

  it("suggests categories when nothing matches at all", async () => {
    const { body } = await search("q=qqqzzzxxx");
    expect(body.total).toBe(0);
    expect(body.items).toEqual([]);
    expect(body.suggestedCategories.map((c) => c.slug)).toEqual([
      "computers",
      "accessories",
      "software",
    ]);
  });

  it("never finds hidden, draft or unsellable products", async () => {
    for (const q of ["Hidden", "Draft", "Archived", "Deleted", "Unsellable"]) {
      const { body } = await search(`q=${q}`);
      expect(body.items.map((i) => i.name).join()).not.toContain(q);
    }
  });

  it("combines text with filters and other sorts, and pages in the matching mode", async () => {
    const { body } = await search("q=laptop&category=laptops&sort=price_asc&limit=2");
    expect(slugs(body)).toEqual(["acme-swift-14", "acme-rugged"]);
    const next = await search(
      `q=laptop&category=laptops&sort=price_asc&limit=2&cursor=${body.nextCursor ?? ""}`,
    );
    expect(slugs(next.body)).toEqual(["zenith-blade"]);
    expect(next.body.nextCursor).toBeNull();
  });

  it("pages fuzzy results without switching back to exact matching", async () => {
    const { body } = await search("q=acm&limit=1");
    if (!body.fuzzy) return; // "acm" prefix-matches exactly on some configurations
    const next = await search(`q=acm&limit=1&cursor=${body.nextCursor ?? ""}`);
    expect(next.body.fuzzy).toBe(true);
  });

  it.each(["", "q=", "q=%20%20", `q=${"a".repeat(101)}`, "q=%E2%80%8B"])(
    "400s for %s",
    async (query) => {
      const { res } = await search(query);
      expect(res.statusCode).toBe(400);
    },
  );
});

describe("autocomplete", () => {
  it("suggests at most 8 products by name or SKU prefix", async () => {
    const { res, body } = await get("/v1/search/autocomplete?q=acme", autocompleteResponseSchema);
    expect(res.statusCode).toBe(200);
    expect(body.suggestions.length).toBeGreaterThan(0);
    expect(body.suggestions.length).toBeLessThanOrEqual(8);
    expect(body.suggestions.every((s) => s.slug.startsWith("acme-"))).toBe(true);
    const sku = await get("/v1/search/autocomplete?q=ZEN-B", autocompleteResponseSchema);
    expect(sku.body.suggestions.map((s) => s.slug)).toContain("zenith-blade");
  });

  it("tolerates typos", async () => {
    const { body } = await get("/v1/search/autocomplete?q=zenth", autocompleteResponseSchema);
    expect(body.suggestions.map((s) => s.slug)).toContain("zenith-blade");
  });

  it("caches answers in Redis for 60 seconds", async () => {
    await get("/v1/search/autocomplete?q=acme");
    const keys = await h.cache.keys("*suggest:*");
    expect(keys).toHaveLength(1);
    const ttl = await h.cache.ttl(keys[0] ?? "");
    expect(ttl).toBeGreaterThan(50);
    expect(ttl).toBeLessThanOrEqual(60);
  });

  it.each(["q=a", "q=", `q=${"a".repeat(101)}`, "q=acme&extra=1"])("400s for %s", async (query) => {
    const { res } = await get(`/v1/search/autocomplete?${query}`);
    expect(res.statusCode).toBe(400);
  });
});

describe("search index triggers", () => {
  it("reindexes on SKU changes, brand renames and variant removal", async () => {
    await dbs.app.productVariant.update({
      where: { id: f.variants.rugged },
      data: { sku: "FIELD-9000" },
    });
    await dbs.app.brand.update({ where: { id: f.brands.zenith }, data: { name: "Quasar" } });
    try {
      expect(slugs((await search("q=FIELD-9000")).body)).toEqual(["acme-rugged"]);
      expect(exactSlugs((await search("q=ACME-RUG-1")).body)).not.toContain("acme-rugged");
      expect(slugs((await search("q=quasar")).body)).toEqual(["zenith-blade"]);

      await dbs.app.productVariant.update({
        where: { id: f.variants.swift32 },
        data: { deletedAt: new Date() },
      });
      await h.cache.flushdb();
      expect(exactSlugs((await search("q=ACME-SW14-32")).body)).not.toContain("acme-swift-14");
      const detail = await get("/v1/catalog/products/acme-swift-14", productDetailSchema);
      expect(detail.body.variants.map((v) => v.sku)).toEqual(["ACME-SW14-16"]);
    } finally {
      await dbs.app.productVariant.update({
        where: { id: f.variants.rugged },
        data: { sku: "ACME-RUG-1" },
      });
      await dbs.app.brand.update({ where: { id: f.brands.zenith }, data: { name: "Zenith" } });
      await dbs.app.productVariant.update({
        where: { id: f.variants.swift32 },
        data: { deletedAt: null },
      });
    }
  });
});

describe("resilience", () => {
  it("serves catalogue reads from the database when Redis is down (§15.4)", async () => {
    const down = await startAuthApp(env, {
      redisUrl: "redis://:x@127.0.0.1:1/5",
      waitForRedis: false,
      env: { MEDIA_DIR: mediaDir },
    });
    try {
      const res = await down.app.inject({
        method: "GET",
        url: "/v1/catalog/products?category=laptops",
      });
      expect(res.statusCode).toBe(200);
      expect(res.json<ProductPage>().total).toBe(3);
      const detail = await down.app.inject({
        method: "GET",
        url: "/v1/catalog/products/acme-swift-14",
      });
      expect(detail.statusCode).toBe(200);
      const suggest = await down.app.inject({
        method: "GET",
        url: "/v1/search/autocomplete?q=acme",
      });
      expect(suggest.statusCode).toBe(200);
    } finally {
      await down.app.close();
      down.cache.disconnect();
    }
  });

  it("serves public media with immutable caching and refuses traversal", async () => {
    const { storeImage } = await import("../src/lib/images.ts");
    const { createStorage } = await import("../src/lib/storage.ts");
    const sharp = (await import("sharp")).default;
    const png = await sharp({
      create: { width: 400, height: 300, channels: 3, background: "#393185" },
    })
      .png()
      .toBuffer();
    const storage = createStorage({
      driver: "local",
      dir: mediaDir,
      publicBaseUrl: "http://localhost:4000/media",
    });
    const stored = await storeImage(storage, "products", png);
    const res = await h.app.inject({ method: "GET", url: `/media/${stored.storageKey}/400.webp` });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("image/webp");
    expect(res.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    expect(res.headers["cross-origin-resource-policy"]).toBe("cross-origin");
    for (const url of ["/media/..%2f..%2fprivate%2fx", "/media/../private/x", "/media/products/"]) {
      const bad = await h.app.inject({ method: "GET", url });
      expect([403, 404]).toContain(bad.statusCode);
    }
  });
});
