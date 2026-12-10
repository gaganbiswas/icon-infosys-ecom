"use client";

/**
 * Product images (§17): swipe on phones, thumbnails on wider screens, and a full-screen view that
 * the browser's own pinch-zoom works in.
 */
import type { Image } from "@icon/shared/catalog";
import * as Dialog from "@radix-ui/react-dialog";
import useEmblaCarousel from "embla-carousel-react";
import { Expand, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Picture } from "../picture";

export function Gallery({ images, productName }: { images: Image[]; productName: string }) {
  const [viewport, embla] = useEmblaCarousel({ loop: false });
  const [selected, setSelected] = useState(0);
  const [zoomed, setZoomed] = useState(false);

  const onSelect = useCallback(() => {
    if (embla) setSelected(embla.selectedScrollSnap());
  }, [embla]);

  useEffect(() => {
    if (!embla) return;
    embla.on("select", onSelect);
    embla.on("reInit", onSelect);
    return () => {
      embla.off("select", onSelect);
      embla.off("reInit", onSelect);
    };
  }, [embla, onSelect]);

  // A different variant can bring different images: start from the first.
  useEffect(() => {
    embla?.reInit();
    embla?.scrollTo(0, true);
  }, [embla, images]);

  if (images.length === 0) {
    return (
      <div className="flex aspect-square items-center justify-center rounded-md bg-neutral-50 text-neutral-600">
        No images yet
      </div>
    );
  }
  const current = images[Math.min(selected, images.length - 1)] ?? images[0];

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <div
          ref={viewport}
          className="overflow-hidden rounded-md bg-neutral-50"
          aria-roledescription="carousel"
          aria-label={`Images of ${productName}`}
        >
          <div className="flex touch-pan-y">
            {images.map((image, index) => (
              <div
                key={image.src}
                className="min-w-0 flex-[0_0_100%] p-4"
                role="group"
                aria-roledescription="slide"
                aria-label={`${String(index + 1)} of ${String(images.length)}`}
              >
                <Picture
                  image={image}
                  alt={image.alt}
                  sizes="(min-width: 1024px) 560px, 100vw"
                  priority={index === 0}
                  className="aspect-square h-full w-full object-contain"
                />
              </div>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setZoomed(true);
          }}
          className="icon-btn absolute top-2 right-2 bg-white/90"
          aria-label="View image full screen"
        >
          <Expand size={20} aria-hidden="true" />
        </button>
        {images.length > 1 && (
          <p
            className="absolute right-3 bottom-3 rounded bg-white/90 px-2 t-small tabular-nums lg:hidden"
            aria-hidden="true"
          >
            {selected + 1} / {images.length}
          </p>
        )}
      </div>

      {images.length > 1 && (
        <ul className="hidden gap-2 lg:flex" aria-label="Choose an image">
          {images.map((image, index) => (
            <li key={image.src}>
              <button
                type="button"
                onClick={() => {
                  embla?.scrollTo(index);
                }}
                aria-label={`Show image ${String(index + 1)}`}
                aria-current={index === selected ? "true" : undefined}
                className={`h-20 w-20 rounded-md border-2 bg-neutral-50 p-1 ${index === selected ? "border-primary" : "border-transparent hover:border-neutral-300"}`}
              >
                <Picture
                  image={image}
                  alt=""
                  sizes="80px"
                  className="h-full w-full object-contain"
                />
              </button>
            </li>
          ))}
        </ul>
      )}

      <Dialog.Root open={zoomed} onOpenChange={setZoomed}>
        <Dialog.Portal>
          <Dialog.Content
            className="anim-fade fixed inset-0 z-50 flex flex-col bg-white outline-none"
            aria-describedby={undefined}
          >
            <div className="flex items-center justify-between px-2 pt-[env(safe-area-inset-top)]">
              <Dialog.Title className="px-2 t-small text-neutral-700">{current?.alt}</Dialog.Title>
              <Dialog.Close className="icon-btn" aria-label="Close full-screen image">
                <X size={24} aria-hidden="true" />
              </Dialog.Close>
            </div>
            <div className="flex flex-1 items-center justify-center overflow-auto">
              {current && (
                <Picture
                  image={current}
                  alt={current.alt}
                  sizes="100vw"
                  className="max-h-full w-full object-contain"
                />
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
