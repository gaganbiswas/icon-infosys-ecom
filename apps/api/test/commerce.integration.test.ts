/**
 * Integration: carts, wishlists, posters and reviews (CLAUDE.md §5.3, §5.5, §5.9, §15.2, §15.3)
 * against the real *_test database and the test Redis database.
 */
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  MAX_CART_LINES,
  MAX_WISHLIST_ITEMS,
  cartResponseSchema,
  wishlistResponseSchema,
} from "@icon/shared/cart";
import type { CartResponse, WishlistResponse } from "@icon/shared/cart";
import { reviewPageSchema } from "@icon/shared/catalog";
import { posterListResponseSchema } from "@icon/shared/content";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ErrorBody } from "../src/lib/errors.ts";
import { hashPassword } from "../src/lib/password.ts";
import { createCartRepo } from "../src/modules/cart/repo.ts";
import { Browser, startAuthApp } from "./auth-harness.ts";
import type { AuthHarness } from "./auth-harness.ts";
import { createCatalogFixture } from "./catalog-fixtures.ts";
import type { CatalogFixture } from "./catalog-fixtures.ts";
import { connectTestDatabases, resetDatabase } from "./db.ts";
import type { TestDatabases } from "./db.ts";
import { integrationEnv } from "./integration-env.ts";

const env = integrationEnv();
let dbs: TestDatabases;
let h: AuthHarness;
let mediaDir: string;
let f: CatalogFixture;
let passwordHash: string;
const PASSWORD = "correct horse battery";

beforeAll(async () => {
  dbs = connectTestDatabases(env);
  mediaDir = await mkdtemp(path.join(tmpdir(), "icon-media-"));
  h = await startAuthApp(env, {
    env: { MEDIA_DIR: mediaDir, INTERNAL_API_TOKEN: INTERNAL_TOKEN },
  });
  passwordHash = await hashPassword(PASSWORD);
});

afterAll(async () => {
  await h.app.close();
  await dbs.disconnect();
  await rm(mediaDir, { recursive: true, force: true });
});

beforeEach(async () => {
  await resetDatabase(dbs.migrator);
  await h.cache.flushdb();
  f = await createCatalogFixture(dbs.app);
});

const errorCode = (res: LightMyRequestResponse) => res.json<ErrorBody>().error.code;
const cartOf = (res: LightMyRequestResponse): CartResponse => {
  expect(res.statusCode).toBe(200);
  return cartResponseSchema.parse(res.json());
};
const wishlistOf = (res: LightMyRequestResponse): WishlistResponse => {
  expect(res.statusCode).toBe(200);
  return wishlistResponseSchema.parse(res.json());
};
const quantities = (cart: CartResponse) =>
  Object.fromEntries(cart.items.map((line) => [line.sku, line.quantity]));

const add = (browser: Browser, variantId: string, quantity = 1) =>
  browser.post("/v1/cart/items", { payload: { variantId, quantity } });
const setQuantity = (browser: Browser, variantId: string, quantity: number) =>
  browser.put(`/v1/cart/items/${variantId}`, { payload: { quantity } });

let users = 0;
async function createUser(name = "Anne-Marie O'Brien"): Promise<{ id: string; email: string }> {
  users += 1;
  const email = `customer${String(users)}@example.com`;
  const user = await dbs.app.user.create({
    data: {
      email,
      phone: `+4479111${String(10_000 + users)}`,
      fullName: name,
      passwordHash,
      emailVerifiedAt: new Date(),
    },
    select: { id: true },
  });
  return { id: user.id, email };
}

async function signIn(browser: Browser, email: string): Promise<void> {
  const res = await browser.post("/v1/auth/login", { payload: { email, password: PASSWORD } });
  expect(res.statusCode).toBe(200);
}

async function signedInBrowser(): Promise<{ browser: Browser; userId: string }> {
  const user = await createUser();
  const browser = new Browser(h.app);
  await signIn(browser, user.email);
  return { browser, userId: user.id };
}

const INTERNAL_TOKEN = "storefront-server-shared-secret-0123456789";

describe("storefront server token", () => {
  const categories = (headers: Record<string, string> = {}) =>
    h.app.inject({ method: "GET", url: "/v1/catalog/categories", headers });

  it("exempts the storefront's server from the per-IP limit, and nobody else", async () => {
    const counted = await categories();
    expect(counted.statusCode).toBe(200);
    expect(counted.headers["x-ratelimit-limit"]).toBeDefined();

    const wrong = await categories({ "x-internal-token": `${INTERNAL_TOKEN}x` });
    expect(wrong.headers["x-ratelimit-limit"]).toBeDefined();

    const internal = await categories({ "x-internal-token": INTERNAL_TOKEN });
    expect(internal.statusCode).toBe(200);
    expect(internal.headers["x-ratelimit-limit"]).toBeUndefined();
  });
});

describe("guest cart", () => {
  it("starts empty without creating a cart or a cookie", async () => {
    const browser = new Browser(h.app);
    const res = await browser.get("/v1/cart");
    expect(cartOf(res)).toEqual({
      items: [],
      itemCount: 0,
      subtotal: { amountMinor: 0, currency: "INR" },
      notices: [],
    });
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(browser.cookies.has("__Host-cart")).toBe(false);
    expect(await dbs.app.cart.count()).toBe(0);
  });

  it("creates a cart on first add, linked by an HttpOnly cookie", async () => {
    const browser = new Browser(h.app);
    const res = await add(browser, f.variants.mouse, 2);
    const cart = cartOf(res);
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0]).toMatchObject({
      sku: "ACME-MOUSE",
      productName: "Acme Wireless Mouse",
      unitPrice: { amountMinor: 2_999, currency: "INR" },
      quantity: 2,
      maxQuantity: 20,
      lineTotal: { amountMinor: 5_998 },
      status: "AVAILABLE",
    });
    expect(cart).toMatchObject({ itemCount: 2, subtotal: { amountMinor: 5_998 } });
    const cookie = String(res.headers["set-cookie"]);
    expect(cookie).toMatch(
      /__Host-cart=[^;]+; Max-Age=2592000; Path=\/; HttpOnly; Secure; SameSite=Lax/,
    );
    // Stored hashed: the token in the cookie is not in the database.
    const stored = await dbs.app.cart.findFirstOrThrow();
    expect(stored.userId).toBeNull();
    expect(stored.guestTokenHash).toHaveLength(32);
    expect(cartOf(await browser.get("/v1/cart")).itemCount).toBe(2);
  });

  it("needs a CSRF token for changes", async () => {
    const res = await new Browser(h.app).post("/v1/cart/items", {
      payload: { variantId: f.variants.mouse, quantity: 1 },
      csrf: false,
    });
    expect(res.statusCode).toBe(403);
  });

  it("never accepts prices or totals from the client", async () => {
    const res = await new Browser(h.app).post("/v1/cart/items", {
      payload: { variantId: f.variants.mouse, quantity: 1, priceMinor: 1 },
    });
    expect(res.statusCode).toBe(400);
    expect(errorCode(res)).toBe("VALIDATION_ERROR");
  });

  it.each([
    ["quantity 0", { quantity: 0 }],
    ["quantity 21", { quantity: 21 }],
    ["fractional quantity", { quantity: 1.5 }],
    ["text quantity", { quantity: "2" }],
    ["malformed variant", { variantId: "abc" }],
  ])("refuses %s", async (_name, overrides) => {
    const res = await new Browser(h.app).post("/v1/cart/items", {
      payload: { variantId: f.variants.mouse, quantity: 1, ...overrides },
    });
    expect(res.statusCode).toBe(400);
  });

  it("adds to an existing line and caps it at the stock, saying so", async () => {
    const browser = new Browser(h.app);
    await add(browser, f.variants.blade);
    const cart = cartOf(await add(browser, f.variants.blade, 5));
    expect(quantities(cart)).toEqual({ "ZEN-BLD-16": 2 });
    expect(cart.notices).toEqual([
      {
        code: "QUANTITY_CAPPED",
        message: "You can buy up to 2 of this item, so your basket has 2.",
        variantId: f.variants.blade,
      },
    ]);
    // Notices are shown once: the next read has none.
    expect(cartOf(await browser.get("/v1/cart")).notices).toEqual([]);
  });

  it("caps at the per-order maximum", async () => {
    await dbs.app.productVariant.update({
      where: { id: f.variants.mouse },
      data: { maxPerOrder: 3 },
    });
    const browser = new Browser(h.app);
    expect(quantities(cartOf(await add(browser, f.variants.mouse, 10)))).toEqual({
      "ACME-MOUSE": 3,
    });
  });

  it("refuses out-of-stock and unavailable items", async () => {
    const browser = new Browser(h.app);
    const out = await add(browser, f.variants.rugged);
    expect(out.statusCode).toBe(409);
    expect(errorCode(out)).toBe("OUT_OF_STOCK");
    for (const variantId of [
      f.variants.draft,
      f.variants.hidden,
      f.variants.unsellable,
      randomUUID(),
    ]) {
      const res = await add(browser, variantId);
      expect(res.statusCode).toBe(404);
      expect(errorCode(res)).toBe("PRODUCT_UNAVAILABLE");
    }
    expect(await dbs.app.cart.count()).toBe(0);
  });

  it("sets and removes lines", async () => {
    const browser = new Browser(h.app);
    await add(browser, f.variants.mouse);
    await add(browser, f.variants.course);
    expect(quantities(cartOf(await setQuantity(browser, f.variants.mouse, 4)))).toEqual({
      "ACME-MOUSE": 4,
      "CPP-PRIMER": 1,
    });
    const capped = cartOf(
      await setQuantity(browser, f.variants.blade, 1).then(async (res) => {
        expect(res.statusCode).toBe(404);
        return setQuantity(browser, f.variants.course, 20);
      }),
    );
    expect(quantities(capped)).toEqual({ "ACME-MOUSE": 4, "CPP-PRIMER": 20 });
    const removed = cartOf(await browser.delete(`/v1/cart/items/${f.variants.mouse}`));
    expect(quantities(removed)).toEqual({ "CPP-PRIMER": 20 });
    const again = await browser.delete(`/v1/cart/items/${f.variants.mouse}`);
    expect(again.statusCode).toBe(404);
  });

  it("recomputes prices and flags lines that can no longer be bought (§15.3)", async () => {
    const browser = new Browser(h.app);
    await add(browser, f.variants.mouse, 2);
    await add(browser, f.variants.swift16, 5);
    await add(browser, f.variants.blade, 2);
    await dbs.app.productVariant.update({
      where: { id: f.variants.mouse },
      data: { priceMinor: 1_999 },
    });
    await dbs.app.productVariant.update({ where: { id: f.variants.swift16 }, data: { stock: 3 } });
    await dbs.app.product.update({
      where: { id: f.products.blade.id },
      data: { status: "ARCHIVED" },
    });
    const cart = cartOf(await browser.get("/v1/cart"));
    const bySku = Object.fromEntries(cart.items.map((line) => [line.sku, line]));
    expect(bySku["ACME-MOUSE"]).toMatchObject({
      unitPrice: { amountMinor: 1_999 },
      status: "AVAILABLE",
    });
    expect(bySku["ACME-SW14-16"]).toMatchObject({ quantity: 5, maxQuantity: 3, status: "LIMITED" });
    expect(bySku["ZEN-BLD-16"]).toMatchObject({ maxQuantity: 0, status: "UNAVAILABLE" });
    // Unavailable lines are left out; limited lines count only what can be bought.
    expect(cart.itemCount).toBe(2 + 3);
    expect(cart.subtotal.amountMinor).toBe(2 * 1_999 + 3 * 79_900);
    // Out of stock now: the quantity cannot be changed, only removed.
    await dbs.app.productVariant.update({ where: { id: f.variants.swift16 }, data: { stock: 0 } });
    const set = await setQuantity(browser, f.variants.swift16, 1);
    expect(errorCode(set)).toBe("OUT_OF_STOCK");
    expect((await browser.delete(`/v1/cart/items/${f.variants.swift16}`)).statusCode).toBe(200);
  });

  it("holds at most MAX_CART_LINES different items", async () => {
    const product = await dbs.app.product.create({
      data: {
        slug: "cables",
        name: "Cable",
        categoryId: f.categories.accessories,
        taxClassId: f.taxClassId,
        type: "PHYSICAL",
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
    await dbs.app.productVariant.createMany({
      data: Array.from({ length: MAX_CART_LINES + 1 }, (_, i) => ({
        productId: product.id,
        sku: `CABLE-${String(i)}`,
        name: `Cable ${String(i)}`,
        priceMinor: 100,
        stock: 5,
      })),
    });
    const variants = await dbs.app.productVariant.findMany({
      where: { productId: product.id },
      orderBy: { sku: "asc" },
    });
    const browser = new Browser(h.app);
    await add(browser, variants[0]?.id ?? "");
    const cart = await dbs.app.cart.findFirstOrThrow();
    await dbs.app.cartItem.createMany({
      data: variants
        .slice(1, MAX_CART_LINES)
        .map((v) => ({ cartId: cart.id, variantId: v.id, quantity: 1 })),
    });
    const full = await add(browser, variants[MAX_CART_LINES]?.id ?? "");
    expect(full.statusCode).toBe(409);
    expect(errorCode(full)).toBe("CART_FULL");
    // Adding more of a line already in the cart still works.
    expect((await add(browser, variants[0]?.id ?? "")).statusCode).toBe(200);
  });

  it("ignores a tampered or expired cart cookie", async () => {
    const browser = new Browser(h.app);
    await add(browser, f.variants.mouse);
    const genuine = browser.cookies.get("__Host-cart") ?? "";
    browser.cookies.set("__Host-cart", `${genuine.slice(0, -2)}xx`);
    expect(cartOf(await browser.get("/v1/cart")).items).toEqual([]);

    browser.cookies.set("__Host-cart", genuine);
    await dbs.app.cart.updateMany({ data: { expiresAt: new Date(Date.now() - 1_000) } });
    const res = await browser.get("/v1/cart");
    expect(cartOf(res).items).toEqual([]);
    expect(browser.cookies.has("__Host-cart")).toBe(false);
  });

  it("never lets parallel adds exceed the stock (§15.2)", async () => {
    const browser = new Browser(h.app);
    await add(browser, f.variants.mouse);
    await dbs.app.productVariant.update({ where: { id: f.variants.blade }, data: { stock: 3 } });
    const results = await Promise.all(
      Array.from({ length: 10 }, () => add(browser, f.variants.blade)),
    );
    expect(results.every((res) => res.statusCode === 200)).toBe(true);
    const line = await dbs.app.cartItem.findFirstOrThrow({
      where: { variantId: f.variants.blade },
    });
    expect(line.quantity).toBe(3);
  });
});

describe("guest cart expiry", () => {
  it("purges expired guest carts only, never customers' carts", async () => {
    const guest = new Browser(h.app);
    await add(guest, f.variants.mouse);
    const fresh = new Browser(h.app);
    await add(fresh, f.variants.mouse);
    const { browser } = await signedInBrowser();
    await add(browser, f.variants.mouse);
    const [expired] = await dbs.app.cart.findMany({
      where: { userId: null },
      orderBy: { createdAt: "asc" },
    });
    await dbs.app.cart.update({
      where: { id: expired?.id ?? "" },
      data: { expiresAt: new Date(Date.now() - 1) },
    });
    const deleted = await createCartRepo(dbs.app).deleteExpiredGuests(new Date());
    expect(deleted).toBe(1);
    expect(await dbs.app.cart.count()).toBe(2);
    expect(await dbs.app.cartItem.count()).toBe(2);
  });
});

describe("signed-in cart", () => {
  it("keeps the cart with the account, across sessions", async () => {
    const user = await createUser();
    const first = new Browser(h.app);
    await signIn(first, user.email);
    await add(first, f.variants.mouse, 2);
    expect(first.cookies.has("__Host-cart")).toBe(false);
    const second = new Browser(h.app);
    await signIn(second, user.email);
    expect(quantities(cartOf(await second.get("/v1/cart")))).toEqual({ "ACME-MOUSE": 2 });
    const stored = await dbs.app.cart.findFirstOrThrow();
    expect(stored).toMatchObject({ userId: user.id, guestTokenHash: null });
  });

  it("shows each customer only their own cart (§7)", async () => {
    const a = await signedInBrowser();
    const b = await signedInBrowser();
    await add(a.browser, f.variants.mouse);
    expect(cartOf(await b.browser.get("/v1/cart")).items).toEqual([]);
    const res = await b.browser.delete(`/v1/cart/items/${f.variants.mouse}`);
    expect(res.statusCode).toBe(404);
    expect(quantities(cartOf(await a.browser.get("/v1/cart")))).toEqual({ "ACME-MOUSE": 1 });
  });

  it("merges the guest cart on sign-in: adds, caps and drops with notices (§15.3)", async () => {
    const user = await createUser();
    const before = new Browser(h.app);
    await signIn(before, user.email);
    await add(before, f.variants.blade, 1);
    await add(before, f.variants.course, 3);

    const browser = new Browser(h.app);
    await add(browser, f.variants.blade, 2);
    await add(browser, f.variants.mouse, 4);
    await add(browser, f.variants.swift16, 1);
    await dbs.app.product.update({
      where: { id: f.products.swift.id },
      data: { status: "ARCHIVED" },
    });
    await signIn(browser, user.email);

    const merged = cartOf(await browser.get("/v1/cart"));
    expect(quantities(merged)).toEqual({ "ZEN-BLD-16": 2, "CPP-PRIMER": 3, "ACME-MOUSE": 4 });
    expect(merged.notices.map((n) => [n.code, n.message])).toEqual([
      ["MERGED", "We added the items you chose before signing in to your basket."],
      [
        "MERGED_QUANTITY_CAPPED",
        "You can buy up to 2 of Zenith Blade Gaming Laptop, so we adjusted the quantity.",
      ],
      ["MERGED_ITEM_DROPPED", "Acme Swift 14 Laptop is no longer available, so we removed it."],
    ]);
    expect(browser.cookies.has("__Host-cart")).toBe(false);
    expect(await dbs.app.cart.count()).toBe(1);
    expect(cartOf(await browser.get("/v1/cart")).notices).toEqual([]);
  });

  it("merges once when several requests arrive together after sign-in (§15.2)", async () => {
    const user = await createUser();
    const browser = new Browser(h.app);
    await add(browser, f.variants.mouse, 3);
    const guestCookie = browser.cookies.get("__Host-cart") ?? "";
    await signIn(browser, user.email);
    const requests = Array.from({ length: 8 }, () => {
      const tab = new Browser(h.app);
      for (const [name, value] of browser.cookies) tab.cookies.set(name, value);
      tab.cookies.set("__Host-cart", guestCookie);
      return tab.get("/v1/cart");
    });
    const results = await Promise.all(requests);
    expect(results.every((res) => res.statusCode === 200)).toBe(true);
    const line = await dbs.app.cartItem.findFirstOrThrow({
      where: { variantId: f.variants.mouse },
    });
    expect(line.quantity).toBe(3);
    expect(await dbs.app.cart.count()).toBe(1);
  });

  it("treats an expired session as a guest", async () => {
    const { browser } = await signedInBrowser();
    await h.cache.flushdb();
    const res = await add(browser, f.variants.mouse);
    expect(res.statusCode).toBe(200);
    const carts = await dbs.app.cart.findMany();
    expect(carts.map((c) => c.userId)).toEqual([null]);
  });
});

describe("cart without Redis (§15.4)", () => {
  it("serves guests, and refuses signed-in customers rather than guessing", async () => {
    const down = await startAuthApp(env, {
      redisUrl: "redis://:x@127.0.0.1:1/5",
      waitForRedis: false,
      env: { MEDIA_DIR: mediaDir },
    });
    try {
      const guest = new Browser(down.app);
      expect(cartOf(await add(guest, f.variants.mouse)).itemCount).toBe(1);
      const customer = new Browser(down.app);
      customer.cookies.set("__Host-sid", down.app.signCookie("a-session-token"));
      const res = await customer.get("/v1/cart");
      expect(res.statusCode).toBe(503);
    } finally {
      await down.app.close();
      down.cache.disconnect();
    }
  });
});

describe("wishlist", () => {
  it("needs a signed-in customer", async () => {
    const browser = new Browser(h.app);
    expect((await browser.get("/v1/wishlist")).statusCode).toBe(401);
    const res = await browser.put(`/v1/wishlist/items/${f.variants.mouse}`, { payload: {} });
    expect(res.statusCode).toBe(401);
  });

  it("adds, updates and removes items, newest first", async () => {
    const { browser } = await signedInBrowser();
    await browser.put(`/v1/wishlist/items/${f.variants.mouse}`, { payload: {} });
    const list = wishlistOf(
      await browser.put(`/v1/wishlist/items/${f.variants.rugged}`, {
        payload: { notifyWhenInStock: true },
      }),
    );
    expect(list.items.map((i) => [i.productName, i.inStock, i.notifyWhenInStock])).toEqual([
      ["Acme Rugged Laptop", false, true],
      ["Acme Wireless Mouse", true, false],
    ]);
    expect(list.items[1]).toMatchObject({ price: { amountMinor: 2_999 }, available: true });
    const updated = wishlistOf(
      await browser.put(`/v1/wishlist/items/${f.variants.mouse}`, {
        payload: { notifyWhenInStock: true },
      }),
    );
    expect(updated.items).toHaveLength(2);
    const removed = wishlistOf(await browser.delete(`/v1/wishlist/items/${f.variants.mouse}`));
    expect(removed.items.map((i) => i.productName)).toEqual(["Acme Rugged Laptop"]);
    expect((await browser.delete(`/v1/wishlist/items/${f.variants.mouse}`)).statusCode).toBe(404);
  });

  it("re-arms the back-in-stock alert when asked again", async () => {
    const { browser, userId } = await signedInBrowser();
    await browser.put(`/v1/wishlist/items/${f.variants.rugged}`, {
      payload: { notifyWhenInStock: true },
    });
    await dbs.app.wishlistItem.updateMany({
      data: { notifiedAt: new Date(), notifyWhenInStock: false },
    });
    await browser.put(`/v1/wishlist/items/${f.variants.rugged}`, {
      payload: { notifyWhenInStock: true },
    });
    const item = await dbs.app.wishlistItem.findFirstOrThrow({ where: { userId } });
    expect(item).toMatchObject({ notifyWhenInStock: true, notifiedAt: null });
  });

  it("refuses products that are not for sale, and keeps listing ones that stop being sold", async () => {
    const { browser } = await signedInBrowser();
    for (const variantId of [f.variants.draft, f.variants.hidden, randomUUID()]) {
      const res = await browser.put(`/v1/wishlist/items/${variantId}`, { payload: {} });
      expect(res.statusCode).toBe(404);
    }
    await browser.put(`/v1/wishlist/items/${f.variants.mouse}`, { payload: {} });
    await dbs.app.product.update({
      where: { id: f.products.mouse.id },
      data: { status: "ARCHIVED" },
    });
    const list = wishlistOf(await browser.get("/v1/wishlist"));
    expect(list.items[0]).toMatchObject({ available: false, inStock: false });
  });

  it("keeps lists private (§7)", async () => {
    const a = await signedInBrowser();
    const b = await signedInBrowser();
    await a.browser.put(`/v1/wishlist/items/${f.variants.mouse}`, { payload: {} });
    expect(wishlistOf(await b.browser.get("/v1/wishlist")).items).toEqual([]);
    expect((await b.browser.delete(`/v1/wishlist/items/${f.variants.mouse}`)).statusCode).toBe(404);
    expect(wishlistOf(await a.browser.get("/v1/wishlist")).items).toHaveLength(1);
  });

  it("holds at most MAX_WISHLIST_ITEMS, even when adds race (§15.2)", async () => {
    const { browser, userId } = await signedInBrowser();
    const product = await dbs.app.product.create({
      data: {
        slug: "stickers",
        name: "Sticker",
        categoryId: f.categories.accessories,
        taxClassId: f.taxClassId,
        type: "PHYSICAL",
        status: "PUBLISHED",
        publishedAt: new Date(),
      },
    });
    await dbs.app.productVariant.createMany({
      data: Array.from({ length: MAX_WISHLIST_ITEMS + 5 }, (_, i) => ({
        productId: product.id,
        sku: `STICKER-${String(i)}`,
        name: `Sticker ${String(i)}`,
        priceMinor: 100,
        stock: 1,
      })),
    });
    const variants = await dbs.app.productVariant.findMany({ where: { productId: product.id } });
    await dbs.app.wishlistItem.createMany({
      data: variants.slice(0, MAX_WISHLIST_ITEMS - 2).map((v) => ({ userId, variantId: v.id })),
    });
    const results = await Promise.all(
      variants
        .slice(MAX_WISHLIST_ITEMS - 2)
        .map((v) => browser.put(`/v1/wishlist/items/${v.id}`, { payload: {} })),
    );
    expect(results.filter((res) => res.statusCode === 200)).toHaveLength(2);
    expect(
      results.filter((res) => res.statusCode === 409 && errorCode(res) === "WISHLIST_FULL"),
    ).toHaveLength(5);
    expect(await dbs.app.wishlistItem.count({ where: { userId } })).toBe(MAX_WISHLIST_ITEMS);
  });
});

describe("posters", () => {
  const poster = (data: Record<string, unknown>) =>
    dbs.app.poster.create({
      data: {
        placement: "HOME_HERO",
        headline: "Headline",
        desktopImageKey: `posters/${randomUUID()}`,
        mobileImageKey: `posters/${randomUUID()}`,
        altText: "A poster",
        imageStatus: "READY",
        isEnabled: true,
        ...data,
      },
    });
  const list = async (query: string) => {
    const res = await h.app.inject({ method: "GET", url: `/v1/content/posters?${query}` });
    expect(res.statusCode).toBe(200);
    return posterListResponseSchema.parse(res.json()).posters.map((p) => p.headline);
  };

  it("shows enabled, ready, in-schedule posters with safe links, by priority", async () => {
    const hour = 3_600_000;
    await poster({
      headline: "Second",
      priority: 1,
      ctaLabel: "Shop laptops",
      ctaHref: "/c/laptops",
    });
    await poster({
      headline: "First",
      priority: 5,
      ctaLabel: "Shop",
      ctaHref: "https://localhost/deals",
    });
    await poster({ headline: "No link", priority: 0 });
    await poster({ headline: "Disabled", isEnabled: false });
    await poster({ headline: "Processing", imageStatus: "PENDING" });
    await poster({ headline: "Future", startsAt: new Date(Date.now() + hour) });
    await poster({
      headline: "Ended",
      startsAt: new Date(Date.now() - 2 * hour),
      endsAt: new Date(Date.now() - hour),
    });
    for (const href of [
      "//evil.example/x",
      "javascript:alert(1)",
      "http://localhost/x",
      "https://evil.example/",
    ]) {
      await poster({ headline: `Bad ${href}`, ctaLabel: "Go", ctaHref: href });
    }
    await poster({ headline: "Strip", placement: "PROMO_STRIP" });
    expect(await list("placement=HOME_HERO")).toEqual(["First", "Second", "No link"]);
    expect(await list("placement=PROMO_STRIP")).toEqual(["Strip"]);
  });

  it("returns sized, responsive images and the call to action", async () => {
    await poster({ headline: "Deals", ctaLabel: "See deals", ctaHref: "/deals" });
    const res = await h.app.inject({
      method: "GET",
      url: "/v1/content/posters?placement=HOME_HERO",
    });
    expect(res.headers["cache-control"]).toBe("public, max-age=60, stale-while-revalidate=300");
    const [first] = posterListResponseSchema.parse(res.json()).posters;
    expect(first?.cta).toEqual({ label: "See deals", href: "/deals" });
    expect(first?.desktop).toMatchObject({ width: 1920, height: 640 });
    expect(first?.mobile).toMatchObject({ width: 1080, height: 1080 });
    expect(first?.desktop.src).toMatch(/\/media\/posters\/[0-9a-f-]+\/1920\.webp$/);
    expect(first?.mobile.srcset.avif).toContain("1080.avif 1080w");
  });

  it("scopes category banners to their category", async () => {
    await poster({
      headline: "Laptop deals",
      placement: "CATEGORY_BANNER",
      categoryId: f.categories.laptops,
    });
    await poster({
      headline: "Mice",
      placement: "CATEGORY_BANNER",
      categoryId: f.categories.accessories,
    });
    expect(await list("placement=CATEGORY_BANNER&category=laptops")).toEqual(["Laptop deals"]);
    const missing = await h.app.inject({
      method: "GET",
      url: "/v1/content/posters?placement=CATEGORY_BANNER",
    });
    expect(missing.statusCode).toBe(400);
    const hidden = await h.app.inject({
      method: "GET",
      url: "/v1/content/posters?placement=CATEGORY_BANNER&category=clearance",
    });
    expect(hidden.statusCode).toBe(404);
  });
});

describe("reviews", () => {
  async function review(
    userId: string | null,
    rating: number,
    status: "APPROVED" | "PENDING" | "REJECTED",
    at: number,
  ) {
    return dbs.app.review.create({
      data: {
        productId: f.products.swift.id,
        userId,
        rating,
        title: `Rated ${String(rating)}`,
        body: "Body",
        status,
        isVerifiedPurchase: rating === 5,
        createdAt: new Date(Date.UTC(2026, 10, at)),
      },
    });
  }

  it("lists approved reviews newest first, with a summary and safe author names", async () => {
    const anne = await createUser("Anne-Marie O'Brien");
    const cher = await createUser("Cher");
    const third = await createUser("Ola Nordmann");
    await review(anne.id, 5, "APPROVED", 3);
    await review(cher.id, 4, "APPROVED", 2);
    await review(null, 2, "APPROVED", 1);
    await review(third.id, 1, "PENDING", 4);
    const res = await h.app.inject({
      method: "GET",
      url: "/v1/catalog/products/acme-swift-14/reviews?limit=2",
    });
    expect(res.statusCode).toBe(200);
    const page = reviewPageSchema.parse(res.json());
    expect(page.summary).toEqual({ average: 3.7, count: 3, distribution: [0, 1, 0, 1, 1] });
    expect(page.items.map((r) => [r.author, r.rating, r.verifiedPurchase])).toEqual([
      ["Anne-Marie O.", 5, true],
      ["Cher", 4, false],
    ]);
    const next = await h.app.inject({
      method: "GET",
      url: `/v1/catalog/products/acme-swift-14/reviews?limit=2&cursor=${page.nextCursor ?? ""}`,
    });
    const second = reviewPageSchema.parse(next.json());
    expect(second.items.map((r) => r.author)).toEqual(["A customer"]);
    expect(second.nextCursor).toBeNull();
  });

  it("404s for products customers cannot see, and refuses forged cursors", async () => {
    for (const slug of ["draft-laptop", "hidden-laptop", "no-such-thing"]) {
      const res = await h.app.inject({
        method: "GET",
        url: `/v1/catalog/products/${slug}/reviews`,
      });
      expect(res.statusCode).toBe(404);
    }
    const res = await h.app.inject({
      method: "GET",
      url: "/v1/catalog/products/acme-swift-14/reviews?cursor=abc",
    });
    expect(errorCode(res)).toBe("INVALID_CURSOR");
  });
});
