import { MAX_PAGE_SIZE, productPageSchema } from "@icon/shared/catalog";
import type { CategoryNode } from "@icon/shared/catalog";
import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { apiGet, query } from "../lib/api";
import { getCategoryTree, TAGS } from "../lib/catalog";
import { absoluteUrl } from "../lib/seo";

/** One sitemap holds at most 50,000 URLs; far more than this catalogue needs. */
const MAX_PAGES = 400;

function flatten(nodes: CategoryNode[]): CategoryNode[] {
  return nodes.flatMap((node) => [node, ...flatten(node.children)]);
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Per request (with cached API reads), so building the site never needs the API.
  await connection();
  const entries: MetadataRoute.Sitemap = [
    { url: absoluteUrl("/"), changeFrequency: "daily", priority: 1 },
    { url: absoluteUrl("/deals"), changeFrequency: "daily", priority: 0.6 },
  ];
  for (const category of flatten(await getCategoryTree())) {
    entries.push({
      url: absoluteUrl(`/c/${category.slug}`),
      changeFrequency: "daily",
      priority: 0.8,
    });
  }
  // Every published product, page by page with the API's cursor (§5.4: never OFFSET).
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await apiGet(
      `/v1/catalog/products${query({ limit: MAX_PAGE_SIZE, sort: "newest", cursor })}`,
      productPageSchema,
      {
        revalidate: 3600,
        tags: [TAGS.products],
      },
    );
    for (const product of result.items) {
      entries.push({
        url: absoluteUrl(`/p/${product.slug}`),
        changeFrequency: "weekly",
        priority: 0.7,
      });
    }
    if (result.nextCursor === null) break;
    cursor = result.nextCursor;
  }
  return entries;
}
