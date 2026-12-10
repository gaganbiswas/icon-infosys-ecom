/**
 * Product listings and search (§5.4): resolves URL filters against the catalogue, asks the
 * search engine for IDs and facet counts, and returns cards with labelled facets.
 *
 * Filters that do not apply are ignored rather than rejected (§15.3): unknown brands, spec keys
 * that are not filterable in the category, and values of the wrong type. Malformed input has
 * already been refused with 400 by the shared schemas.
 */
import { createHash } from "node:crypto";
import {
  AUTOCOMPLETE_LIMIT,
  autocompleteResponseSchema,
  productPageSchema,
  searchPageSchema,
} from "@icon/shared/catalog";
import type {
  AutocompleteResponse,
  Facets,
  ProductListQuery,
  ProductPage,
  SearchPage,
  SearchQuery,
  SpecValue,
} from "@icon/shared/catalog";
import type { JsonCache } from "../../lib/cache.ts";
import type { CatalogService } from "../catalog/service.ts";
import { notFound } from "../catalog/service.ts";
import { formatSpecValue, parseFilterValue } from "../catalog/snapshot.ts";
import type { AttributeRow, CatalogIndex } from "../catalog/snapshot.ts";
import { decodeCursor, encodeCursor, invalidCursor } from "./cursor.ts";
import type { CursorMode } from "./cursor.ts";
import type { FindResult, ProductSearchEngine, SpecFilterValues } from "./engine.ts";

/** Listings and suggestions change with stock and admin edits; keep them briefly. */
export const LISTING_TTL_SECONDS = 60;
const SUGGESTED_CATEGORIES = 6;

export interface SearchServiceDeps {
  engine: ProductSearchEngine;
  catalog: CatalogService;
  cache: JsonCache;
  currency: string;
}

type ListingInput = ProductListQuery & { q?: string };

function cacheKey(kind: string, value: unknown): string {
  return `${kind}:${createHash("sha256").update(JSON.stringify(value)).digest("base64url")}`;
}

const sameValue = (a: SpecValue, b: SpecValue) => a === b;

export function createSearchService({ engine, catalog, cache, currency }: SearchServiceDeps) {
  function resolveSpecs(
    input: ListingInput,
    attributes: readonly AttributeRow[],
  ): SpecFilterValues[] {
    const byKey = new Map(attributes.map((attribute) => [attribute.key, attribute]));
    const values = new Map<string, SpecValue[]>();
    for (const filter of input.spec ?? []) {
      const attribute = byKey.get(filter.key);
      if (!attribute) continue;
      const value = parseFilterValue(filter.value, attribute.type);
      if (value === undefined) continue;
      const list = values.get(filter.key) ?? [];
      if (!list.some((existing) => sameValue(existing, value))) list.push(value);
      values.set(filter.key, list);
    }
    return [...values].map(([key, list]) => ({ key, values: list }));
  }

  function facets(
    result: FindResult["facets"],
    index: CatalogIndex,
    selectedBrandIds: readonly string[],
    attributes: readonly AttributeRow[],
    specs: readonly SpecFilterValues[],
  ): Facets {
    const brandCounts = new Map(result.brands.map((b) => [b.brandId, b.count]));
    // A selected option stays listed, with count 0, so it can be cleared.
    for (const id of selectedBrandIds) if (!brandCounts.has(id)) brandCounts.set(id, 0);
    const brands = [...brandCounts].flatMap(([id, count]) => {
      const brand = index.brandById(id);
      return brand
        ? [{ slug: brand.slug, name: brand.name, count, selected: selectedBrandIds.includes(id) }]
        : [];
    });
    brands.sort((a, b) => a.name.localeCompare(b.name, "en-IN"));

    const specFacets = attributes.map((attribute) => {
      const selected = specs.find((s) => s.key === attribute.key)?.values ?? [];
      const counted = result.specs.find((s) => s.key === attribute.key)?.values ?? [];
      const values = counted.map(({ value, count }) => ({
        value,
        label: formatSpecValue(value, attribute.unit),
        count,
        selected: selected.some((s) => sameValue(s, value)),
      }));
      for (const value of selected) {
        if (!values.some((v) => sameValue(v.value, value))) {
          values.push({
            value,
            label: formatSpecValue(value, attribute.unit),
            count: 0,
            selected: true,
          });
        }
      }
      return { key: attribute.key, label: attribute.label, unit: attribute.unit, values };
    });

    return {
      brands,
      price: result.price ? { ...result.price, currency } : null,
      inStockCount: result.inStockCount,
      specs: specFacets.filter((facet) => facet.values.length > 0),
    };
  }

  async function run(input: ListingInput): Promise<{ page: ProductPage; fuzzy: boolean }> {
    const index = await catalog.index();
    let categoryIds = index.visibleCategoryIds();
    let filterable: AttributeRow[] = [];
    if (input.category !== undefined) {
      const category = index.categoryBySlug(input.category);
      if (!category) throw notFound();
      categoryIds = index.subtreeIds(category.id);
      filterable = index.attributesFor(category.id).filter((attribute) => attribute.isFilterable);
    }
    const brandIds = (input.brand ?? []).flatMap((slug) => {
      const brand = index.brandBySlug(slug);
      return brand ? [brand.id] : [];
    });
    const specs = resolveSpecs(input, filterable);
    const text = input.q;
    const sort = input.sort ?? (text === undefined ? "newest" : "relevance");

    let mode: CursorMode = text === undefined ? "none" : "full";
    let after;
    if (input.cursor !== undefined) {
      const decoded = decodeCursor(input.cursor, sort);
      if ((decoded.mode === "none") !== (text === undefined)) throw invalidCursor();
      mode = decoded.mode;
      after = decoded.position;
    }

    const params = {
      categoryIds,
      brandIds,
      ...(input.minPrice === undefined ? {} : { minPrice: input.minPrice }),
      ...(input.maxPrice === undefined ? {} : { maxPrice: input.maxPrice }),
      ...(input.inStock === undefined ? {} : { inStock: input.inStock }),
      ...(input.onSale === undefined ? {} : { onSale: input.onSale }),
      specs,
      facetKeys: filterable.map((attribute) => attribute.key),
      sort,
      ...(after === undefined ? {} : { after }),
      limit: input.limit,
    };
    const find = (textMode: CursorMode) =>
      engine.find(
        text === undefined || textMode === "none" ? params : { ...params, text, textMode },
      );

    let result = await find(mode);
    // Nothing matched exactly: try typo-tolerant matching once, on the first page only.
    if (mode === "full" && after === undefined && result.total === 0) {
      mode = "fuzzy";
      result = await find(mode);
    }

    return {
      page: {
        items: await catalog.cards(result.ids, index),
        nextCursor: result.next ? encodeCursor(sort, mode, result.next) : null,
        total: result.total,
        sort,
        facets: facets(result.facets, index, brandIds, filterable, specs),
      },
      fuzzy: mode === "fuzzy",
    };
  }

  return {
    async list(query: ProductListQuery): Promise<ProductPage> {
      return cache.getOrLoad(
        cacheKey("list", query),
        LISTING_TTL_SECONDS,
        productPageSchema,
        async () => (await run(query)).page,
      );
    },

    async search(query: SearchQuery): Promise<SearchPage> {
      return cache.getOrLoad(
        cacheKey("search", query),
        LISTING_TTL_SECONDS,
        searchPageSchema,
        async () => {
          const { page, fuzzy } = await run(query);
          const index = await catalog.index();
          return {
            ...page,
            query: query.q,
            fuzzy,
            suggestedCategories:
              page.total === 0
                ? index
                    .topLevel()
                    .slice(0, SUGGESTED_CATEGORIES)
                    .map(({ slug, name }) => ({ slug, name }))
                : [],
          };
        },
      );
    },

    async autocomplete(q: string): Promise<AutocompleteResponse> {
      const key = cacheKey("suggest", q.toLowerCase());
      return cache.getOrLoad(key, LISTING_TTL_SECONDS, autocompleteResponseSchema, async () => {
        const index = await catalog.index();
        const ids = await engine.suggest(q, index.visibleCategoryIds(), AUTOCOMPLETE_LIMIT);
        const cards = await catalog.cards(ids, index);
        return {
          suggestions: cards.map((card) => ({
            id: card.id,
            slug: card.slug,
            name: card.name,
            brand: card.brand?.name ?? null,
            image: card.image,
            price: card.price,
          })),
        };
      });
    },
  };
}

export type SearchService = ReturnType<typeof createSearchService>;
