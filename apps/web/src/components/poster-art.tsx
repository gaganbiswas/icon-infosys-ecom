import type { Poster } from "@icon/shared/content";
import Link from "next/link";

/**
 * One poster: the mobile artwork on phones, the desktop artwork from 768 px (§5.9, §17), with the
 * headline as real text on a white panel so it is readable whatever the artwork.
 */
export function PosterArt({
  poster,
  priority = false,
  variant = "hero",
}: {
  poster: Poster;
  priority?: boolean;
  variant?: "hero" | "banner";
}) {
  const external = poster.cta !== null && !poster.cta.href.startsWith("/");
  return (
    <div className="relative">
      <picture>
        <source
          media="(min-width: 768px)"
          type="image/avif"
          srcSet={poster.desktop.srcset.avif}
          sizes="100vw"
        />
        <source
          media="(min-width: 768px)"
          type="image/webp"
          srcSet={poster.desktop.srcset.webp}
          sizes="100vw"
        />
        <source type="image/avif" srcSet={poster.mobile.srcset.avif} sizes="100vw" />
        <source type="image/webp" srcSet={poster.mobile.srcset.webp} sizes="100vw" />
        <img
          src={poster.mobile.src}
          width={poster.mobile.width}
          height={poster.mobile.height}
          alt={poster.alt}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          decoding="async"
          className={`w-full object-cover ${variant === "hero" ? "aspect-square md:aspect-[3/1]" : "aspect-[2/1] md:aspect-[5/1]"}`}
        />
      </picture>
      <div className="mx-auto max-w-7xl md:absolute md:inset-x-0 md:bottom-8 md:px-4">
        <div className="bg-white px-4 pt-4 md:max-w-md md:rounded-md md:p-6">
          <h2 className={variant === "hero" ? "t-display" : "t-heading"}>{poster.headline}</h2>
          {poster.subtext && <p className="mt-2 text-neutral-700">{poster.subtext}</p>}
          {poster.cta && (
            <Link
              href={poster.cta.href}
              className="btn btn-primary mt-4"
              {...(external ? { rel: "noopener noreferrer" } : {})}
            >
              {poster.cta.label}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
