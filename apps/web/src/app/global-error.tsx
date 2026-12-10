"use client";

/** The root layout itself failed: a bare page with no shared components or data. */
import "./globals.css";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en-IN">
      <body className="font-sans">
        <main className="mx-auto max-w-xl px-4 pt-12">
          <h1 className="t-heading">Icon Infosys is having a problem</h1>
          <p className="mt-3 text-neutral-700">
            Something went wrong on our side. Your cart is safe. Please try again in a moment.
          </p>
          <button type="button" onClick={reset} className="btn btn-primary mt-6">
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
