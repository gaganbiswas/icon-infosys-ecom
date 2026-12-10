import { DepartmentTiles } from "../components/department-tiles";
import { PosterCarousel } from "../components/poster-carousel";
import { ProductRow } from "../components/product-row";
import { PromoStrip } from "../components/promo-strip";
import { getCategoryTree, getPosters, listProducts } from "../lib/catalog";

export default async function HomePage() {
  const [heroes, strips, departments, deals, newest] = await Promise.all([
    getPosters("HOME_HERO"),
    getPosters("PROMO_STRIP"),
    getCategoryTree().catch(() => []),
    listProducts({ onSale: "true", inStock: "true", limit: 8 }).catch(() => null),
    listProducts({ sort: "newest", limit: 8 }).catch(() => null),
  ]);
  const strip = strips[0];

  return (
    <div className="flex flex-col gap-12 pb-4">
      <div>
        {strip && <PromoStrip poster={strip} />}
        <PosterCarousel posters={heroes} />
      </div>

      {heroes.length === 0 && (
        <section className="mx-auto w-full max-w-7xl px-4 pt-4">
          <h1 className="t-display max-w-2xl">Laptops, PC parts, software and accessories</h1>
          <p className="mt-3 max-w-prose text-lg text-neutral-700">
            Delivered across India. Prices include GST.
          </p>
        </section>
      )}
      {heroes.length > 0 && (
        <h1 className="sr-only">Icon Infosys: laptops, PC parts, software and accessories</h1>
      )}

      {departments.length > 0 && (
        <section aria-labelledby="departments" className="mx-auto w-full max-w-7xl px-4">
          <h2 id="departments" className="t-heading mb-4">
            Shop by department
          </h2>
          <DepartmentTiles departments={departments} />
        </section>
      )}

      {deals && (
        <ProductRow title="Deals" products={deals.items} moreHref="/deals" moreLabel="All deals" />
      )}
      {newest && <ProductRow title="New in" products={newest.items} />}
    </div>
  );
}
