/** Where a listing's products come from, for the browser's "load more" and result counts. */
export interface ListingSource {
  /** API path: /v1/catalog/products or /v1/search. */
  endpoint: "/v1/catalog/products" | "/v1/search";
  /** Fixed parameters: category, q, or onSale for the deals page. */
  fixed: Record<string, string>;
  /** The page's own path, where the filter form submits. */
  pagePath: string;
}
