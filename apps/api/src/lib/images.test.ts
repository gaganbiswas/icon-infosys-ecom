import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  IMAGE_MAX_BYTES,
  detectImageType,
  deleteImage,
  imageSources,
  processImage,
  renditionWidths,
  storeImage,
} from "./images.ts";
import { StorageNotFoundError } from "./storage.ts";
import type { ObjectStorage } from "./storage.ts";

const solid = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 80, b: 20 } } });

function memoryStorage(): ObjectStorage & {
  objects: Map<string, { bytes: Uint8Array; type: string }>;
} {
  const objects = new Map<string, { bytes: Uint8Array; type: string }>();
  return {
    objects,
    put: (visibility, key, bytes, type) => {
      objects.set(`${visibility}:${key}`, { bytes, type });
      return Promise.resolve();
    },
    get: (visibility, key) => {
      const object = objects.get(`${visibility}:${key}`);
      return object
        ? Promise.resolve(Buffer.from(object.bytes))
        : Promise.reject(new StorageNotFoundError(key));
    },
    delete: (visibility, key) => {
      objects.delete(`${visibility}:${key}`);
      return Promise.resolve();
    },
    publicUrl: (key) => `https://media.example.com/${key}`,
  };
}

describe("detectImageType", () => {
  it("identifies JPEG, PNG and WebP by their bytes", async () => {
    expect(await detectImageType(await solid(10, 10).jpeg().toBuffer())).toBe("image/jpeg");
    expect(await detectImageType(await solid(10, 10).png().toBuffer())).toBe("image/png");
    expect(await detectImageType(await solid(10, 10).webp().toBuffer())).toBe("image/webp");
  });

  it("rejects other formats, non-images, empty and oversized files", async () => {
    const rejects = async (bytes: Uint8Array) => {
      await expect(detectImageType(bytes)).rejects.toMatchObject({
        statusCode: 415,
        code: "UNSUPPORTED_IMAGE",
      });
    };
    await rejects(await solid(10, 10).gif().toBuffer());
    await rejects(await solid(10, 10).avif().toBuffer());
    await rejects(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"));
    await rejects(Buffer.from("%PDF-1.7 pretending to be photo.jpg"));
    await rejects(new Uint8Array(0));
    const png = await solid(10, 10).png().toBuffer();
    await rejects(Buffer.concat([png, Buffer.alloc(IMAGE_MAX_BYTES)]));
  });
});

describe("renditionWidths", () => {
  it("never upscales and always includes the image's own width", () => {
    expect(renditionWidths(200)).toEqual([200]);
    expect(renditionWidths(640)).toEqual([320, 640]);
    expect(renditionWidths(1000)).toEqual([320, 640, 960, 1000]);
    expect(renditionWidths(4000)).toEqual([320, 640, 960, 1280, 1920]);
  });
});

describe("processImage", () => {
  it("renders WebP and AVIF at each width, keeping the aspect ratio", async () => {
    const result = await processImage(await solid(1000, 500).png().toBuffer());
    expect(result).toMatchObject({ width: 1000, height: 500 });
    expect(result.renditions.map((r) => `${String(r.width)}.${r.format}`).sort()).toEqual(
      ["320", "640", "960", "1000"].flatMap((w) => [`${w}.avif`, `${w}.webp`]).sort(),
    );
    for (const rendition of result.renditions) {
      const meta = await sharp(rendition.bytes).metadata();
      expect(meta.format).toBe(rendition.format === "webp" ? "webp" : "heif");
      expect(meta.width).toBe(rendition.width);
      expect(meta.height).toBe(rendition.width / 2);
    }
  });

  it("applies EXIF orientation, then strips EXIF and other metadata", async () => {
    // 600×300 stored, orientation 6 = rotate 90°: displays as 300×600.
    const photo = await solid(600, 300)
      .jpeg()
      .withMetadata({ orientation: 6 })
      .withExifMerge({ IFD0: { Artist: "Secret Name", Copyright: "GPS here" } })
      .toBuffer();
    expect((await sharp(photo).metadata()).exif).toBeDefined();
    const result = await processImage(photo);
    expect(result).toMatchObject({ width: 300, height: 600 });
    for (const rendition of result.renditions) {
      const meta = await sharp(rendition.bytes).metadata();
      expect(meta.exif).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
      expect(meta.orientation ?? 1).toBe(1);
      expect(rendition.bytes.includes("Secret Name")).toBe(false);
    }
  });

  it("rejects corrupt files and decompression bombs", async () => {
    const png = await solid(100, 100).png().toBuffer();
    await expect(processImage(png.subarray(0, 60))).rejects.toMatchObject({ statusCode: 415 });
    // Tiny on disk, 50 megapixels decoded.
    const bomb = await sharp({
      create: { width: 10_000, height: 5_000, channels: 3, background: "#000000" },
    })
      .png({ compressionLevel: 9 })
      .toBuffer();
    expect(bomb.byteLength).toBeLessThan(IMAGE_MAX_BYTES);
    await expect(processImage(bomb)).rejects.toMatchObject({ statusCode: 415 });
  });
});

describe("storeImage / imageSources / deleteImage", () => {
  it("writes public renditions under a random key and builds srcsets for them", async () => {
    const storage = memoryStorage();
    const a = await storeImage(storage, "products", await solid(700, 700).jpeg().toBuffer());
    const b = await storeImage(storage, "products", await solid(700, 700).jpeg().toBuffer());
    expect(a.storageKey).toMatch(/^products\/[0-9a-f-]{36}$/);
    expect(a.storageKey).not.toBe(b.storageKey);
    expect([...storage.objects.keys()].filter((k) => k.includes(a.storageKey)).sort()).toEqual(
      ["320", "640", "700"]
        .flatMap((w) => [`public:${a.storageKey}/${w}.avif`, `public:${a.storageKey}/${w}.webp`])
        .sort(),
    );
    expect(storage.objects.get(`public:${a.storageKey}/700.avif`)?.type).toBe("image/avif");

    const sources = imageSources(storage, a);
    expect(sources.src).toBe(`https://media.example.com/${a.storageKey}/700.webp`);
    expect(sources.srcset.webp).toBe(
      ["320", "640", "700"]
        .map((w) => `https://media.example.com/${a.storageKey}/${w}.webp ${w}w`)
        .join(", "),
    );

    await deleteImage(storage, a);
    expect([...storage.objects.keys()].some((k) => k.includes(a.storageKey))).toBe(false);
    expect([...storage.objects.keys()].some((k) => k.includes(b.storageKey))).toBe(true);
  });
});
