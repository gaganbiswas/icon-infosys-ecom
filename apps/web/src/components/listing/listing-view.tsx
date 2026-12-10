import type { ProductPage } from "@icon/shared/catalog";
import { minorDigits } from "@icon/shared/money";
import { X } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { query } from "../../lib/api";
import { storefrontEnv } from "../../lib/env";
import { activeFilterCount, listingHref, toApiParams } from "../../lib/listing-params";
import type { ListingParams } from "../../lib/listing-params";
import { ProductGrid } from "../product-card";
import { FilterForm } from "./filter-form";
import { FilterSheet } from "./filter-sheet";
import { LoadMore } from "./load-more";
import { SortSelect } from "./sort-select";
import type { ListingSource } from "./types";

/**
 * A product listing (category, search, deals): filters in a bottom sheet on phones and a sidebar
 * on desktop, sort, removable filter chips, a 2-column grid on phones, and "load more" (§17).
 */
export function ListingView({
  header,
  page,
  params,
  dropped,
  source,
  q,
  empty,
}: {
  header: ReactNode;
  page: ProductPage;
  params: ListingParams;
  dropped: boolean;
  source: ListingSource;
  q?: string;
  empty: ReactNode;
}) {
  const currency = page.facets.price?.currency ?? storefrontEnv().currency;
  const activeCount = activeFilterCount(params);
  const apiQuery = query({ ...source.fixed, ...toApiParams(params, minorDigits(currency)) });
  const chips = filterChips(page, params, source, q);
  const formProps = {
    facets: page.facets,
    params,
    source,
    currency,
    ...(q === undefined ? {} : { q }),
  };

  return (
    <div className="mx-auto max-w-7xl px-4 pt-4">
      {header}
      {dropped && (
        <p role="status" className="mt-4 rounded-md border border-warning/40 bg-warning-50 p-3">
          Some filters in this link were not valid, so we left them out.
        </p>
      )}
      <div className="mt-6 lg:grid lg:grid-cols-[16rem_1fr] lg:gap-10">
        <aside aria-label="Filters" className="hidden lg:block">
          <FilterForm {...formProps} mode="sidebar" />
        </aside>
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-neutral-700" aria-live="polite">
              {page.total === 1 ? "1 product" : `${page.total.toLocaleString("en-IN")} products`}
            </p>
            <div className="flex items-center gap-2">
              <FilterSheet {...formProps} activeCount={activeCount} />
              <SortSelect current={page.sort} allowRelevance={q !== undefined} />
            </div>
          </div>
          {chips.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2" aria-label="Active filters">
              {chips.map((chip) => (
                <li key={chip.key}>
                  <Link
                    href={chip.href}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-neutral-300 px-3 t-small hover:border-neutral-500"
                  >
                    {chip.label}
                    <X size={14} aria-hidden="true" />
                    <span className="sr-only">(remove filter)</span>
                  </Link>
                </li>
              ))}
              <li>
                <Link
                  href={listingHref(source.pagePath, {
                    ...(q === undefined ? {} : { q }),
                    ...(params.sort ? { sort: params.sort } : {}),
                  })}
                  className="inline-flex min-h-11 items-center px-2 t-small font-semibold text-primary underline"
                >
                  Clear all
                </Link>
              </li>
            </ul>
          )}
          <div className="mt-6">
            {page.items.length === 0 ? (
              empty
            ) : (
              <>
                <ProductGrid products={page.items} priorityCount={2} />
                <LoadMore
                  key={apiQuery}
                  endpoint={source.endpoint}
                  query={apiQuery}
                  firstCursor={page.nextCursor}
                  shown={page.items.length}
                  total={page.total}
                />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface Chip {
  key: string;
  label: string;
  href: string;
}

function filterChips(
  page: ProductPage,
  params: ListingParams,
  source: ListingSource,
  q: string | undefined,
): Chip[] {
  const base = { ...params, ...(q === undefined ? {} : { q }) };
  const without = (change: Partial<ListingParams>) =>
    listingHref(source.pagePath, { ...base, ...change });
  const chips: Chip[] = [];
  for (const slug of params.brand ?? []) {
    const name = page.facets.brands.find((brand) => brand.slug === slug)?.name ?? slug;
    chips.push({
      key: `brand:${slug}`,
      label: name,
      href: without({ brand: params.brand?.filter((b) => b !== slug) }),
    });
  }
  for (const spec of params.spec ?? []) {
    const [key] = spec.split(":", 1);
    const group = page.facets.specs.find((g) => g.key === key);
    const option = group?.values.find(
      (v) => `${group.key}:${String(v.value)}`.toLowerCase() === spec.toLowerCase(),
    );
    const label = group && option ? `${group.label}: ${option.label}` : spec.replace(":", ": ");
    chips.push({
      key: `spec:${spec}`,
      label,
      href: without({ spec: params.spec?.filter((s) => s !== spec) }),
    });
  }
  if (params.minPrice !== undefined || params.maxPrice !== undefined) {
    const from =
      params.minPrice === undefined ? "" : `₹${Number(params.minPrice).toLocaleString("en-IN")}`;
    const to =
      params.maxPrice === undefined ? "" : `₹${Number(params.maxPrice).toLocaleString("en-IN")}`;
    const label = from && to ? `${from} to ${to}` : from ? `From ${from}` : `Up to ${to}`;
    chips.push({
      key: "price",
      label,
      href: without({ minPrice: undefined, maxPrice: undefined }),
    });
  }
  if (params.inStock)
    chips.push({ key: "inStock", label: "In stock", href: without({ inStock: undefined }) });
  if (params.onSale)
    chips.push({ key: "onSale", label: "On offer", href: without({ onSale: undefined }) });
  return chips;
}
