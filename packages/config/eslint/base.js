import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import prettier from "eslint-config-prettier";
import security from "eslint-plugin-security";
import globals from "globals";
import tseslint from "typescript-eslint";

// §18.3: light theme only. Ban Tailwind `dark:` variants and colour-scheme media queries in code.
const lightThemeOnly = [
  {
    selector: "Literal[value=/(^|[\\s\"'`:])dark:/]",
    message: "Light theme only (CLAUDE.md §18.3): Tailwind `dark:` variants are not allowed.",
  },
  {
    selector: "TemplateElement[value.raw=/(^|[\\s\"'`:])dark:/]",
    message: "Light theme only (CLAUDE.md §18.3): Tailwind `dark:` variants are not allowed.",
  },
  {
    selector: "Literal[value=/prefers-color-scheme/]",
    message: "Light theme only (CLAUDE.md §18.3): `prefers-color-scheme` is not allowed.",
  },
  {
    selector: "TemplateElement[value.raw=/prefers-color-scheme/]",
    message: "Light theme only (CLAUDE.md §18.3): `prefers-color-scheme` is not allowed.",
  },
];

/**
 * Shared flat config for every workspace.
 * @param {{ tsconfigRootDir: string, browser?: boolean }} options
 */
export function createConfig({ tsconfigRootDir, browser = false }) {
  return defineConfig(
    { ignores: ["**/dist/**", "**/.next/**", "**/coverage/**", "**/node_modules/**"] },
    js.configs.recommended,
    tseslint.configs.strictTypeChecked,
    tseslint.configs.stylisticTypeChecked,
    security.configs.recommended,
    {
      languageOptions: {
        globals: browser ? globals.browser : globals.node,
        parserOptions: { projectService: true, tsconfigRootDir },
      },
      rules: {
        "no-console": "error",
        // Flags every `obj[key]`, including keys typed as a closed union (e.g. `scale[step]`), so it is
        // noise under strict TypeScript. Untrusted input is validated with Zod at the boundary instead.
        "security/detect-object-injection": "off",
        "no-restricted-syntax": ["error", ...lightThemeOnly],
        "@typescript-eslint/no-explicit-any": "error",
        "@typescript-eslint/no-non-null-assertion": "error",
        "@typescript-eslint/consistent-type-imports": "error",
        "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      },
    },
    {
      // Local build/dev scripts read and write paths chosen by the developer, never by a request.
      // The rule stays on for all app code, where a path could come from user input.
      files: ["**/scripts/**"],
      rules: { "security/detect-non-literal-fs-filename": "off" },
    },
    {
      files: ["**/*.js", "**/*.mjs"],
      extends: [tseslint.configs.disableTypeChecked],
    },
    prettier,
  );
}
