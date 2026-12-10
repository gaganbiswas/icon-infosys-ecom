import { existsSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

// One .env for the whole monorepo (CLAUDE.md §11). Variables already set (Docker, CI) win.
const rootEnv = path.resolve(import.meta.dirname, "..", "..", ".env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // CLAUDE.md is this project's guide for AI agents; Next.js must not write its own AGENTS.md.
  agentRules: false,
  // Workspace packages ship TypeScript source; Next compiles them.
  transpilePackages: ["@icon/shared", "@icon/ui"],
  // Product and poster images arrive already resized to AVIF and WebP by the API (§9), so they are
  // rendered with <picture>; next/image only handles the few local brand assets.
  images: { formats: ["image/avif", "image/webp"] },
};

export default config;
