"use client";

/** Something failed while rendering a page. Details stay in the server logs (§7). */
import Link from "next/link";

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-2xl px-4 pt-12">
      <h1 className="t-display">This page did not load</h1>
      <p className="mt-3 text-lg text-neutral-700">
        Something went wrong on our side. Your cart is safe. Try again in a moment.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <button type="button" className="btn btn-primary" onClick={reset}>
          Try again
        </button>
        <Link href="/" className="btn btn-outline">
          Go to the home page
        </Link>
      </div>
    </div>
  );
}
