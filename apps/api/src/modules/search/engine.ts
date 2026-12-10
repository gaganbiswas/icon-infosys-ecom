/**
 * The search boundary (§5.4). Callers depend only on this interface, so the PostgreSQL engine can
 * be replaced by Meilisearch later without touching them. Engines return product IDs in order
 * plus facet counts; the catalogue turns IDs into cards.
 */
import type { ProductSort, SpecValue } from "@icon/shared/catalog";

export interface SpecFilterValues {
  key: string;
  /** Typed as stored (number, string or boolean). A product matches any of them. */
  values: SpecValue[];
}

/** Where the previous page ended: its last sort key and product ID. */
export interface CursorPosition {
  key: number | string;
  id: string;
}

export type TextMode = "full" | "fuzzy";

export interface FindParams {
  /** Normalised search text; absent for plain category listings. */
  text?: string;
  /** full: weighted full-text search. fuzzy: typo-tolerant name matching (the fallback). */
  textMode?: TextMode;
  /** Categories to search in: a category's visible subtree, or every visible category. */
  categoryIds: readonly string[];
  brandIds?: readonly string[];
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  onSale?: boolean;
  /** Filters on spec values (product specs or any sellable variant's options). */
  specs: readonly SpecFilterValues[];
  /** Spec keys to count values for. */
  facetKeys: readonly string[];
  sort: ProductSort;
  after?: CursorPosition;
  limit: number;
}

export interface FindResult {
  ids: string[];
  /** Position after the last ID, or null on the last page. */
  next: CursorPosition | null;
  total: number;
  facets: {
    brands: { brandId: string; count: number }[];
    /** Range of "from" prices; null when nothing matches. */
    price: { min: number; max: number } | null;
    inStockCount: number;
    specs: { key: string; values: { value: SpecValue; count: number }[] }[];
  };
}

export interface ProductSearchEngine {
  find(params: FindParams): Promise<FindResult>;
  /** Up to `limit` product IDs for search-as-you-type, best first. */
  suggest(text: string, categoryIds: readonly string[], limit: number): Promise<string[]>;
}
