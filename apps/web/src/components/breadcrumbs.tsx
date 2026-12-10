import { ChevronRight } from "lucide-react";
import Link from "next/link";

export function Breadcrumbs({
  trail,
  current,
}: {
  trail: { slug: string; name: string }[];
  current?: string;
}) {
  return (
    <nav aria-label="Breadcrumb" className="t-small text-neutral-600">
      <ol className="flex flex-wrap items-center gap-x-1 gap-y-1">
        <li>
          <Link href="/" className="inline-flex min-h-11 items-center hover:underline">
            Home
          </Link>
        </li>
        {trail.map((crumb) => (
          <li key={crumb.slug} className="inline-flex items-center gap-1">
            <ChevronRight size={14} aria-hidden="true" />
            <Link
              href={`/c/${crumb.slug}`}
              className="inline-flex min-h-11 items-center hover:underline"
            >
              {crumb.name}
            </Link>
          </li>
        ))}
        {current && (
          <li className="inline-flex items-center gap-1">
            <ChevronRight size={14} aria-hidden="true" />
            <span aria-current="page" className="line-clamp-1 text-neutral-800">
              {current}
            </span>
          </li>
        )}
      </ol>
    </nav>
  );
}
