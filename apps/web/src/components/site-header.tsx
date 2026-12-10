import { BRAND } from "@icon/shared/brand";
import type { CategoryNode } from "@icon/shared/catalog";
import Image from "next/image";
import Link from "next/link";
import { getCategoryTree } from "../lib/catalog";
import { HeaderTools, MenuButton } from "./header-actions";

async function categoriesOrEmpty(): Promise<CategoryNode[]> {
  try {
    return await getCategoryTree();
  } catch {
    // The header must render even if the catalogue is briefly unavailable.
    return [];
  }
}

export async function SiteHeader() {
  const categories = await categoriesOrEmpty();
  return (
    <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-1 px-2 sm:px-4 lg:h-[4.5rem] lg:gap-4">
        <MenuButton categories={categories} />
        <Link href="/" className="mr-auto flex min-h-11 items-center px-1">
          <Image
            src="/brand/logo.png"
            alt={BRAND.logoAlt}
            width={1522}
            height={559}
            priority={false}
            sizes="120px"
            className="h-9 w-auto lg:h-11"
          />
        </Link>
        <HeaderTools />
      </div>
      {categories.length > 0 && (
        <nav aria-label="Departments" className="hidden bg-primary lg:block">
          <ul className="mx-auto flex max-w-7xl gap-1 px-4">
            {categories.map((category) => (
              <li key={category.id}>
                <Link
                  href={`/c/${category.slug}`}
                  className="inline-flex min-h-11 items-center px-3 font-medium text-on-primary [font-stretch:106%] hover:bg-primary-hover"
                >
                  {category.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </header>
  );
}
