import type { NextConfig } from "next";

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Workspace packages ship TypeScript source; Next compiles them.
  transpilePackages: ["@icon/shared", "@icon/ui"],
  images: { formats: ["image/avif", "image/webp"] },
};

export default config;
