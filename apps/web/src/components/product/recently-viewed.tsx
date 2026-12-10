"use client";

/** Products this visitor looked at recently, kept on their device only with consent (§5.3). */
import { productDetailSchema } from "@icon/shared/catalog";
import type { ProductCard as Card } from "@icon/shared/catalog";
import { useQueries } from "@tanstack/react-query";
import { useRecentlyViewed } from "../../lib/device-lists";
import { ProductCard } from "../product-card";
import { useApi } from "../providers";

const SHOWN = 4;

export function RecentlyViewed({ exclude }: { exclude: string }) {
  const api = useApi();
  const slugs = useRecentlyViewed()
    .filter((slug) => slug !== exclude)
    .slice(0, SHOWN);
  const results = useQueries({
    queries: slugs.map((slug) => ({
      queryKey: ["product-card", slug],
      queryFn: async (): Promise<Card | null> => {
        try {
          const p = await api.request(
            "GET",
            `/v1/catalog/products/${encodeURIComponent(slug)}`,
            productDetailSchema,
          );
          const cheapest = [...p.variants].sort(
            (a, b) => a.price.amountMinor - b.price.amountMinor,
          )[0];
          if (!cheapest) return null;
          return {
            id: p.id,
            slug: p.slug,
            name: p.name,
            type: p.type,
            brand: p.brand,
            image: p.images[0] ?? null,
            price: cheapest.price,
            compareAtPrice: cheapest.compareAtPrice,
            hasPriceRange: p.variants.some(
              (v) => v.price.amountMinor !== cheapest.price.amountMinor,
            ),
            inStock: p.variants.some((v) => v.stock.status !== "OUT_OF_STOCK"),
            rating: p.rating,
          };
        } catch {
          // No longer for sale: just leave it out.
          return null;
        }
      },
      staleTime: 5 * 60_000,
    })),
  });
  const cards = results
    .map((r) => r.data)
    .filter((card): card is Card => card !== null && card !== undefined);
  if (cards.length === 0) return null;
  return (
    <section aria-labelledby="recently-viewed" className="mt-12">
      <h2 id="recently-viewed" className="t-heading mb-4">
        Recently viewed
      </h2>
      <ul className="scroll-row -mx-4 px-4 pb-2 md:mx-0 md:grid md:grid-flow-row md:grid-cols-4 md:gap-x-4 md:overflow-visible md:px-0">
        {cards.map((card) => (
          <li key={card.id}>
            <ProductCard product={card} />
          </li>
        ))}
      </ul>
    </section>
  );
}
