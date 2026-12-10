"use client";

/**
 * Homepage posters (§5.9): swipeable, with previous/next buttons and slide dots. No autoplay, so
 * nothing moves unless the visitor moves it.
 */
import type { Poster } from "@icon/shared/content";
import useEmblaCarousel from "embla-carousel-react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { PosterArt } from "./poster-art";

export function PosterCarousel({ posters }: { posters: Poster[] }) {
  const [viewport, embla] = useEmblaCarousel({ loop: posters.length > 1, align: "start" });
  const [selected, setSelected] = useState(0);

  const onSelect = useCallback(() => {
    if (embla) setSelected(embla.selectedScrollSnap());
  }, [embla]);

  useEffect(() => {
    if (!embla) return;
    embla.on("select", onSelect);
    return () => {
      embla.off("select", onSelect);
    };
  }, [embla, onSelect]);

  if (posters.length === 0) return null;
  const many = posters.length > 1;

  return (
    <section aria-roledescription="carousel" aria-label="Featured offers" className="relative">
      <div ref={viewport} className="overflow-hidden">
        <div className="flex touch-pan-y">
          {posters.map((poster, index) => (
            <div
              key={poster.id}
              className="min-w-0 flex-[0_0_100%]"
              role="group"
              aria-roledescription="slide"
              aria-label={`${String(index + 1)} of ${String(posters.length)}`}
              aria-hidden={many && index !== selected ? true : undefined}
              inert={many && index !== selected ? true : undefined}
            >
              <PosterArt poster={poster} priority={index === 0} />
            </div>
          ))}
        </div>
      </div>
      {many && (
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 pt-3">
          <div className="flex items-center gap-1">
            {posters.map((poster, index) => (
              <button
                key={poster.id}
                type="button"
                onClick={() => {
                  embla?.scrollTo(index);
                }}
                aria-label={`Show offer ${String(index + 1)}: ${poster.headline}`}
                aria-current={index === selected ? "true" : undefined}
                className="flex h-11 w-8 items-center justify-center"
              >
                <span
                  className={`block h-1.5 rounded-full transition-all ${index === selected ? "w-6 bg-primary" : "w-1.5 bg-neutral-400"}`}
                />
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="icon-btn border border-neutral-300"
              onClick={() => {
                embla?.scrollPrev();
              }}
              aria-label="Previous offer"
            >
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="icon-btn border border-neutral-300"
              onClick={() => {
                embla?.scrollNext();
              }}
              aria-label="Next offer"
            >
              <ChevronRight size={20} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
