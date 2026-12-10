import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-2xl px-4 pt-12">
      <h1 className="t-display">We cannot find that page</h1>
      <p className="mt-3 text-lg text-neutral-700">
        It may have moved, or the product may no longer be sold. Try searching, or start from one of
        our departments.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link href="/" className="btn btn-primary">
          Go to the home page
        </Link>
        <Link href="/search" className="btn btn-outline">
          Search products
        </Link>
      </div>
    </div>
  );
}
