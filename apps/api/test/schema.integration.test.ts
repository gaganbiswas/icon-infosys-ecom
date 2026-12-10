/**
 * The database schema itself (CLAUDE.md §6, §15.2): structure, the constraints and triggers
 * written by hand in the migration, and the races the database must make impossible.
 * Runs against the migrated *_test database as the app role, exactly as the API connects.
 */
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { connectTestDatabases, resetDatabase } from "./db.ts";
import type { TestDatabases } from "./db.ts";
import {
  createOrder,
  createOrderItem,
  createPayment,
  createVariant,
  refundData,
  sha256Sized,
  unique,
} from "./fixtures.ts";
import { integrationEnv } from "./integration-env.ts";
import { prismaCli } from "./prisma-cli.ts";

const env = integrationEnv();
let dbs: TestDatabases;

beforeAll(() => {
  dbs = connectTestDatabases(env);
});

afterAll(async () => {
  await dbs.disconnect();
});

beforeEach(async () => {
  await resetDatabase(dbs.migrator);
});

const PARALLEL = 10;

function times<T>(
  count: number,
  run: (index: number) => Promise<T>,
): Promise<PromiseSettledResult<T>[]> {
  return Promise.allSettled(Array.from({ length: count }, (_, index) => run(index)));
}

function fulfilled<T>(results: PromiseSettledResult<T>[]): T[] {
  return results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
}

describe("structure", () => {
  it("matches schema.prisma exactly (no drift between migrations and schema)", () => {
    const output = prismaCli(
      [
        "migrate",
        "diff",
        "--from-config-datasource",
        "--to-schema",
        "prisma/schema.prisma",
        "--exit-code",
      ],
      env.migrationUrl,
    );
    expect(output).toContain("No difference detected");
  });

  it("gives every table a UUID primary key, timestamptz audit columns and the updated_at trigger", async () => {
    const tables = await dbs.app.$queryRaw<
      {
        table_name: string;
        id_type: string | null;
        id_is_primary_key: boolean;
        created_at_type: string | null;
        updated_at_type: string | null;
        timestamps_not_null: boolean;
        has_updated_at_trigger: boolean;
      }[]
    >`
      SELECT
        c.relname AS table_name,
        (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a
          WHERE a.attrelid = c.oid AND a.attname = 'id' AND NOT a.attisdropped) AS id_type,
        EXISTS (SELECT 1 FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid
          AND a.attnum = i.indkey[0]
          WHERE i.indrelid = c.oid AND i.indisprimary AND i.indnatts = 1 AND a.attname = 'id')
          AS id_is_primary_key,
        (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a
          WHERE a.attrelid = c.oid AND a.attname = 'created_at' AND NOT a.attisdropped) AS created_at_type,
        (SELECT format_type(a.atttypid, a.atttypmod) FROM pg_attribute a
          WHERE a.attrelid = c.oid AND a.attname = 'updated_at' AND NOT a.attisdropped) AS updated_at_type,
        NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid
          AND a.attname IN ('created_at', 'updated_at') AND NOT a.attnotnull) AS timestamps_not_null,
        EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = c.oid
          AND t.tgname = c.relname || '_set_updated_at') AS has_updated_at_trigger
      FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
        AND c.relname <> '_prisma_migrations'
      ORDER BY c.relname`;

    expect(tables.length).toBeGreaterThanOrEqual(38);
    const problems = tables.filter(
      (t) =>
        t.id_type !== "uuid" ||
        !t.id_is_primary_key ||
        t.created_at_type !== "timestamp(3) with time zone" ||
        t.updated_at_type !== "timestamp(3) with time zone" ||
        !t.timestamps_not_null ||
        !t.has_updated_at_trigger,
    );
    expect(problems).toEqual([]);
  });

  it("indexes every foreign key (leading columns of a non-partial index)", async () => {
    const unindexed = await dbs.app.$queryRaw<{ table_name: string; constraint_name: string }[]>`
      SELECT c.conrelid::regclass::text AS table_name, c.conname AS constraint_name
      FROM pg_constraint c
      WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace
        AND NOT EXISTS (
          SELECT 1 FROM pg_index i
          WHERE i.indrelid = c.conrelid AND i.indpred IS NULL
            AND (string_to_array(i.indkey::text, ' ')::int2[])[1:cardinality(c.conkey)] = c.conkey
        )
      ORDER BY 1, 2`;
    expect(unindexed).toEqual([]);
  });

  it("keeps updated_at current on raw SQL updates, not only Prisma ones", async () => {
    const { variantId } = await createVariant(dbs.app, { stock: 5 });
    const before = await dbs.app.productVariant.findUniqueOrThrow({ where: { id: variantId } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    await dbs.app
      .$executeRaw`UPDATE product_variants SET stock = stock - 1 WHERE id = ${variantId}::uuid`;
    const after = await dbs.app.productVariant.findUniqueOrThrow({ where: { id: variantId } });
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
  });
});

describe("app role privileges", () => {
  it("cannot TRUNCATE tables", async () => {
    await expect(dbs.app.$executeRaw`TRUNCATE audit_logs`).rejects.toThrow(/permission denied/);
  });

  it("cannot read or change the migration history", async () => {
    await expect(dbs.app.$queryRaw`SELECT 1 FROM "_prisma_migrations" LIMIT 1`).rejects.toThrow(
      /permission denied/,
    );
    await expect(dbs.app.$executeRaw`DELETE FROM "_prisma_migrations"`).rejects.toThrow(
      /permission denied/,
    );
  });
});

describe("stock (§15.2: two customers buy the last unit)", () => {
  it("lets exactly one of many parallel buyers take the last unit", async () => {
    const { variantId } = await createVariant(dbs.app, { stock: 1 });
    const results = await times(
      PARALLEL,
      () =>
        dbs.app.$executeRaw`
        UPDATE product_variants SET stock = stock - 1 WHERE id = ${variantId}::uuid AND stock >= 1`,
    );
    const rowsUpdated = fulfilled(results);
    expect(rowsUpdated).toHaveLength(PARALLEL);
    expect(rowsUpdated.reduce((sum, rows) => sum + rows, 0)).toBe(1);
    const variant = await dbs.app.productVariant.findUniqueOrThrow({ where: { id: variantId } });
    expect(variant.stock).toBe(0);
  });

  it("rejects negative stock as the final guard", async () => {
    const { variantId } = await createVariant(dbs.app, { stock: 1 });
    await expect(
      dbs.app
        .$executeRaw`UPDATE product_variants SET stock = stock - 2 WHERE id = ${variantId}::uuid`,
    ).rejects.toThrow(/product_variants_stock_non_negative/);
  });

  it("rejects negative prices and a compare-at price that is not higher", async () => {
    await expect(createVariant(dbs.app, { priceMinor: -1 })).rejects.toThrow(
      /product_variants_price_non_negative/,
    );
    const { variantId } = await createVariant(dbs.app);
    await expect(
      dbs.app.productVariant.update({
        where: { id: variantId },
        data: { compareAtPriceMinor: 1_000 },
      }),
    ).rejects.toThrow(/product_variants_compare_at_above_price/);
  });
});

describe("accounts", () => {
  const user = (overrides: Record<string, unknown> = {}) => ({
    email: "anne-marie@example.com",
    phone: "+447700900123",
    fullName: "Anne-Marie O'Brien",
    passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$placeholder",
    ...overrides,
  });

  it("registers a duplicate email exactly once under concurrency (unique index wins)", async () => {
    const results = await times(5, (index) =>
      dbs.app.user.create({ data: user({ phone: `+44770090012${String(index)}` }) }),
    );
    expect(fulfilled(results)).toHaveLength(1);
    for (const result of results.filter((r) => r.status === "rejected")) {
      expect(result.reason).toMatchObject({ code: "P2002" });
    }
  });

  it("stores only normalised emails and E.164 phone numbers", async () => {
    await expect(
      dbs.app.user.create({ data: user({ email: "Anne@Example.com" }) }),
    ).rejects.toThrow(/users_email_normalised/);
    await expect(dbs.app.user.create({ data: user({ phone: "07700 900123" }) })).rejects.toThrow(
      /users_phone_e164/,
    );
  });

  it("allows only fully live or fully anonymised users", async () => {
    await expect(dbs.app.user.create({ data: user({ anonymizedAt: new Date() }) })).rejects.toThrow(
      /users_identity_present/,
    );
    await expect(
      dbs.app.user.create({
        data: {
          anonymizedAt: new Date(),
          email: null,
          phone: null,
          fullName: null,
          passwordHash: null,
        },
      }),
    ).resolves.toBeDefined();
  });

  it("allows one default billing address per user", async () => {
    const owner = await dbs.app.user.create({ data: user() });
    const address = {
      userId: owner.id,
      fullName: "Anne-Marie O'Brien",
      line1: "12 Park Street",
      city: "Kolkata",
      region: "West Bengal",
      postcode: "700016",
      countryCode: "IN",
      isDefaultBilling: true,
    };
    await dbs.app.address.create({ data: address });
    await expect(dbs.app.address.create({ data: address })).rejects.toThrow(
      /addresses_one_default_billing/,
    );
    await expect(
      dbs.app.address.create({ data: { ...address, isDefaultBilling: false } }),
    ).resolves.toBeDefined();
  });

  it("requires carts to belong to exactly one of a user or a guest", async () => {
    await expect(dbs.app.cart.create({ data: {} })).rejects.toThrow(/carts_one_owner/);
    await expect(
      dbs.app.cart.create({ data: { guestTokenHash: sha256Sized() } }),
    ).resolves.toBeDefined();
  });
});

describe("coupons (§15.2: usage limit redeemed in parallel)", () => {
  it("never redeems past max_uses", async () => {
    const coupon = await dbs.app.coupon.create({
      data: { code: "LIMITED3", type: "FIXED_AMOUNT", value: 500, maxUses: 3 },
    });
    const results = await times(
      PARALLEL,
      () =>
        dbs.app.$executeRaw`
        UPDATE coupons SET times_used = times_used + 1
        WHERE id = ${coupon.id}::uuid AND times_used < max_uses`,
    );
    expect(fulfilled(results).reduce((sum, rows) => sum + rows, 0)).toBe(3);
    await expect(
      dbs.app.coupon.update({ where: { id: coupon.id }, data: { timesUsed: 4 } }),
    ).rejects.toThrow(/coupons_times_used_within_limit/);
  });

  it("caps percentage coupons at 100%", async () => {
    await expect(
      dbs.app.coupon.create({ data: { code: "TOO-MUCH", type: "PERCENTAGE", value: 10_001 } }),
    ).rejects.toThrow(/coupons_percentage_max/);
  });
});

describe("orders", () => {
  it("assigns sequential human-readable order numbers in the India (Asia/Kolkata) year", async () => {
    const year = new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
    }).format(new Date());
    const first = await createOrder(dbs.app);
    const second = await createOrder(dbs.app);
    expect(first.orderNumber).toBe(`ICON-${year}-000001`);
    expect(second.orderNumber).toBe(`ICON-${year}-000002`);
  });

  it("rejects totals that do not reconcile", async () => {
    const order = await createOrder(dbs.app);
    await expect(
      dbs.app.order.update({ where: { id: order.id }, data: { totalMinor: 999 } }),
    ).rejects.toThrow(/orders_total_reconciles/);
    await expect(
      dbs.app.order.update({ where: { id: order.id }, data: { discountMinor: 1_001 } }),
    ).rejects.toThrow(/orders_discount_within_subtotal|orders_money_non_negative/);
  });

  it("rejects order lines whose total does not match price × quantity − discount", async () => {
    const order = await createOrder(dbs.app);
    const itemId = await createOrderItem(dbs.app, order.id);
    await expect(
      dbs.app.orderItem.update({ where: { id: itemId }, data: { quantity: 2 } }),
    ).rejects.toThrow(/order_items_line_total_reconciles/);
  });

  it("allows at most one successful payment per order (§15.2)", async () => {
    const order = await createOrder(dbs.app);
    await createPayment(dbs.app, order.id);
    await expect(createPayment(dbs.app, order.id)).rejects.toThrow(
      /payments_one_success_per_order/,
    );
    await expect(createPayment(dbs.app, order.id, { status: "PENDING" })).resolves.toBeDefined();
  });

  it("blocks deleting a category that still has products (§15.3)", async () => {
    const { categoryId } = await createVariant(dbs.app);
    await expect(dbs.app.category.delete({ where: { id: categoryId } })).rejects.toThrow(
      /products_category_id_fkey/,
    );
  });
});

describe("refunds (§15.3: never more than was captured)", () => {
  it("accepts parallel partial refunds only up to the payment amount", async () => {
    const order = await createOrder(dbs.app);
    const paymentId = await createPayment(dbs.app, order.id, { amountMinor: 1_000 });
    const results = await times(PARALLEL, () =>
      dbs.app.refund.create({ data: refundData(paymentId, order.id, 300) }),
    );
    expect(fulfilled(results)).toHaveLength(3);
    const refunded = await dbs.app.refund.aggregate({
      where: { paymentId },
      _sum: { amountMinor: true },
    });
    expect(refunded._sum.amountMinor).toBe(900);
    for (const result of results.filter((r) => r.status === "rejected")) {
      expect(String(result.reason)).toMatch(/exceed the captured amount/);
    }
  });

  it("ignores failed refunds when checking the limit", async () => {
    const order = await createOrder(dbs.app);
    const paymentId = await createPayment(dbs.app, order.id, { amountMinor: 1_000 });
    await dbs.app.refund.create({
      data: refundData(paymentId, order.id, 1_000, { status: "FAILED" }),
    });
    await expect(
      dbs.app.refund.create({ data: refundData(paymentId, order.id, 1_000) }),
    ).resolves.toBeDefined();
  });

  it("refuses refunds for unpaid payments or in another currency", async () => {
    const order = await createOrder(dbs.app);
    const pending = await createPayment(dbs.app, order.id, { status: "PENDING" });
    await expect(
      dbs.app.refund.create({ data: refundData(pending, order.id, 100) }),
    ).rejects.toThrow(/has not succeeded/);
    const paid = await createPayment(dbs.app, order.id);
    await expect(
      dbs.app.refund.create({ data: refundData(paid, order.id, 100, { currency: "EUR" }) }),
    ).rejects.toThrow(/does not match payment currency/);
  });
});

describe("license keys (§15.2: never one key to two orders)", () => {
  it("hands each key to exactly one of many parallel claims", async () => {
    const { variantId } = await createVariant(dbs.app, { stock: 3 });
    await dbs.app.licenseKey.createMany({
      data: Array.from({ length: 3 }, () => ({
        variantId,
        keyCiphertext: new Uint8Array(randomBytes(48)),
        keyVersion: 1,
        fingerprint: sha256Sized(),
      })),
    });
    const order = await createOrder(dbs.app);
    const itemIds = await Promise.all(
      Array.from({ length: PARALLEL }, () => createOrderItem(dbs.app, order.id)),
    );

    const results = await times(
      PARALLEL,
      (index) =>
        dbs.app.$queryRaw<{ id: string }[]>`
        UPDATE license_keys
        SET status = 'ASSIGNED', order_item_id = ${itemIds[index]}::uuid, assigned_at = now()
        WHERE id = (
          SELECT id FROM license_keys
          WHERE status = 'AVAILABLE' AND variant_id = ${variantId}::uuid
          ORDER BY created_at
          LIMIT 1
          FOR UPDATE SKIP LOCKED
        )
        RETURNING id`,
    );
    const claimed = fulfilled(results).flat();
    expect(claimed).toHaveLength(3);
    expect(new Set(claimed.map((row) => row.id)).size).toBe(3);

    const keys = await dbs.app.licenseKey.findMany({ where: { variantId } });
    expect(keys.every((key) => key.status === "ASSIGNED")).toBe(true);
    expect(new Set(keys.map((key) => key.orderItemId)).size).toBe(3);
  });

  it("requires an order line and time for assigned keys, and none otherwise", async () => {
    const { variantId } = await createVariant(dbs.app);
    await expect(
      dbs.app.licenseKey.create({
        data: {
          variantId,
          keyCiphertext: new Uint8Array(randomBytes(48)),
          keyVersion: 1,
          fingerprint: sha256Sized(),
          status: "ASSIGNED",
        },
      }),
    ).rejects.toThrow(/license_keys_assignment/);
  });
});

describe("append-only ledgers", () => {
  it("rejects changes to audit logs, stock movements and order history", async () => {
    const audit = await dbs.app.auditLog.create({
      data: { action: "product.update", entityType: "product" },
    });
    await expect(
      dbs.app.auditLog.update({ where: { id: audit.id }, data: { action: "tampered" } }),
    ).rejects.toThrow(/append-only/);
    await expect(dbs.app.auditLog.delete({ where: { id: audit.id } })).rejects.toThrow(
      /append-only/,
    );

    const { variantId } = await createVariant(dbs.app, { stock: 1 });
    const movement = await dbs.app.inventoryMovement.create({
      data: { variantId, delta: 1, stockAfter: 1, reason: "RESTOCK" },
    });
    await expect(dbs.app.inventoryMovement.delete({ where: { id: movement.id } })).rejects.toThrow(
      /append-only/,
    );

    const order = await createOrder(dbs.app);
    const history = await dbs.app.orderStatusHistory.create({
      data: { orderId: order.id, toStatus: "PENDING_PAYMENT", actor: "CUSTOMER" },
    });
    await expect(
      dbs.app.orderStatusHistory.update({ where: { id: history.id }, data: { toStatus: "PAID" } }),
    ).rejects.toThrow(/append-only/);
  });

  it("lets payment events be marked processed but never deleted", async () => {
    const event = await dbs.app.paymentEvent.create({
      data: {
        provider: "mock",
        providerEventId: unique("evt"),
        eventType: "payment.succeeded",
        payload: { amount: 1_000 },
      },
    });
    await expect(
      dbs.app.paymentEvent.update({ where: { id: event.id }, data: { processedAt: new Date() } }),
    ).resolves.toBeDefined();
    await expect(dbs.app.paymentEvent.delete({ where: { id: event.id } })).rejects.toThrow(
      /append-only/,
    );
  });
});

describe("content", () => {
  it("requires a category for category banners and a complete call to action", async () => {
    const poster = {
      placement: "CATEGORY_BANNER" as const,
      headline: "Gaming laptops",
      desktopImageKey: unique("desktop"),
      mobileImageKey: unique("mobile"),
      altText: "A gaming laptop on a desk",
    };
    await expect(dbs.app.poster.create({ data: poster })).rejects.toThrow(
      /posters_category_banner_has_category/,
    );
    await expect(
      dbs.app.poster.create({ data: { ...poster, placement: "HOME_HERO", ctaLabel: "Shop now" } }),
    ).rejects.toThrow(/posters_cta_complete/);
  });
});
