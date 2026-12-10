/**
 * Image pipeline (§5.9): accept only JPEG, PNG and WebP, identified by their bytes (never the file
 * name or Content-Type), at most 5 MB; then re-encode to responsive WebP and AVIF. Re-encoding
 * drops EXIF and every other kind of metadata, and applies the EXIF orientation first so photos
 * are not left sideways. Output files get random names.
 */
import { randomUUID } from "node:crypto";
import { fileTypeFromBuffer } from "file-type";
import sharp from "sharp";
import type { Sharp } from "sharp";
import { AppError } from "./errors.ts";
import type { ObjectStorage } from "./storage.ts";

export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
/** Refuses decompression bombs: a small file that expands to a huge bitmap. */
export const IMAGE_MAX_PIXELS = 40_000_000;
export const IMAGE_WIDTHS = [320, 640, 960, 1280, 1920] as const;
export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export type AcceptedImageType = (typeof ACCEPTED_IMAGE_TYPES)[number];
export type ImageFormat = "webp" | "avif";

const FORMATS: readonly ImageFormat[] = ["avif", "webp"];
const CONTENT_TYPES: Record<ImageFormat, string> = { webp: "image/webp", avif: "image/avif" };

export const unsupportedImage = () =>
  new AppError(415, "UNSUPPORTED_IMAGE", "Upload a JPEG, PNG or WebP image of at most 5 MB.");

function isAccepted(mime: string): mime is AcceptedImageType {
  return (ACCEPTED_IMAGE_TYPES as readonly string[]).includes(mime);
}

/** The image type from the file's magic bytes; throws for anything else or anything too big. */
export async function detectImageType(bytes: Uint8Array): Promise<AcceptedImageType> {
  if (bytes.byteLength === 0 || bytes.byteLength > IMAGE_MAX_BYTES) throw unsupportedImage();
  const type = await fileTypeFromBuffer(bytes);
  if (!type || !isAccepted(type.mime)) throw unsupportedImage();
  return type.mime;
}

/**
 * The widths rendered for an image of a given width: every standard width below it, plus the
 * image's own width (capped at the largest standard width). Never upscales.
 */
export function renditionWidths(originalWidth: number): number[] {
  const max = IMAGE_WIDTHS[IMAGE_WIDTHS.length - 1] ?? originalWidth;
  const top = Math.min(originalWidth, max);
  return [...IMAGE_WIDTHS.filter((width) => width < top), top];
}

export interface Rendition {
  width: number;
  format: ImageFormat;
  bytes: Buffer;
}

export interface ProcessedImage {
  /** Size of the largest rendition, after orientation. */
  width: number;
  height: number;
  renditions: Rendition[];
}

export async function processImage(bytes: Uint8Array): Promise<ProcessedImage> {
  await detectImageType(bytes);
  let source: Sharp;
  let width: number;
  let height: number;
  try {
    // failOn "error": truncated or corrupt files are rejected rather than half-decoded.
    source = sharp(bytes, { limitInputPixels: IMAGE_MAX_PIXELS, failOn: "error" }).autoOrient();
    const { info } = await source.clone().raw().toBuffer({ resolveWithObject: true });
    width = info.width;
    height = info.height;
  } catch {
    throw unsupportedImage();
  }

  const widths = renditionWidths(width);
  const renditions = await Promise.all(
    widths.flatMap((target) =>
      FORMATS.map(async (format): Promise<Rendition> => {
        const resized = source.clone().resize({ width: target, withoutEnlargement: true });
        const encoded =
          format === "webp"
            ? resized.webp({ quality: 80 })
            : resized.avif({ quality: 55, effort: 4 });
        return { width: target, format, bytes: await encoded.toBuffer() };
      }),
    ),
  );
  const top = widths[widths.length - 1] ?? width;
  return { width: top, height: Math.round((height * top) / width), renditions };
}

export interface StoredImage {
  /** Prefix shared by every rendition: `<folder>/<random uuid>`. */
  storageKey: string;
  width: number;
  height: number;
}

/** Processes an upload and writes its renditions as public objects under a random key. */
export async function storeImage(
  storage: ObjectStorage,
  folder: "products" | "posters",
  bytes: Uint8Array,
): Promise<StoredImage> {
  const processed = await processImage(bytes);
  const storageKey = `${folder}/${randomUUID()}`;
  await Promise.all(
    processed.renditions.map((rendition) =>
      storage.put(
        "public",
        renditionKey(storageKey, rendition.width, rendition.format),
        rendition.bytes,
        CONTENT_TYPES[rendition.format],
      ),
    ),
  );
  return { storageKey, width: processed.width, height: processed.height };
}

/** Removes every rendition of a stored image. */
export async function deleteImage(
  storage: ObjectStorage,
  image: { storageKey: string; width: number },
): Promise<void> {
  await Promise.all(
    renditionWidths(image.width).flatMap((width) =>
      FORMATS.map((format) =>
        storage.delete("public", renditionKey(image.storageKey, width, format)),
      ),
    ),
  );
}

export function renditionKey(storageKey: string, width: number, format: ImageFormat): string {
  return `${storageKey}/${String(width)}.${format}`;
}

export interface ImageSources {
  /** Fallback for browsers without srcset: the largest WebP. */
  src: string;
  width: number;
  height: number;
  /** "url 320w, url 640w, …" per format, for <picture><source type=…>. */
  srcset: Record<ImageFormat, string>;
}

export function imageSources(
  storage: Pick<ObjectStorage, "publicUrl">,
  image: { storageKey: string; width: number; height: number },
): ImageSources {
  const widths = renditionWidths(image.width);
  const srcsetFor = (format: ImageFormat) =>
    widths
      .map(
        (width) =>
          `${storage.publicUrl(renditionKey(image.storageKey, width, format))} ${String(width)}w`,
      )
      .join(", ");
  return {
    src: storage.publicUrl(renditionKey(image.storageKey, image.width, "webp")),
    width: image.width,
    height: image.height,
    srcset: { avif: srcsetFor("avif"), webp: srcsetFor("webp") },
  };
}

/**
 * Crops an upload to a poster format (§5.9) and stores it like any other image. The type is
 * checked by magic bytes before sharp ever decodes the file. "attention" keeps the most salient
 * region when the aspect ratio has to change.
 */
export async function storePosterImage(
  storage: ObjectStorage,
  bytes: Uint8Array,
  format: { width: number; height: number },
): Promise<StoredImage> {
  await detectImageType(bytes);
  let cropped: Buffer;
  try {
    cropped = await sharp(bytes, { limitInputPixels: IMAGE_MAX_PIXELS, failOn: "error" })
      .autoOrient()
      .resize({ width: format.width, height: format.height, fit: "cover", position: "attention" })
      .png()
      .toBuffer();
  } catch {
    throw unsupportedImage();
  }
  return storeImage(storage, "posters", cropped);
}
