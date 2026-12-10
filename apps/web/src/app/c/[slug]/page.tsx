import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "../../../components/breadcrumbs";
import { JsonLd } from "../../../components/json-ld";
import { ListingView } from "../../../components/listing/listing-view";
import { PosterArt } from "../../../components/poster-art";
import { getCategory, getPosters, listProducts } from "../../../lib/catalog";
import { storefrontEnv } from "../../../lib/env";
import { activeFilterCount, cleanListingParams, toApiParams } from "../../../lib/listing-params";
import type { RawSearchParams } from "../../../lib/listing-params";
import { minorDigits } from "@icon/shared/money";
import { breadcrumbJsonLd } from "../../../lib/seo";

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<RawSearchParams>;
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { slug } = await params;
  const { category } = await getCategory(slug);
  const filtered =
    activeFilterCount(cleanListingParams(await searchParams, { allowRelevance: false }).params) > 0;
  return {
    title: category.metaTitle ?? category.name,
    description:
      category.metaDescription ??
      category.description ??
      `Shop ${category.name} at Icon Infosys. Prices include GST.`,
    alternates: { canonical: `/c/${category.slug}` },
    // Filtered views are near-duplicates of the category page.
    ...(filtered ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { params: filters, dropped } = cleanListingParams(await searchParams, {
    allowRelevance: false,
  });
  const [data, banners] = await Promise.all([
    getCategory(slug),
    getPosters("CATEGORY_BANNER", slug),
  ]);
  const page = await listProducts({
    category: data.category.slug,
    ...toApiParams(filters, minorDigits(storefrontEnv().currency)),
  });
  const trail = data.breadcrumbs.slice(0, -1);
  const banner = banners[0];

  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Home", path: "/" },
          ...data.breadcrumbs.map((crumb) => ({ name: crumb.name, path: `/c/${crumb.slug}` })),
        ])}
      />
      {banner && <PosterArt poster={banner} variant="banner" priority />}
      <ListingView
        page={page}
        params={filters}
        dropped={dropped}
        source={{
          endpoint: "/v1/catalog/products",
          fixed: { category: data.category.slug },
          pagePath: `/c/${data.category.slug}`,
        }}
        header={
          <>
            <Breadcrumbs trail={trail} current={data.category.name} />
            <h1 className="t-display mt-1">{data.category.name}</h1>
            {data.category.description && (
              <p className="mt-2 max-w-prose text-neutral-700">{data.category.description}</p>
            )}
            {data.children.length > 0 && (
              <nav aria-label={`${data.category.name} categories`} className="mt-4">
                <ul className="flex gap-2 overflow-x-auto pb-1">
                  {data.children.map((child) => (
                    <li key={child.slug} className="flex-none">
                      <Link
                        href={`/c/${child.slug}`}
                        className="inline-flex min-h-11 items-center rounded-full border border-neutral-300 px-4 font-medium hover:border-primary hover:text-primary"
                      >
                        {child.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            )}
          </>
        }
        empty={
          <div className="rounded-md bg-neutral-50 p-6">
            <p className="t-subheading">Nothing matches these filters</p>
            <p className="mt-1 text-neutral-700">
              Try removing a filter, or widen the price range.
            </p>
          </div>
        }
      />
    </>
  );
}
