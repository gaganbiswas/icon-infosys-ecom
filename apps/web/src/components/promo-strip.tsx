import type { Poster } from "@icon/shared/content";
import Link from "next/link";

/** A one-line promotion (free delivery, a sale). The artwork is decoration; the text carries it. */
export function PromoStrip({ poster }: { poster: Poster }) {
  const body = (
    <>
      <span className="font-semibold [font-stretch:108%]">{poster.headline}</span>
      {poster.subtext && <span className="text-on-primary/85"> {poster.subtext}</span>}
    </>
  );
  return (
    <div className="bg-primary text-on-primary">
      <p className="mx-auto max-w-7xl px-4 py-3 text-center">
        {poster.cta ? (
          <Link
            href={poster.cta.href}
            className="underline decoration-on-primary/50 hover:decoration-on-primary"
          >
            {body}
          </Link>
        ) : (
          body
        )}
      </p>
    </div>
  );
}
