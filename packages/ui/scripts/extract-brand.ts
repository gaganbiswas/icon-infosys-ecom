/**
 * npm run brand:extract -- <path-to-logo.png>
 *
 * CLAUDE.md §18.2: derives the colour theme from the logo and writes
 *   packages/ui/src/tokens/brand.json   (source of truth)
 *   packages/ui/src/tokens/theme.css    (Tailwind v4 @theme + CSS variables)
 *   packages/ui/brand-preview.html      (for the owner's approval)
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildBrand } from "./lib/brand.ts";
import { REPO_ROOT, UI_ROOT, loadLogo, out, repoRelative } from "./lib/cli.ts";
import { toBrandJson, toPreviewHtml, toThemeCss } from "./lib/emit.ts";
import { extractSwatches, opaqueColourHistogram, readRgba } from "./lib/image.ts";

const logo = await loadLogo(process.argv.slice(2), "npm run brand:extract -- <path-to-logo.png>");
const swatches = await extractSwatches(logo.bytes);
const logoColours = opaqueColourHistogram(await readRgba(logo.bytes));
const brand = buildBrand(swatches, logoColours);
const source = { file: repoRelative(logo.file), sha256: logo.sha256 };

const tokensDir = path.join(UI_ROOT, "src", "tokens");
await mkdir(tokensDir, { recursive: true });
await writeFile(
  path.join(tokensDir, "brand.json"),
  `${JSON.stringify(toBrandJson(brand, source), null, 2)}\n`,
);
await writeFile(path.join(tokensDir, "theme.css"), toThemeCss(brand, source));

const previewFile = path.join(UI_ROOT, "brand-preview.html");
const fromPreview = (file: string): string =>
  path.relative(UI_ROOT, file).split(path.sep).join("/");
const webPublic = path.join(REPO_ROOT, "apps", "web", "public");
await writeFile(
  previewFile,
  toPreviewHtml(brand, source, {
    logo: fromPreview(logo.file),
    icon: fromPreview(path.join(webPublic, "icons", "icon-512.png")),
    appleTouch: fromPreview(path.join(webPublic, "apple-touch-icon.png")),
    maskable: fromPreview(path.join(webPublic, "icons", "icon-maskable-512.png")),
  }),
);

out(`Logo: ${source.file} (${logo.width}×${logo.height}, sha256 ${logo.sha256.slice(0, 12)}…)`);
out();
out("Vibrant swatches (population):");
for (const s of swatches) out(`  ${s.name.padEnd(13)} ${s.hex}  ${s.population}`);
out();
out("Brand colours:");
for (const role of ["primary", "secondary", "accent"] as const) {
  const c = brand[role];
  const ratio = brand.contrast.find((r) => r.token === `${role}-${c.actionStep}`)?.onWhite;
  out(
    `  ${role.padEnd(10)} logo ${c.base} (${role}-${c.baseStep})${c.generated ? " [GENERATED]" : ""}` +
      ` → action ${role}-${c.actionStep} ${c.scale[c.actionStep]} ${ratio?.toFixed(2) ?? "?"}:1 with white text`,
  );
}
out();
out("Semantic colours (text/solid shade, contrast on white):");
for (const role of ["success", "warning", "error", "info"] as const) {
  const c = brand.semantic[role];
  const ratio = brand.contrast.find((r) => r.token === `${role}-${c.strongStep}`)?.onWhite;
  out(
    `  ${role.padEnd(10)} ${c.scale[c.strongStep]} (${role}-${c.strongStep}) ${ratio?.toFixed(2) ?? "?"}:1` +
      (c.hueShift ? `  hue shifted ${c.hueShift}°` : ""),
  );
}
out();
out("Contrast on white (AA text ≥ 4.5, AA large/UI ≥ 3):");
for (const row of brand.contrast) {
  const grade = row.aaText ? "AA" : row.aaLargeUi ? "AA large/UI only" : "decorative only";
  out(`  ${row.token.padEnd(14)} ${row.hex}  ${row.onWhite.toFixed(2).padStart(5)}:1  ${grade}`);
}
if (brand.notes.length > 0) {
  out();
  out("Notes for the owner:");
  for (const note of brand.notes) out(`  - ${note}`);
}
out();
out(
  `Wrote ${repoRelative(path.join(tokensDir, "brand.json"))}, ${repoRelative(path.join(tokensDir, "theme.css"))}, ${repoRelative(previewFile)}`,
);
out("Next: npm run brand:assets -- <path-to-logo.png>, then open the preview and approve it.");
