/**
 * Turns a page's URL query into the filters the API accepts. Unknown keys are dropped, and values
 * the shared schema refuses are cleared rather than breaking the page (§15.3): a hand-edited or
 * outdated link still shows results.
 */
import { PRODUCT_SORTS, productListQuerySchema } from "@icon/shared/catalog";
import type { ProductSort } from "@icon/shared/catalog";

export interface ListingParams {
  brand?: string[];
  spec?: string[];
  minPrice?: string;
  maxPrice?: string;
  inStock?: "true";
  onSale?: "true";
  sort?: ProductSort;
}

export type RawSearchParams = Record<string, string | string[] | undefined>;

const LIST_KEYS = ["brand", "spec"] as const;
const ONE_KEYS = ["minPrice", "maxPrice", "inStock", "onSale", "sort"] as const;
type Key = (typeof LIST_KEYS)[number] | (typeof ONE_KEYS)[number];

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const many = (value: string | string[] | undefined) =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];

export interface CleanedListing {
  params: ListingParams;
  /** True when something in the URL had to be ignored. */
  dropped: boolean;
}

export function cleanListingParams(
  raw: RawSearchParams,
  options: { allowRelevance: boolean },
): CleanedListing {
  const candidate = new Map<Key, string | string[]>();
  let dropped = false;
  for (const key of LIST_KEYS) {
    const values = [...new Set(many(raw[key]).filter((v) => v !== ""))];
    if (values.length > 0) candidate.set(key, values);
  }
  for (const key of ONE_KEYS) {
    const value = first(raw[key]);
    if (value !== undefined && value !== "") candidate.set(key, value);
  }
  // "false" is the same as leaving the box unticked.
  for (const key of ["inStock", "onSale"] as const) {
    if (candidate.get(key) === "false") candidate.delete(key);
  }
  const sort = candidate.get("sort");
  if (sort !== undefined) {
    const known = typeof sort === "string" && (PRODUCT_SORTS as readonly string[]).includes(sort);
    if (!known || (sort === "relevance" && !options.allowRelevance)) {
      candidate.delete("sort");
      dropped = true;
    }
  }

  // Validate with the API's own rules (relevance aside, which only search allows), dropping
  // whichever values it refuses.
  for (let attempt = 0; attempt < 4; attempt++) {
    const check = Object.fromEntries(
      [...candidate].filter(([key, value]) => key !== "sort" || value !== "relevance"),
    );
    const result = productListQuerySchema.safeParse(check);
    if (result.success) break;
    dropped = true;
    for (const issue of result.error.issues) {
      const key = issue.path[0];
      if (typeof key === "string") candidate.delete(key as Key);
    }
  }

  const text = (key: Key) => {
    const value = candidate.get(key);
    return typeof value === "string" ? value : undefined;
  };
  const list = (key: Key) => {
    const value = candidate.get(key);
    return Array.isArray(value) ? value : undefined;
  };
  const params: ListingParams = {};
  const brand = list("brand");
  const spec = list("spec");
  const minPrice = text("minPrice");
  const maxPrice = text("maxPrice");
  const chosenSort = text("sort");
  if (brand) params.brand = brand;
  if (spec) params.spec = spec;
  if (minPrice !== undefined) params.minPrice = minPrice;
  if (maxPrice !== undefined) params.maxPrice = maxPrice;
  if (text("inStock") === "true") params.inStock = "true";
  if (text("onSale") === "true") params.onSale = "true";
  if (chosenSort !== undefined) params.sort = chosenSort as ProductSort;
  return { params, dropped };
}

/** How many filters are switched on (for the "Filter (3)" button). Sorting is not a filter. */
export function activeFilterCount(params: ListingParams): number {
  return (
    (params.brand?.length ?? 0) +
    (params.spec?.length ?? 0) +
    (params.minPrice !== undefined || params.maxPrice !== undefined ? 1 : 0) +
    (params.inStock ? 1 : 0) +
    (params.onSale ? 1 : 0)
  );
}

/** URL query for a listing page, e.g. to link "remove this filter". */
export function listingHref(path: string, params: ListingParams & { q?: string }): string {
  const search = new URLSearchParams();
  if (params.q !== undefined) search.set("q", params.q);
  for (const brand of params.brand ?? []) search.append("brand", brand);
  for (const spec of params.spec ?? []) search.append("spec", spec);
  if (params.minPrice !== undefined) search.set("minPrice", params.minPrice);
  if (params.maxPrice !== undefined) search.set("maxPrice", params.maxPrice);
  if (params.inStock) search.set("inStock", "true");
  if (params.onSale) search.set("onSale", "true");
  if (params.sort !== undefined) search.set("sort", params.sort);
  const text = search.toString();
  return text ? `${path}?${text}` : path;
}

// ─── Prices ─────────────────────────────────────────────────────────────────────────────────────
// Price filters are whole rupees in the page URL (readable, shareable) and paise for the API.

const MAX_RUPEES = 20_000_000;

/** The listing filters as the API wants them: prices converted to minor units. */
export function toApiParams(params: ListingParams, digits: number): ListingParams {
  const api: ListingParams = { ...params };
  const convert = (value: string | undefined) => {
    if (value === undefined) return undefined;
    const rupees = Number(value);
    return Number.isSafeInteger(rupees) && rupees <= MAX_RUPEES
      ? String(rupees * 10 ** digits)
      : undefined;
  };
  const min = convert(params.minPrice);
  const max = convert(params.maxPrice);
  delete api.minPrice;
  delete api.maxPrice;
  if (min !== undefined) api.minPrice = min;
  if (max !== undefined) api.maxPrice = max;
  return api;
}
