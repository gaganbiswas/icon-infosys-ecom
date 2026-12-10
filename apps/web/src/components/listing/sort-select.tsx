"use client";

import type { ProductSort } from "@icon/shared/catalog";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useId } from "react";

const LABELS: Record<ProductSort, string> = {
  relevance: "Best match",
  newest: "Newest",
  price_asc: "Price: low to high",
  price_desc: "Price: high to low",
  rating: "Customer rating",
};

export function SortSelect({
  current,
  allowRelevance,
}: {
  current: ProductSort;
  allowRelevance: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const id = useId();
  const options = (Object.keys(LABELS) as ProductSort[]).filter(
    (sort) => allowRelevance || sort !== "relevance",
  );
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="sr-only sm:not-sr-only sm:t-small sm:text-neutral-700">
        Sort by
      </label>
      <select
        id={id}
        value={current}
        onChange={(event) => {
          const next = new URLSearchParams(searchParams.toString());
          next.set("sort", event.target.value);
          router.push(`${pathname}?${next.toString()}`, { scroll: false });
        }}
        className="field w-auto min-w-0 pr-8"
        aria-label="Sort by"
      >
        {options.map((sort) => (
          <option key={sort} value={sort}>
            {LABELS[sort]}
          </option>
        ))}
      </select>
    </div>
  );
}
