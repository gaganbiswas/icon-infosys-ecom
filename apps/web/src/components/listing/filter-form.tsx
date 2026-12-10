"use client";

/**
 * Listing filters (§5.4): a plain GET form, so it works before scripts load. With scripts, the
 * submit button shows how many results the chosen filters give ("Show 12 results"), and on wide
 * screens ticking a box applies it at once.
 */
import type { Facets, ProductSort } from "@icon/shared/catalog";
import { minorDigits } from "@icon/shared/money";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { z } from "zod";
import { cleanListingParams, toApiParams } from "../../lib/listing-params";
import type { ListingParams, RawSearchParams } from "../../lib/listing-params";
import { useApi } from "../providers";
import type { ListingSource } from "./types";

const totalSchema = z.object({ total: z.int() });
const BRANDS_SHOWN = 6;

export function FilterForm({
  facets,
  params,
  source,
  q,
  currency,
  mode,
  onApplied,
}: {
  facets: Facets;
  params: ListingParams;
  source: ListingSource;
  q?: string;
  currency: string;
  /** "sheet": phones, apply with the button; "sidebar": wide screens, apply on change. */
  mode: "sheet" | "sidebar";
  onApplied?: () => void;
}) {
  const api = useApi();
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  const [allBrands, setAllBrands] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const digits = minorDigits(currency);

  /** API query for counting results: the fixed parameters plus the chosen filters, no sort. */
  function countQuery(chosen: ListingParams): string {
    const search = new URLSearchParams(source.fixed);
    for (const [key, value] of Object.entries(toApiParams(chosen, digits)) as [
      string,
      string | string[] | undefined,
    ][]) {
      if (Array.isArray(value)) for (const item of value) search.append(key, item);
      else if (value !== undefined && key !== "sort") search.set(key, value);
    }
    search.set("limit", "1");
    return search.toString();
  }

  const [pending, setPending] = useState(() => countQuery(params));
  const counted = useQuery({
    queryKey: ["listing-count", source.endpoint, pending],
    queryFn: async () =>
      (await api.request("GET", `${source.endpoint}?${pending}`, totalSchema)).total,
    enabled: mode === "sheet",
    staleTime: 30_000,
  });
  const count = counted.data ?? null;

  function formParams(): ListingParams {
    const data = new FormData(form.current ?? undefined);
    const raw: RawSearchParams = {};
    for (const key of new Set(data.keys())) {
      raw[key] = data.getAll(key).filter((v): v is string => typeof v === "string");
    }
    return cleanListingParams(raw, { allowRelevance: q !== undefined }).params;
  }

  function href(next: ListingParams): string {
    const search = new URLSearchParams();
    if (q !== undefined) search.set("q", q);
    for (const [key, value] of Object.entries(next) as [string, string | string[] | undefined][]) {
      if (Array.isArray(value)) for (const item of value) search.append(key, item);
      else if (value !== undefined) search.set(key, value);
    }
    const text = search.toString();
    return text ? `${source.pagePath}?${text}` : source.pagePath;
  }

  function apply(event?: React.SyntheticEvent<HTMLFormElement>) {
    event?.preventDefault();
    onApplied?.();
    router.push(href(formParams()), { scroll: mode === "sheet" });
  }

  function onChange(event: React.SyntheticEvent<HTMLFormElement>) {
    const target = event.target as HTMLInputElement;
    if (mode === "sidebar" && target.type === "checkbox") {
      apply();
      return;
    }
    if (mode !== "sheet") return;
    // Typing a price: count once the visitor pauses.
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setPending(countQuery(formParams()));
    }, 300);
  }

  const selected = new Set([...(params.brand ?? []), ...(params.spec ?? [])]);
  const brands = allBrands ? facets.brands : facets.brands.slice(0, BRANDS_SHOWN);
  const priceMin = facets.price ? Math.floor(facets.price.min / 10 ** digits) : undefined;
  const priceMax = facets.price ? Math.ceil(facets.price.max / 10 ** digits) : undefined;
  const sort: ProductSort | undefined = params.sort;

  return (
    <form
      ref={form}
      method="get"
      action={source.pagePath}
      onSubmit={apply}
      onChange={onChange}
      className="flex flex-col gap-6"
    >
      {q !== undefined && <input type="hidden" name="q" value={q} />}
      {sort !== undefined && <input type="hidden" name="sort" value={sort} />}

      <fieldset>
        <legend className="t-subheading mb-2">Availability</legend>
        <Check
          name="inStock"
          value="true"
          defaultChecked={params.inStock === "true"}
          label="In stock"
          count={facets.inStockCount}
        />
        {source.fixed.onSale === undefined && (
          <Check
            name="onSale"
            value="true"
            defaultChecked={params.onSale === "true"}
            label="On offer"
          />
        )}
      </fieldset>

      {facets.price && (
        <fieldset>
          <legend className="t-subheading mb-2">Price (₹)</legend>
          <div className="flex items-end gap-3">
            <label className="flex-1">
              <span className="t-small text-neutral-700">From</span>
              <input
                type="number"
                name="minPrice"
                inputMode="numeric"
                min={0}
                step={1}
                defaultValue={params.minPrice}
                placeholder={priceMin === undefined ? undefined : String(priceMin)}
                className="field"
              />
            </label>
            <label className="flex-1">
              <span className="t-small text-neutral-700">To</span>
              <input
                type="number"
                name="maxPrice"
                inputMode="numeric"
                min={0}
                step={1}
                defaultValue={params.maxPrice}
                placeholder={priceMax === undefined ? undefined : String(priceMax)}
                className="field"
              />
            </label>
          </div>
          {mode === "sidebar" && (
            <button type="submit" className="btn btn-outline mt-3 w-full">
              Apply price
            </button>
          )}
        </fieldset>
      )}

      {facets.brands.length > 0 && (
        <fieldset>
          <legend className="t-subheading mb-2">Brand</legend>
          {brands.map((brand) => (
            <Check
              key={brand.slug}
              name="brand"
              value={brand.slug}
              defaultChecked={selected.has(brand.slug)}
              label={brand.name}
              count={brand.count}
            />
          ))}
          {facets.brands.length > BRANDS_SHOWN && (
            <button
              type="button"
              onClick={() => {
                setAllBrands((value) => !value);
              }}
              aria-expanded={allBrands}
              className="min-h-11 font-semibold text-primary underline"
            >
              {allBrands ? "Show fewer brands" : `Show all ${String(facets.brands.length)} brands`}
            </button>
          )}
        </fieldset>
      )}

      {facets.specs.map((group) => (
        <fieldset key={group.key}>
          <legend className="t-subheading mb-2">{group.label}</legend>
          {group.values.map((option) => {
            const value = `${group.key}:${String(option.value)}`;
            return (
              <Check
                key={value}
                name="spec"
                value={value}
                defaultChecked={option.selected || selected.has(value)}
                label={option.label}
                count={option.count}
              />
            );
          })}
        </fieldset>
      ))}

      {mode === "sheet" && (
        <div className="sticky bottom-0 -mx-4 border-t border-neutral-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="submit" className="btn btn-primary w-full" aria-describedby={`${id}-count`}>
            {count === null
              ? "Show results"
              : count === 1
                ? "Show 1 result"
                : `Show ${String(count)} results`}
          </button>
          <span id={`${id}-count`} className="sr-only" aria-live="polite">
            {count === null ? "" : `${String(count)} matching products`}
          </span>
        </div>
      )}
    </form>
  );
}

function Check({
  name,
  value,
  label,
  count,
  defaultChecked,
}: {
  name: string;
  value: string;
  label: string;
  count?: number;
  defaultChecked: boolean;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3">
      <input
        type="checkbox"
        name={name}
        value={value}
        defaultChecked={defaultChecked}
        className="h-5 w-5 accent-primary"
      />
      <span className="flex-1">{label}</span>
      {count !== undefined && (
        <span className="t-small text-neutral-600 tabular-nums">{count}</span>
      )}
    </label>
  );
}
