import { BRAND } from "@icon/shared/brand";
import Image from "next/image";

// Placeholder until the storefront home page (Milestone 5). Built at 360 px first (§17).
export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-screen-md flex-col items-center justify-center gap-6 px-4 py-10 text-center">
      <Image
        src="/brand/logo.png"
        alt={BRAND.logoAlt}
        width={1522}
        height={559}
        preload
        sizes="(min-width: 640px) 320px, 256px"
        className="h-auto w-64 sm:w-80"
      />
      <h1 className="text-2xl font-bold text-neutral-900 sm:text-3xl">
        Our new store is on its way
      </h1>
      <p className="max-w-prose text-base text-neutral-600">
        Laptops, components, software and accessories.
      </p>
    </main>
  );
}
