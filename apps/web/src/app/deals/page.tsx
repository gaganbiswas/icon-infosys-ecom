import { minorDigits } from "@icon/shared/money";
import type { Metadata } from "next";
import Link from "next/link";
import { ListingView } from "../../components/listing/listing-view";
import { listProducts } from "../../lib/catalog";
import { storefrontEnv } from "../../lib/env";
import { activeFilterCount, cleanListingParams, toApiParams } from "../../lib/listing-params";
import type { RawSearchParams } from "../../lib/listing-params";

interface Props {
  searchParams: Promise<RawSearchParams>;
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const filtered =
    activeFilterCount(cleanListingParams(await searchParams, { allowRelevance: false }).params) > 0;
  return {
    title: "Deals",
    description:
      "Laptops, PC parts and accessories reduced from their usual price. Prices include GST.",
    alternates: { canonical: "/deals" },
    ...(filtered ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function DealsPage({ searchParams }: Props) {
  const { params, dropped } = cleanListingParams(await searchParams, { allowRelevance: false });
  // "On offer" is what this page is; the filter itself is fixed.
  const filters = { ...params };
  delete filters.onSale;
  const page = await listProducts({
    ...toApiParams(filters, minorDigits(storefrontEnv().currency)),
    onSale: "true",
  });
  return (
    <ListingView
      page={page}
      params={filters}
      dropped={dropped}
      source={{ endpoint: "/v1/catalog/products", fixed: { onSale: "true" }, pagePath: "/deals" }}
      header={
        <>
          <h1 className="t-display">Deals</h1>
          <p className="mt-2 max-w-prose text-neutral-700">
            Reduced from their usual price, while stocks last.
          </p>
        </>
      }
      empty={
        <div className="rounded-md bg-neutral-50 p-6">
          <p className="t-subheading">No deals match these filters</p>
          <p className="mt-1 text-neutral-700">
            Try removing a filter, or{" "}
            <Link href="/" className="text-primary underline">
              browse all departments
            </Link>
            .
          </p>
        </div>
      }
    />
  );
}
