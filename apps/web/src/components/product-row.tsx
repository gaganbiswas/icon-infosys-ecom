import type { ProductCard as Card } from "@icon/shared/catalog";
import Link from "next/link";
import { ProductCard } from "./product-card";

/** A titled row of products: swipe sideways on phones, a grid from tablet up. */
export function ProductRow({
  title,
  products,
  moreHref,
  moreLabel,
}: {
  title: string;
  products: Card[];
  moreHref?: string;
  moreLabel?: string;
}) {
  if (products.length === 0) return null;
  const id = `row-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section aria-labelledby={id} className="mx-auto w-full max-w-7xl px-4">
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h2 id={id} className="t-heading">
          {title}
        </h2>
        {moreHref && (
          <Link
            href={moreHref}
            className="inline-flex min-h-11 items-center font-semibold text-primary hover:underline"
          >
            {moreLabel ?? "See all"}
          </Link>
        )}
      </div>
      <ul className="scroll-row -mx-4 px-4 pb-2 md:mx-0 md:grid md:grid-flow-row md:grid-cols-3 md:gap-x-4 md:gap-y-8 md:overflow-visible md:px-0 lg:grid-cols-4">
        {products.map((product) => (
          <li key={product.id}>
            <ProductCard product={product} />
          </li>
        ))}
      </ul>
    </section>
  );
}
