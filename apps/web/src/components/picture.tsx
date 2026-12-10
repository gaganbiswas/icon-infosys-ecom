/**
 * Responsive product and poster images. The API has already made AVIF and WebP renditions at
 * several widths (§9), so this is a plain <picture>; the browser picks the smallest that fits.
 */
import type { Image } from "@icon/shared/catalog";

interface Sources {
  src: string;
  width: number;
  height: number;
  srcset: { avif: string; webp: string };
}

export function Picture({
  image,
  alt,
  sizes,
  priority = false,
  className,
}: {
  image: Sources;
  alt: string;
  /** Rendered width at each breakpoint, e.g. "(min-width: 1024px) 25vw, 50vw". */
  sizes: string;
  /** Only for the largest image above the fold (the LCP image, §17). */
  priority?: boolean;
  className?: string;
}) {
  return (
    <picture>
      <source type="image/avif" srcSet={image.srcset.avif} sizes={sizes} />
      <source type="image/webp" srcSet={image.srcset.webp} sizes={sizes} />
      <img
        src={image.src}
        width={image.width}
        height={image.height}
        alt={alt}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
        className={className}
      />
    </picture>
  );
}

export function ProductImage({
  image,
  sizes,
  priority,
  className = "aspect-square h-full w-full object-contain",
}: {
  image: Image | null;
  sizes: string;
  priority?: boolean;
  className?: string;
}) {
  if (!image) {
    return (
      <div
        className="flex aspect-square w-full items-center justify-center text-neutral-500 t-small"
        aria-hidden="true"
      >
        No image yet
      </div>
    );
  }
  return (
    <Picture
      image={image}
      alt={image.alt}
      sizes={sizes}
      priority={priority ?? false}
      className={className}
    />
  );
}
