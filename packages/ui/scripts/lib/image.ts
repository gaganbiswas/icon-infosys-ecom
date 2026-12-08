/**
 * Image I/O for the brand scripts. `sharp` decodes the PNG; `@vibrant/*` (the node-vibrant project's
 * core packages) extracts swatches. We plug sharp into Vibrant instead of using the `node-vibrant`
 * meta-package because its Node image loader depends on `jimp`, which pulls in a vulnerable `file-type`.
 */
import { BasicPipeline, Vibrant } from "@vibrant/core";
import { DefaultGenerator } from "@vibrant/generator-default";
import { ImageBase } from "@vibrant/image";
import type { ImageData, ImageSource } from "@vibrant/image";
import { MMCQ } from "@vibrant/quantizer-mmcq";
import sharp from "sharp";
import type { Swatch } from "./palette.ts";

export interface Rgba {
  data: Buffer;
  width: number;
  height: number;
}

export async function readRgba(source: string | Buffer): Promise<Rgba> {
  const { data, info } = await sharp(source)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Exact colours of fully opaque pixels, most frequent first, ignoring colours under `minShare` of the
 * opaque area (anti-aliasing noise).
 */
export function opaqueColourHistogram(image: Rgba, minShare = 0.001): string[] {
  const counts = new Map<string, number>();
  let opaque = 0;
  for (let i = 0; i < image.data.length; i += 4) {
    if (image.data[i + 3] !== 255) continue;
    opaque++;
    const hex = toHex(image.data[i] ?? 0, image.data[i + 1] ?? 0, image.data[i + 2] ?? 0);
    counts.set(hex, (counts.get(hex) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count / opaque >= minShare)
    .sort((a, b) => b[1] - a[1])
    .map(([hex]) => hex);
}

/** Vibrant image adapter backed by sharp. Works at full resolution, so resizing is never needed. */
class SharpImage extends ImageBase {
  private imageData: ImageData | undefined;

  async load(source: ImageSource): Promise<SharpImage> {
    if (typeof source !== "string" && !Buffer.isBuffer(source)) {
      throw new TypeError("SharpImage loads a file path or Buffer only.");
    }
    const { data, width, height } = await readRgba(source);
    this.imageData = { data, width, height };
    return this;
  }

  private current(): ImageData {
    if (!this.imageData) throw new Error("Image not loaded.");
    return this.imageData;
  }

  clear(): void {
    this.imageData = undefined;
  }

  update(imageData: ImageData): void {
    this.imageData = imageData;
  }

  getWidth(): number {
    return this.current().width;
  }

  getHeight(): number {
    return this.current().height;
  }

  resize(): void {
    throw new Error("SharpImage does not resize; run Vibrant with quality: 1.");
  }

  getPixelCount(): number {
    return this.getWidth() * this.getHeight();
  }

  getImageData(): ImageData {
    return this.current();
  }

  remove(): void {
    this.clear();
  }
}

// Same filter node-vibrant registers by default: skip mostly transparent and pure-white pixels.
const pipeline = new BasicPipeline().filter
  .register("default", (r, g, b, a) => a >= 125 && !(r > 250 && g > 250 && b > 250))
  .quantizer.register("mmcq", MMCQ)
  .generator.register("default", DefaultGenerator);
Vibrant.use(pipeline);

export interface NamedSwatch extends Swatch {
  name: string;
}

/** §18.2 step 1: Vibrant, Muted and Dark/Light swatches with their population counts. */
export async function extractSwatches(source: string | Buffer): Promise<NamedSwatch[]> {
  const palette = await new Vibrant(source, {
    ImageClass: SharpImage,
    quality: 1,
    colorCount: 64,
    filters: ["default"],
    quantizer: "mmcq",
    generators: ["default"],
  }).getPalette();
  return Object.entries(palette).flatMap(([name, swatch]) =>
    swatch ? [{ name, hex: swatch.hex.toLowerCase(), population: swatch.population }] : [],
  );
}
