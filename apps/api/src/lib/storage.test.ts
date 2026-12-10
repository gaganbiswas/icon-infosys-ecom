import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { StorageNotFoundError, assertValidKey, localStorage } from "./storage.ts";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function storage() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "icon-media-"));
  dirs.push(dir);
  return { dir, store: localStorage({ dir, publicBaseUrl: "http://localhost:4000/media" }) };
}

describe("storage keys", () => {
  it("accepts plain lower-case paths", () => {
    for (const key of ["products/0190ab/640.webp", "a", "posters/x_y-z/1920.avif"]) {
      expect(() => {
        assertValidKey(key);
      }).not.toThrow();
    }
  });

  it("rejects traversal, absolute paths and odd characters", () => {
    for (const key of [
      "../etc/passwd",
      "a/../../b",
      "/abs",
      "a//b",
      "a/",
      "A.webp",
      "a b",
      "a\\b",
      "a/.hidden",
      "a/b..webp",
      "",
      "x".repeat(201),
    ]) {
      expect(() => {
        assertValidKey(key);
      }, key).toThrow();
    }
  });
});

describe("localStorage", () => {
  it("round-trips objects and keeps public and private apart", async () => {
    const { dir, store } = await storage();
    await store.put("public", "products/abc/640.webp", Buffer.from("pub"), "image/webp");
    await store.put("private", "uploads/abc", Buffer.from("priv"), "image/png");
    expect((await store.get("public", "products/abc/640.webp")).toString()).toBe("pub");
    expect((await store.get("private", "uploads/abc")).toString()).toBe("priv");
    expect(existsSync(path.join(dir, "public", "uploads"))).toBe(false);
    expect(existsSync(path.join(dir, "private", "uploads", "abc"))).toBe(true);
    // No temporary files are left behind.
    expect(await readdir(path.join(dir, "public", "products", "abc"))).toEqual(["640.webp"]);
  });

  it("reports missing objects and deletes idempotently", async () => {
    const { store } = await storage();
    await expect(store.get("public", "nope")).rejects.toBeInstanceOf(StorageNotFoundError);
    await store.put("public", "x", Buffer.from("1"), "text/plain");
    await store.delete("public", "x");
    await store.delete("public", "x");
    await expect(store.get("public", "x")).rejects.toBeInstanceOf(StorageNotFoundError);
  });

  it("builds public URLs and refuses invalid keys", async () => {
    const { store } = await storage();
    expect(store.publicUrl("products/a/320.webp")).toBe(
      "http://localhost:4000/media/products/a/320.webp",
    );
    await expect(store.put("public", "../x", Buffer.from("1"), "text/plain")).rejects.toThrow();
  });
});
