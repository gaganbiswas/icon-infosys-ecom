/**
 * Serves public media from the local storage driver (STORAGE_DRIVER=local). In production Nginx
 * can serve the same directory directly; with s3, media comes from MEDIA_BASE_URL and this is off.
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";
import { PUBLIC_CACHE_CONTROL } from "../lib/storage.ts";

export const MEDIA_PREFIX = "/media/";

export async function registerMedia(app: FastifyInstance, mediaDir: string): Promise<void> {
  const root = path.resolve(mediaDir, "public");
  await mkdir(root, { recursive: true });
  await app.register(fastifyStatic, {
    root,
    prefix: MEDIA_PREFIX,
    decorateReply: false,
    index: false,
    list: false,
    dotfiles: "deny",
    // Keys are random and never reused, so files never change (§9).
    cacheControl: false,
    etag: false,
    lastModified: false,
    setHeaders: (reply) => {
      reply.header("cache-control", PUBLIC_CACHE_CONTROL);
      // The storefront and admin are other origins: let them embed these images.
      reply.header("cross-origin-resource-policy", "cross-origin");
    },
  });
}
