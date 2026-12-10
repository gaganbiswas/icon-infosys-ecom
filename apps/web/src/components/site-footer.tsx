import { BRAND } from "@icon/shared/brand";
import Link from "next/link";
import { getCategoryTree } from "../lib/catalog";
import { CookieSettingsButton } from "./cookie-settings-button";

export async function SiteFooter() {
  const departments = await getCategoryTree().catch(() => []);
  const year = new Date().getUTCFullYear();
  return (
    <footer className="mt-16 border-t border-neutral-200 bg-neutral-50">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="t-subheading">{BRAND.name}</p>
          <p className="mt-2 t-small text-neutral-700">
            Laptops, PC components, software and accessories, delivered across India. All prices
            include GST.
          </p>
        </div>
        <nav aria-label="Shop">
          <h2 className="font-semibold">Shop</h2>
          <ul className="mt-1">
            {departments.map((department) => (
              <li key={department.id}>
                <Link
                  href={`/c/${department.slug}`}
                  className="inline-flex min-h-11 items-center text-neutral-800 hover:underline"
                >
                  {department.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Your account">
          <h2 className="font-semibold">Your account</h2>
          <ul className="mt-1">
            <li>
              <Link
                href="/sign-in"
                className="inline-flex min-h-11 items-center text-neutral-800 hover:underline"
              >
                Sign in
              </Link>
            </li>
            <li>
              <Link
                href="/cart"
                className="inline-flex min-h-11 items-center text-neutral-800 hover:underline"
              >
                Cart
              </Link>
            </li>
            <li>
              <Link
                href="/wishlist"
                className="inline-flex min-h-11 items-center text-neutral-800 hover:underline"
              >
                Wishlist
              </Link>
            </li>
            <li>
              <Link
                href="/compare"
                className="inline-flex min-h-11 items-center text-neutral-800 hover:underline"
              >
                Compare products
              </Link>
            </li>
          </ul>
        </nav>
        <div>
          <h2 className="font-semibold">Privacy</h2>
          <CookieSettingsButton />
        </div>
      </div>
      <p className="border-t border-neutral-200 px-4 py-4 text-center t-small text-neutral-600">
        © {year} {BRAND.name}
      </p>
    </footer>
  );
}
