/**
 * Object storage for media (§5.9, §13): local disk or an S3-compatible bucket, chosen by
 * STORAGE_DRIVER. Objects are public (served to browsers, immutable: keys are random and never
 * reused) or private (uploads waiting to be processed, never served).
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import type { StorageConfig } from "../config.ts";

export type Visibility = "public" | "private";

export interface ObjectStorage {
  put(visibility: Visibility, key: string, body: Uint8Array, contentType: string): Promise<void>;
  /** Throws StorageNotFoundError if there is no such object. */
  get(visibility: Visibility, key: string): Promise<Buffer>;
  /** Succeeds if the object is already gone. */
  delete(visibility: Visibility, key: string): Promise<void>;
  /** The browser-facing URL of a public object. */
  publicUrl(key: string): string;
}

export class StorageNotFoundError extends Error {
  constructor(key: string) {
    super(`No stored object at ${key}`);
    this.name = "StorageNotFoundError";
  }
}

/** Public objects never change, so browsers and CDNs may cache them for a year. */
export const PUBLIC_CACHE_CONTROL = "public, max-age=31536000, immutable";

/** One path segment: lower-case letters, digits, "_", "-", and dots between other characters. */
const SEGMENT = /^[a-z0-9][a-z0-9_.-]*$/;

/** Lower-case segments separated by "/": no "..", no hidden files, no leading or trailing "/". */
export function assertValidKey(key: string): void {
  const valid =
    key.length > 0 &&
    key.length <= 200 &&
    key
      .split("/")
      .every(
        (segment) => SEGMENT.test(segment) && !segment.includes("..") && !segment.endsWith("."),
      );
  if (!valid) throw new Error("Invalid storage key");
}

function publicUrlFor(baseUrl: string, key: string): string {
  assertValidKey(key);
  return `${baseUrl}/${key}`;
}

export function localStorage(options: { dir: string; publicBaseUrl: string }): ObjectStorage {
  const root = path.resolve(options.dir);
  const fileFor = (visibility: Visibility, key: string) => {
    assertValidKey(key);
    const base = path.join(root, visibility);
    const file = path.resolve(base, key);
    // Defence in depth: the key pattern already rules out escaping the directory.
    if (!file.startsWith(base + path.sep)) throw new Error("Invalid storage key");
    return file;
  };
  return {
    async put(visibility, key, body) {
      const file = fileFor(visibility, key);
      await mkdir(path.dirname(file), { recursive: true });
      // Write then rename, so a reader never sees a half-written file.
      const temp = `${file}.${randomUUID()}.tmp`;
      await writeFile(temp, body, { flag: "wx" });
      await rename(temp, file);
    },
    async get(visibility, key) {
      try {
        return await readFile(fileFor(visibility, key));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new StorageNotFoundError(key);
        throw error;
      }
    },
    async delete(visibility, key) {
      await rm(fileFor(visibility, key), { force: true });
    },
    publicUrl: (key) => publicUrlFor(options.publicBaseUrl, key),
  };
}

export function s3Storage(
  options: Extract<StorageConfig, { driver: "s3" }>,
  client: S3Client = new S3Client({
    endpoint: options.endpoint,
    region: options.region,
    forcePathStyle: options.forcePathStyle,
    credentials: { accessKeyId: options.accessKeyId, secretAccessKey: options.secretAccessKey },
    // Outbound timeouts (§15.1); the SDK retries failed requests (all of ours are idempotent).
    requestHandler: { connectionTimeout: 5_000, requestTimeout: 30_000 },
    maxAttempts: 3,
  }),
): ObjectStorage {
  const objectKey = (visibility: Visibility, key: string) => {
    assertValidKey(key);
    return `${visibility}/${key}`;
  };
  return {
    async put(visibility, key, body, contentType) {
      await client.send(
        new PutObjectCommand({
          Bucket: options.bucket,
          Key: objectKey(visibility, key),
          Body: body,
          ContentType: contentType,
          ...(visibility === "public" ? { CacheControl: PUBLIC_CACHE_CONTROL } : {}),
        }),
      );
    },
    async get(visibility, key) {
      try {
        const result = await client.send(
          new GetObjectCommand({ Bucket: options.bucket, Key: objectKey(visibility, key) }),
        );
        if (!result.Body) throw new StorageNotFoundError(key);
        return Buffer.from(await result.Body.transformToByteArray());
      } catch (error) {
        if (error instanceof NoSuchKey) throw new StorageNotFoundError(key);
        throw error;
      }
    },
    async delete(visibility, key) {
      await client.send(
        new DeleteObjectCommand({ Bucket: options.bucket, Key: objectKey(visibility, key) }),
      );
    },
    publicUrl: (key) => publicUrlFor(options.publicBaseUrl, key),
  };
}

export function createStorage(config: StorageConfig): ObjectStorage {
  return config.driver === "local" ? localStorage(config) : s3Storage(config);
}
