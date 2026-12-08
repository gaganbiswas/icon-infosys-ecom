/**
 * CLAUDE.md §18.3: the storefront and admin are light-theme only.
 * Fails (exit 1) if any source file adds a dark-mode hook that ESLint cannot see (CSS, HTML),
 * or that slipped past it. Run via `npm run lint`.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SKIP_DIRS = new Set(["node_modules", ".git", ".next", ".turbo", "dist", "coverage", "build"]);
const EXTENSIONS = new Set([".css", ".scss", ".html", ".ts", ".tsx", ".js", ".jsx", ".mjs"]);
const SELF = path.join(ROOT, "scripts", "check-light-theme.ts");
// Files that must name the banned patterns in order to ban them.
const ALLOWED = new Set([SELF, path.join(ROOT, "packages", "config", "eslint", "base.js")]);

const RULES: { pattern: RegExp; reason: string }[] = [
  { pattern: /prefers-color-scheme/, reason: "`prefers-color-scheme` media query" },
  { pattern: /(^|[\s"'`:])dark:/, reason: "Tailwind `dark:` variant" },
  { pattern: /@(custom-)?variant\s+dark\b/, reason: "Tailwind dark variant definition" },
  { pattern: /color-scheme:\s*(dark|light\s+dark|dark\s+light)/, reason: "dark `color-scheme`" },
];

async function* walk(dir: string): AsyncGenerator<string> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) yield* walk(path.join(dir, entry.name));
    } else if (EXTENSIONS.has(path.extname(entry.name))) {
      yield path.join(dir, entry.name);
    }
  }
}

const problems: string[] = [];
for await (const file of walk(ROOT)) {
  // Tests may name the patterns to assert their absence; they never ship.
  if (ALLOWED.has(file) || /\.test\.[cm]?[jt]sx?$/.test(file)) continue;
  const lines = (await readFile(file, "utf8")).split("\n");
  lines.forEach((line, index) => {
    for (const { pattern, reason } of RULES) {
      if (pattern.test(line)) {
        problems.push(`${path.relative(ROOT, file)}:${index + 1}  ${reason}`);
      }
    }
  });
}

if (problems.length > 0) {
  process.stderr.write(`Light theme only (CLAUDE.md §18.3). Remove:\n${problems.join("\n")}\n`);
  process.exit(1);
}
process.stdout.write("check-light-theme: OK\n");
