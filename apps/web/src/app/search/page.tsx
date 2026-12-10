import { searchTextSchema } from "@icon/shared/catalog";
import { minorDigits } from "@icon/shared/money";
import type { Metadata } from "next";
import Link from "next/link";
import { ListingView } from "../../components/listing/listing-view";
import { searchProducts } from "../../lib/catalog";
import { storefrontEnv } from "../../lib/env";
import { cleanListingParams, toApiParams } from "../../lib/listing-params";
import type { RawSearchParams } from "../../lib/listing-params";

interface Props {
  searchParams: Promise<RawSearchParams>;
}

function searchText(raw: RawSearchParams): { q: string } | { error: string } | null {
  const value = Array.isArray(raw.q) ? raw.q[0] : raw.q;
  if (value === undefined || value.trim() === "") return null;
  const parsed = searchTextSchema.safeParse(value);
  return parsed.success
    ? { q: parsed.data }
    : { error: parsed.error.issues[0]?.message ?? "Search not valid" };
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const text = searchText(await searchParams);
  return {
    title: text && "q" in text ? `Search: ${text.q}` : "Search",
    // Search results are not pages for search engines.
    robots: { index: false, follow: true },
  };
}

export default async function SearchPage({ searchParams }: Props) {
  const raw = await searchParams;
  const text = searchText(raw);

  if (!text || "error" in text) {
    return (
      <div className="mx-auto max-w-3xl px-4 pt-8">
        <h1 className="t-display">Search</h1>
        <form action="/search" method="get" role="search" className="mt-6 flex gap-2">
          <label htmlFor="search-page-q" className="sr-only">
            Search products
          </label>
          <input
            id="search-page-q"
            name="q"
            type="search"
            maxLength={100}
            className="field flex-1"
            placeholder="Laptop, RTX 4070, Windows 11…"
            enterKeyHint="search"
          />
          <button type="submit" className="btn btn-primary">
            Search
          </button>
        </form>
        {text && "error" in text && (
          <p className="mt-3 text-error" role="alert">
            {text.error}
          </p>
        )}
      </div>
    );
  }

  const { params, dropped } = cleanListingParams(raw, { allowRelevance: true });
  const page = await searchProducts({
    q: text.q,
    ...toApiParams(params, minorDigits(storefrontEnv().currency)),
  });

  return (
    <ListingView
      page={page}
      params={params}
      dropped={dropped}
      q={text.q}
      source={{ endpoint: "/v1/search", fixed: { q: text.q }, pagePath: "/search" }}
      header={
        <>
          <h1 className="t-display">
            <span className="sr-only">Search results for </span>“{page.query}”
          </h1>
          {page.fuzzy && page.items.length > 0 && (
            <p className="mt-2 text-neutral-700">
              No exact matches, so these are the closest products we found.
            </p>
          )}
        </>
      }
      empty={
        <div className="rounded-md bg-neutral-50 p-6">
          <p className="t-subheading">No products found for “{page.query}”</p>
          <p className="mt-1 text-neutral-700">
            Check the spelling, try fewer words, or remove a filter.
          </p>
          {page.suggestedCategories.length > 0 && (
            <>
              <p className="mt-4 font-semibold">Or browse:</p>
              <ul className="mt-1 flex flex-wrap gap-2">
                {page.suggestedCategories.map((category) => (
                  <li key={category.slug}>
                    <Link
                      href={`/c/${category.slug}`}
                      className="inline-flex min-h-11 items-center rounded-full border border-neutral-300 px-4 hover:border-primary"
                    >
                      {category.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      }
    />
  );
}
