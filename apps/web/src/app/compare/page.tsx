import { compareQuerySchema } from "@icon/shared/catalog";
import type { CompareResponse } from "@icon/shared/catalog";
import type { Metadata } from "next";
import Link from "next/link";
import { CompareFromDevice, CompareRemove } from "../../components/compare-controls";
import { ProductImage } from "../../components/picture";
import { Price } from "../../components/price";
import { Rating } from "../../components/rating";
import { ApiError } from "../../lib/api";
import { getCompare } from "../../lib/catalog";
import type { RawSearchParams } from "../../lib/listing-params";

export const metadata: Metadata = {
  title: "Compare products",
  robots: { index: false, follow: true },
};

interface Props {
  searchParams: Promise<RawSearchParams>;
}

export default async function ComparePage({ searchParams }: Props) {
  const raw = await searchParams;
  const parsed = compareQuerySchema.safeParse({ id: raw.id ?? [] });

  // No products in the address: use the list kept on this device, if any.
  if (raw.id === undefined) return <CompareFromDevice />;

  let data: CompareResponse | null = null;
  let problem: string | null = null;
  if (!parsed.success) {
    problem = "This comparison link is not valid.";
  } else {
    try {
      data = await getCompare(parsed.data.id);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status >= 500) throw error;
      problem =
        error.status === 404
          ? "One of these products is no longer sold."
          : "Products can only be compared within one category.";
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 pt-6">
      <h1 className="t-display">Compare</h1>
      {problem !== null || data === null ? (
        <div className="mt-6">
          <p className="text-lg text-neutral-700">{problem}</p>
          <CompareFromDevice inline />
        </div>
      ) : (
        <CompareTable data={data} />
      )}
    </div>
  );
}

function CompareTable({ data }: { data: CompareResponse }) {
  return (
    <>
      <p className="mt-2 text-neutral-700">
        {data.products.length} {data.category.name}.{" "}
        <Link
          href={`/c/${data.category.slug}`}
          className="font-semibold text-primary hover:underline"
        >
          Add more {data.category.name}
        </Link>
      </p>
      {/* Swipe sideways on phones; the spec names stay in view. */}
      <div
        className="-mx-4 mt-6 overflow-x-auto px-4"
        tabIndex={0}
        role="region"
        aria-label="Comparison table"
      >
        <table className="w-full min-w-[36rem] border-collapse t-condensed">
          <thead>
            <tr className="align-top">
              <td className="sticky left-0 z-10 w-32 bg-white" />
              {data.products.map((product) => (
                <th key={product.id} scope="col" className="w-56 px-3 pb-4 text-left font-normal">
                  <div className="h-28 w-28 rounded-md bg-neutral-50 p-2">
                    <ProductImage
                      image={product.image}
                      sizes="112px"
                      className="h-full w-full object-contain"
                    />
                  </div>
                  <Link
                    href={`/p/${product.slug}`}
                    className="mt-2 line-clamp-3 block font-semibold [font-stretch:100%] hover:underline"
                  >
                    {product.name}
                  </Link>
                  <div className="mt-1">
                    <Price
                      price={product.price}
                      was={product.compareAtPrice}
                      from={product.hasPriceRange}
                      size="sm"
                    />
                  </div>
                  <CompareRemove id={product.id} shown={data.products.map((p) => p.id)} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-neutral-200 align-top">
              <th
                scope="row"
                className="sticky left-0 z-10 bg-white py-2.5 pr-3 text-left font-medium text-neutral-700"
              >
                Rating
              </th>
              {data.products.map((product) => (
                <td key={product.id} className="px-3 py-2.5">
                  {product.rating.count > 0 ? (
                    <Rating
                      average={product.rating.average}
                      count={product.rating.count}
                      size={14}
                    />
                  ) : (
                    "No reviews"
                  )}
                </td>
              ))}
            </tr>
            <tr className="border-t border-neutral-200 align-top">
              <th
                scope="row"
                className="sticky left-0 z-10 bg-white py-2.5 pr-3 text-left font-medium text-neutral-700"
              >
                Availability
              </th>
              {data.products.map((product) => (
                <td key={product.id} className="px-3 py-2.5">
                  {product.inStock ? "In stock" : "Out of stock"}
                </td>
              ))}
            </tr>
            {data.attributes.map((attribute) => (
              <tr key={attribute.key} className="border-t border-neutral-200 align-top">
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-white py-2.5 pr-3 text-left font-medium text-neutral-700"
                >
                  {attribute.label}
                </th>
                {data.products.map((product) => (
                  <td key={product.id} className="px-3 py-2.5 font-medium">
                    {product.specs[attribute.key] ?? (
                      <span className="text-neutral-500">Not listed</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
