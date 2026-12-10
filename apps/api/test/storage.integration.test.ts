/** Integration: the s3 driver against the dev stack's S3 mock (`npm run infra:up`). */
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { StorageNotFoundError, s3Storage } from "../src/lib/storage.ts";
import { integrationEnv } from "./integration-env.ts";

const { s3 } = integrationEnv();
const store = s3Storage({
  driver: "s3",
  ...s3,
  publicBaseUrl: `${s3.endpoint}/${s3.bucket}/public`,
});

describe("s3Storage", () => {
  it("round-trips public and private objects under separate prefixes", async () => {
    const key = `test/${randomUUID()}.webp`;
    await store.put("public", key, Buffer.from("public bytes"), "image/webp");
    await store.put("private", key, Buffer.from("private bytes"), "image/png");
    expect((await store.get("public", key)).toString()).toBe("public bytes");
    expect((await store.get("private", key)).toString()).toBe("private bytes");

    const res = await fetch(store.publicUrl(key));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(await res.text()).toBe("public bytes");

    await store.delete("public", key);
    await store.delete("private", key);
    await store.delete("private", key);
    await expect(store.get("public", key)).rejects.toBeInstanceOf(StorageNotFoundError);
  });
});
