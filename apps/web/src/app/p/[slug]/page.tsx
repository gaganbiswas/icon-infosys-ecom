import { BRAND } from "@icon/shared/brand";
import type { ProductDetail } from "@icon/shared/catalog";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Breadcrumbs } from "../../../components/breadcrumbs";
import { JsonLd } from "../../../components/json-ld";
import { ProductView } from "../../../components/product/product-view";
import { RecentlyViewed } from "../../../components/product/recently-viewed";
import { Reviews } from "../../../components/product/reviews";
import { Section, SpecTable } from "../../../components/product/specs";
import { ProductRow } from "../../../components/product-row";
import { Rating } from "../../../components/rating";
import { getProduct, getReviews } from "../../../lib/catalog";
import { schemaPrice } from "../../../lib/json-ld";
import { absoluteUrl, breadcrumbJsonLd } from "../../../lib/seo";

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProduct(slug);
  const description = product.seo.description ?? product.shortDescription ?? undefined;
  const image = product.images[0];
  return {
    title: product.seo.title,
    ...(description ? { description } : {}),
    alternates: { canonical: `/p/${product.slug}` },
    openGraph: {
      title: product.seo.title,
      ...(description ? { description } : {}),
      url: `/p/${product.slug}`,
      ...(image
        ? { images: [{ url: image.src, width: image.width, height: image.height, alt: image.alt }] }
        : {}),
    },
  };
}

const AVAILABILITY = {
  IN_STOCK: "https://schema.org/InStock",
  LOW_STOCK: "https://schema.org/LimitedAvailability",
  OUT_OF_STOCK: "https://schema.org/OutOfStock",
} as const;

function productJsonLd(product: ProductDetail) {
  const url = absoluteUrl(`/p/${product.slug}`);
  const offers = product.variants.map((variant) => ({
    "@type": "Offer",
    sku: variant.sku,
    price: schemaPrice(variant.price),
    priceCurrency: variant.price.currency,
    availability: AVAILABILITY[variant.stock.status],
    itemCondition: "https://schema.org/NewCondition",
    url: `${url}?variant=${variant.id}`,
    seller: { "@type": "Organization", name: BRAND.name },
  }));
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    url,
    description: product.shortDescription ?? product.description.slice(0, 500),
    image: product.images.map((image) => image.src),
    ...(product.variants.length === 1 && product.variants[0]
      ? { sku: product.variants[0].sku }
      : {}),
    ...(product.brand ? { brand: { "@type": "Brand", name: product.brand.name } } : {}),
    ...(product.rating.count > 0 && product.rating.average !== null
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: product.rating.average,
            reviewCount: product.rating.count,
          },
        }
      : {}),
    offers: offers.length === 1 ? offers[0] : offers,
  };
}

export default async function ProductPage({ params }: Props) {
  const { slug } = await params;
  const product = await getProduct(slug);
  const reviews = await getReviews(product.slug).catch(() => null);
  const category = product.breadcrumbs.at(-1);
  const paragraphs = product.description.split(/\n\s*\n/).filter((p) => p.trim() !== "");

  const summary = (
    <div>
      {product.brand && <p className="font-medium text-neutral-700">{product.brand.name}</p>}
      <h1 className="t-display mt-1 text-[clamp(1.625rem,1.3rem+1.4vw,2.375rem)]">
        {product.name}
      </h1>
      {product.rating.count > 0 && (
        <a href="#reviews" className="mt-2 inline-flex min-h-11 items-center hover:underline">
          <Rating average={product.rating.average} count={product.rating.count} />
        </a>
      )}
      {product.shortDescription && (
        <p className="mt-2 text-neutral-800">{product.shortDescription}</p>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-7xl px-4 pt-2">
      <JsonLd data={productJsonLd(product)} />
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Home", path: "/" },
          ...product.breadcrumbs.map((crumb) => ({ name: crumb.name, path: `/c/${crumb.slug}` })),
          { name: product.name, path: `/p/${product.slug}` },
        ])}
      />
      <Breadcrumbs trail={product.breadcrumbs} />

      {/* ProductView reads ?variant= from the URL. */}
      <Suspense>
        <ProductView product={product} summary={summary} />
      </Suspense>

      <div className="mt-10 max-w-3xl">
        <Section title="Description" open>
          <div className="flex max-w-prose flex-col gap-3 text-neutral-800">
            {paragraphs.map((paragraph, index) => (
              <p key={index} className="whitespace-pre-line">
                {paragraph}
              </p>
            ))}
          </div>
        </Section>
        {product.specs.length > 0 && (
          <Section title="Specifications" open>
            <SpecTable specs={product.specs} />
            {category && (
              <p className="mt-4">
                <Link
                  href={`/c/${category.slug}`}
                  className="font-semibold text-primary hover:underline"
                >
                  More {category.name}
                </Link>
              </p>
            )}
          </Section>
        )}
      </div>

      {reviews && (
        <div className="mt-10 border-t border-neutral-200 pt-8">
          <Reviews slug={product.slug} page={reviews} />
        </div>
      )}

      <div className="-mx-4 mt-12">
        <ProductRow title="You may also like" products={product.related} />
      </div>
      <RecentlyViewed exclude={product.slug} />
    </div>
  );
}
