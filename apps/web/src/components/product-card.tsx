import type { ProductCard as Card } from "@icon/shared/catalog";
import Link from "next/link";
import { ProductImage } from "./picture";
import { Price } from "./price";
import { Rating } from "./rating";

/** 2 columns on phones, up to 4 on desktop: the image is never wider than half the viewport. */
export const CARD_SIZES =
  "(min-width: 1280px) 290px, (min-width: 1024px) 23vw, (min-width: 768px) 31vw, 46vw";

export function ProductCard({ product, priority = false }: { product: Card; priority?: boolean }) {
  return (
    <article className="group relative flex flex-col gap-2">
      <div className="overflow-hidden rounded-md bg-neutral-50 p-3">
        <ProductImage image={product.image} sizes={CARD_SIZES} priority={priority} />
      </div>
      <div className="flex flex-col gap-1">
        {product.brand && <p className="t-small text-neutral-600">{product.brand.name}</p>}
        <h3 className="line-clamp-2 font-medium leading-snug">
          {/* The whole card is the link's touch target. */}
          <Link
            href={`/p/${product.slug}`}
            className="after:absolute after:inset-0 group-hover:underline"
          >
            {product.name}
          </Link>
        </h3>
        <Rating average={product.rating.average} count={product.rating.count} size={14} />
        <Price
          price={product.price}
          was={product.compareAtPrice}
          from={product.hasPriceRange}
          size="sm"
        />
        {!product.inStock && <p className="t-small text-neutral-600">Out of stock</p>}
      </div>
    </article>
  );
}

export function ProductGrid({
  products,
  priorityCount = 0,
}: {
  products: Card[];
  priorityCount?: number;
}) {
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-8 md:grid-cols-3 lg:grid-cols-4">
      {products.map((product, index) => (
        <li key={product.id}>
          <ProductCard product={product} priority={index < priorityCount} />
        </li>
      ))}
    </ul>
  );
}
