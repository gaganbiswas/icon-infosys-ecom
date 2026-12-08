import { createConfig } from "@icon/config/eslint";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig([
  ...createConfig({ tsconfigRootDir: import.meta.dirname, browser: true }),
  reactHooks.configs.flat["recommended-latest"],
  globalIgnores(["dist/**"]),
]);
