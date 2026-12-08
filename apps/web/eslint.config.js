import { createConfig } from "@icon/config/eslint";
import nextVitals from "eslint-config-next/core-web-vitals";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig([
  ...nextVitals,
  ...createConfig({ tsconfigRootDir: import.meta.dirname, browser: true }),
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);
