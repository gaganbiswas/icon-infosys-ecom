/**
 * npm run brand:assets -- <path-to-logo.png> [--icon-box=left,top,width,height]
 *
 * CLAUDE.md §18.1 and §18.4: copies the original logo (unedited) into both apps and generates favicons,
 * apple-touch and PWA icons (incl. maskable), the default Open Graph image, and email/invoice logos.
 * Square icons are cut from the emblem on the left of the logo, never the wordmark.
 */
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import pngToIco from "png-to-ico";
import sharp from "sharp";
import { REPO_ROOT, fail, loadLogo, out, repoRelative } from "./lib/cli.ts";
import { findLeadingBlock, parseBox } from "./lib/emblem.ts";
import type { Box } from "./lib/emblem.ts";
import { readRgba } from "./lib/image.ts";
import type { Rgba } from "./lib/image.ts";

const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };
const WHITE = { r: 255, g: 255, b: 255, alpha: 1 };
/** Maskable icons: everything must sit inside a centred circle of radius 40% (W3C manifest spec). */
const MASKABLE_SAFE_RADIUS = 0.4;

const args = process.argv.slice(2);
const logo = await loadLogo(
  args,
  "npm run brand:assets -- <path-to-logo.png> [--icon-box=left,top,width,height]",
);
const boxArg = args.find((a) => a.startsWith("--icon-box="));

const logoRgba = await readRgba(logo.bytes);
const box: Box = boxArg ? parseBox(boxArg.slice("--icon-box=".length)) : findLeadingBlock(logoRgba);
if (box.left + box.width > logo.width || box.top + box.height > logo.height) {
  fail(`--icon-box ${JSON.stringify(box)} lies outside the ${logo.width}×${logo.height} logo.`);
}

// The emblem, centred on a transparent square.
const side = Math.max(box.width, box.height);
const emblemSquare = await sharp(logo.bytes)
  .extract(box)
  .extend({
    top: Math.floor((side - box.height) / 2),
    bottom: Math.ceil((side - box.height) / 2),
    left: Math.floor((side - box.width) / 2),
    right: Math.ceil((side - box.width) / 2),
    background: TRANSPARENT,
  })
  .png()
  .toBuffer();

async function icon(size: number, contentRatio: number, background = TRANSPARENT): Promise<Buffer> {
  const inner = Math.round(size * contentRatio);
  const content = await sharp(emblemSquare)
    .resize(inner, inner, { fit: "contain", background: TRANSPARENT })
    .png()
    .toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background } })
    .composite([{ input: content, gravity: "centre" }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/** Furthest visible pixel from the centre, as a fraction of the image side. */
function maxRadiusRatio(image: Rgba): number {
  const cx = (image.width - 1) / 2;
  const cy = (image.height - 1) / 2;
  let max = 0;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if ((image.data[(y * image.width + x) * 4 + 3] ?? 0) > 0) {
        max = Math.max(max, Math.hypot(x - cx, y - cy));
      }
    }
  }
  return max / image.width;
}

// Largest emblem that keeps every visible pixel inside the maskable safe circle, with a 2% margin.
const emblemRadius = maxRadiusRatio(await readRgba(emblemSquare));
const maskableRatio = Math.min(0.8, (MASKABLE_SAFE_RADIUS * 0.98) / emblemRadius);

const flatLogo = (width: number): Promise<Buffer> =>
  sharp(logo.bytes)
    .resize({ width })
    .flatten({ background: "#ffffff" })
    .png({ compressionLevel: 9 })
    .toBuffer();

const ogLogoWidth = 760;
const ogImage = await sharp({
  create: { width: 1200, height: 630, channels: 4, background: WHITE },
})
  .composite([
    {
      input: await sharp(logo.bytes).resize({ width: ogLogoWidth }).png().toBuffer(),
      gravity: "centre",
    },
  ])
  .png({ compressionLevel: 9 })
  .toBuffer();

const icons = {
  "favicon.ico": await pngToIco([await icon(16, 1), await icon(32, 1), await icon(48, 1)]),
  "icons/icon-32.png": await icon(32, 1),
  "icons/icon-192.png": await icon(192, 0.9),
  "icons/icon-512.png": await icon(512, 0.9),
  "icons/icon-maskable-512.png": await icon(512, maskableRatio, WHITE),
  "apple-touch-icon.png": await icon(180, 0.8, WHITE),
};

// Verify the rendered result rather than trusting the arithmetic. The maskable icon's white background
// is opaque everywhere, so measure the same emblem rendered on transparent.
const maskableContentCheck = maxRadiusRatio(await readRgba(await icon(512, maskableRatio)));
if (maskableContentCheck > MASKABLE_SAFE_RADIUS) {
  fail(
    `maskable icon content reaches ${maskableContentCheck.toFixed(3)} of the side; must be ≤ ${MASKABLE_SAFE_RADIUS}.`,
  );
}

const apps = {
  web: path.join(REPO_ROOT, "apps", "web", "public"),
  admin: path.join(REPO_ROOT, "apps", "admin", "public"),
};
const written: string[] = [];

async function put(dir: string, name: string, data: Buffer): Promise<void> {
  const file = path.join(dir, name);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
  written.push(repoRelative(file));
}

for (const dir of Object.values(apps)) {
  // §18.1: the original file, byte for byte.
  await mkdir(path.join(dir, "brand"), { recursive: true });
  await copyFile(logo.file, path.join(dir, "brand", "logo.png"));
  written.push(repoRelative(path.join(dir, "brand", "logo.png")));
  for (const [name, data] of Object.entries(icons)) await put(dir, name, data);
}
await put(apps.web, "og-default.png", ogImage);
// Emails show it at 300 px wide; 2× for high-density screens. Hosted by the storefront.
await put(apps.web, "brand/logo-email.png", await flatLogo(600));
await put(
  path.join(REPO_ROOT, "apps", "api", "assets"),
  "brand/logo-invoice.png",
  await flatLogo(1200),
);

out(`Logo: ${repoRelative(logo.file)} (${logo.width}×${logo.height})`);
out(
  `Emblem box: left ${box.left}, top ${box.top}, ${box.width}×${box.height}${boxArg ? " (from --icon-box)" : " (detected)"}`,
);
out(
  `Maskable icon: emblem at ${(maskableRatio * 100).toFixed(1)}% of the side, max radius ${maskableContentCheck.toFixed(3)} ≤ ${MASKABLE_SAFE_RADIUS}`,
);
out("Wrote:");
for (const file of written) out(`  ${file}`);
