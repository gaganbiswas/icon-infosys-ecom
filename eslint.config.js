import { createConfig } from "@icon/config/eslint";

// Root config lints only root-level files; each workspace has its own config.
export default [
  { ignores: ["apps/**", "packages/**", "infra/**"] },
  ...createConfig({ tsconfigRootDir: import.meta.dirname }),
  {
    // The light-theme checker must spell out the patterns it bans.
    files: ["scripts/check-light-theme.ts"],
    rules: { "no-restricted-syntax": "off" },
  },
];
