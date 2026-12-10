/** Minimal valid rows for database tests. Every helper returns the created row's id. */
import { randomBytes, randomUUID } from "node:crypto";
import type { PrismaClient } from "../src/generated/prisma/client.ts";

let counter = 0;
/** Unique within a test run, safe for slugs, codes and SKUs. */
export function unique(prefix: string): string {
  counter += 1;
  return `${prefix}-${String(process.pid)}-${String(counter)}`;
}

export function sha256Sized(): Uint8Array<ArrayBuffer> {
  return new Uint8Array(randomBytes(32));
}

export async function createVariant(
  db: PrismaClient,
  options: { stock?: number; priceMinor?: number } = {},
): Promise<{ productId: string; variantId: string; categoryId: string }> {
  const taxClass = await db.taxClass.create({
    data: { code: unique("TAX").toUpperCase(), name: "Standard", rateBasisPoints: 2000 },
  });
  const category = await db.category.create({
    data: { name: "Laptops", slug: unique("laptops").toLowerCase() },
  });
  const product = await db.product.create({
    data: {
      name: "Test laptop",
      slug: unique("test-laptop").toLowerCase(),
      type: "PHYSICAL",
      categoryId: category.id,
      taxClassId: taxClass.id,
    },
  });
  const variant = await db.productVariant.create({
    data: {
      productId: product.id,
      sku: unique("SKU"),
      name: "Base",
      priceMinor: options.priceMinor ?? 1_000,
      stock: options.stock ?? 0,
    },
  });
  return { productId: product.id, variantId: variant.id, categoryId: category.id };
}

/** A consistent ₹10.00 order (GST included), with no lines. */
export async function createOrder(db: PrismaClient): Promise<{ id: string; orderNumber: string }> {
  return db.order.create({
    data: {
      customerEmail: "customer@example.com",
      customerName: "Anne-Marie O'Brien",
      subtotalMinor: 1_000,
      // 18 % GST within a GST-inclusive price: 1000 × 18 / 118, rounded half-up.
      taxMinor: 153,
      totalMinor: 1_000,
      billingAddress: {
        line1: "12 Park Street",
        city: "Kolkata",
        region: "West Bengal",
        postcode: "700016",
        countryCode: "IN",
      },
      idempotencyKey: randomUUID(),
      requestHash: sha256Sized(),
    },
    select: { id: true, orderNumber: true },
  });
}

export async function createOrderItem(db: PrismaClient, orderId: string): Promise<string> {
  const item = await db.orderItem.create({
    data: {
      orderId,
      productName: "Windows 11 Home",
      variantName: "Digital licence",
      sku: "MS-WIN11-HOME-ESD",
      productType: "DIGITAL",
      quantity: 1,
      unitPriceMinor: 1_000,
      taxRateBasisPoints: 1800,
      taxMinor: 153,
      lineTotalMinor: 1_000,
    },
  });
  return item.id;
}

export async function createPayment(
  db: PrismaClient,
  orderId: string,
  options: { amountMinor?: number; status?: "PENDING" | "SUCCEEDED" } = {},
): Promise<string> {
  const payment = await db.payment.create({
    data: {
      orderId,
      provider: "mock",
      providerPaymentId: unique("pay"),
      status: options.status ?? "SUCCEEDED",
      amountMinor: options.amountMinor ?? 1_000,
      currency: "INR",
      idempotencyKey: randomUUID(),
      requestHash: sha256Sized(),
    },
  });
  return payment.id;
}

export function refundData(
  paymentId: string,
  orderId: string,
  amountMinor: number,
  overrides: { currency?: string; status?: "PENDING" | "FAILED" } = {},
) {
  return {
    paymentId,
    orderId,
    amountMinor,
    currency: overrides.currency ?? "INR",
    status: overrides.status ?? "PENDING",
    reason: "Customer request",
    idempotencyKey: randomUUID(),
  } as const;
}
