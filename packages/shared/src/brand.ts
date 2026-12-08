/**
 * The single source of the store's name (CLAUDE.md §18). Import from here; never retype it.
 */
export const BRAND_NAME = "Icon Infosys";

export const BRAND = {
  name: BRAND_NAME,
  shortName: BRAND_NAME,
  adminTitle: `${BRAND_NAME} Admin`,
  logoAlt: BRAND_NAME,
} as const;

const TITLE_SEPARATOR = " | ";

/** Builds a document title such as "Product name | Icon Infosys". */
export function pageTitle(page?: string): string {
  const trimmed = page?.trim();
  return trimmed ? `${trimmed}${TITLE_SEPARATOR}${BRAND_NAME}` : BRAND_NAME;
}

/** Builds an admin panel title such as "Orders | Icon Infosys Admin". */
export function adminPageTitle(page?: string): string {
  const trimmed = page?.trim();
  return trimmed ? `${trimmed}${TITLE_SEPARATOR}${BRAND.adminTitle}` : BRAND.adminTitle;
}
