/**
 * The only layer of the cart module that touches Prisma (§3). Line changes are per-line upserts
 * inside a transaction that locks the cart row, so two tabs (or a double click) cannot push a
 * cart past its limits (§15.2).
 */
import { Prisma } from "../../generated/prisma/client.ts";
import type { Database } from "../../plugins/clients.ts";

type Tx = Prisma.TransactionClient;

const SERVABLE_IMAGE = { status: "READY", width: { not: null }, height: { not: null } } as const;
const IMAGE = {
  where: SERVABLE_IMAGE,
  orderBy: [{ position: "asc" }, { id: "asc" }],
  take: 1,
  select: { storageKey: true, altText: true, width: true, height: true },
} satisfies Prisma.ProductImageFindManyArgs;

export const VARIANT_SELECT = {
  id: true,
  sku: true,
  name: true,
  priceMinor: true,
  compareAtPriceMinor: true,
  currency: true,
  stock: true,
  maxPerOrder: true,
  isActive: true,
  deletedAt: true,
  images: IMAGE,
  product: {
    select: {
      id: true,
      slug: true,
      name: true,
      type: true,
      status: true,
      deletedAt: true,
      categoryId: true,
      images: IMAGE,
    },
  },
} satisfies Prisma.ProductVariantSelect;

export type VariantRow = Prisma.ProductVariantGetPayload<{ select: typeof VARIANT_SELECT }>;

export interface LineRow {
  variantId: string;
  quantity: number;
  variant: VariantRow;
}

export interface MergeDecision {
  /** Final quantity for each variant in the user's cart; 0 removes the line. */
  quantities: Map<string, number>;
}

async function lockCart(tx: Tx, cartId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>(
    Prisma.sql`SELECT id FROM carts WHERE id = ${cartId}::uuid FOR UPDATE`,
  );
  return rows.length === 1;
}

async function readLines(db: Database | Tx, cartId: string): Promise<LineRow[]> {
  return db.cartItem.findMany({
    where: { cartId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { variantId: true, quantity: true, variant: { select: VARIANT_SELECT } },
  });
}

export function createCartRepo(db: Database) {
  return {
    async findForUser(userId: string): Promise<string | null> {
      const cart = await db.cart.findUnique({ where: { userId }, select: { id: true } });
      return cart?.id ?? null;
    },

    async findGuest(tokenHash: Uint8Array<ArrayBuffer>, now: Date): Promise<string | null> {
      const cart = await db.cart.findUnique({
        where: { guestTokenHash: tokenHash },
        select: { id: true, expiresAt: true },
      });
      return cart && cart.expiresAt !== null && cart.expiresAt > now ? cart.id : null;
    },

    async createGuest(tokenHash: Uint8Array<ArrayBuffer>, expiresAt: Date): Promise<string> {
      const cart = await db.cart.create({
        data: { guestTokenHash: tokenHash, expiresAt },
        select: { id: true },
      });
      return cart.id;
    },

    /** The user's cart, created on first use; safe when two requests create it at once. */
    async ensureForUser(userId: string): Promise<string> {
      const cart = await db.cart.upsert({
        where: { userId },
        create: { userId },
        update: {},
        select: { id: true },
      });
      return cart.id;
    },

    async extendGuest(cartId: string, expiresAt: Date): Promise<void> {
      await db.cart.updateMany({ where: { id: cartId, userId: null }, data: { expiresAt } });
    },

    variant(variantId: string): Promise<VariantRow | null> {
      return db.productVariant.findUnique({ where: { id: variantId }, select: VARIANT_SELECT });
    },

    lines(cartId: string): Promise<LineRow[]> {
      return readLines(db, cartId);
    },

    /**
     * Adds `quantity` to the line (creating it), never past `cap`; `wanted` is the uncapped total.
     * "FULL" when the cart already
     * has `maxLines` other lines; "GONE" if the cart was deleted meanwhile (e.g. merged).
     */
    async addToLine(
      cartId: string,
      variantId: string,
      quantity: number,
      cap: number,
      maxLines: number,
    ): Promise<{ quantity: number; wanted: number } | "FULL" | "GONE"> {
      return db.$transaction(async (tx) => {
        if (!(await lockCart(tx, cartId))) return "GONE";
        // The cart row lock serialises every change to this cart, so read-then-write is safe.
        const existing = await tx.cartItem.findUnique({
          where: { cartId_variantId: { cartId, variantId } },
          select: { quantity: true },
        });
        if (!existing && (await tx.cartItem.count({ where: { cartId } })) >= maxLines) {
          return "FULL";
        }
        const wanted = (existing?.quantity ?? 0) + quantity;
        const next = Math.min(wanted, cap);
        await tx.cartItem.upsert({
          where: { cartId_variantId: { cartId, variantId } },
          create: { cartId, variantId, quantity: next },
          update: { quantity: next },
        });
        await tx.cart.update({ where: { id: cartId }, data: { updatedAt: new Date() } });
        return { quantity: next, wanted };
      });
    },

    /** Sets an existing line's quantity; false when the cart has no such line. */
    async setLine(cartId: string, variantId: string, quantity: number): Promise<boolean> {
      const result = await db.cartItem.updateMany({
        where: { cartId, variantId },
        data: { quantity },
      });
      return result.count === 1;
    },

    async removeLine(cartId: string, variantId: string): Promise<boolean> {
      const result = await db.cartItem.deleteMany({ where: { cartId, variantId } });
      return result.count === 1;
    },

    /**
     * Moves a guest cart's lines into the user's cart and deletes the guest cart, atomically.
     * The guest cart row is locked first, so parallel requests merge it once: later ones find it
     * gone and return null. `decide` sees both carts' lines and returns the final quantities.
     */
    async mergeGuestInto(
      guestTokenHash: Uint8Array<ArrayBuffer>,
      userId: string,
      decide: (guest: LineRow[], user: LineRow[]) => MergeDecision,
    ): Promise<{ guest: LineRow[] } | null> {
      return db.$transaction(async (tx) => {
        const guestRows = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
          SELECT id FROM carts
          WHERE guest_token_hash = ${Buffer.from(guestTokenHash)} AND user_id IS NULL
          FOR UPDATE`);
        const guestId = guestRows[0]?.id;
        if (guestId === undefined) return null;
        const userCart = await tx.cart.upsert({
          where: { userId },
          create: { userId },
          update: {},
          select: { id: true },
        });
        await lockCart(tx, userCart.id);
        const guest = await readLines(tx, guestId);
        const user = await readLines(tx, userCart.id);
        const { quantities } = decide(guest, user);
        for (const [variantId, quantity] of quantities) {
          if (quantity <= 0) {
            await tx.cartItem.deleteMany({ where: { cartId: userCart.id, variantId } });
            continue;
          }
          await tx.cartItem.upsert({
            where: { cartId_variantId: { cartId: userCart.id, variantId } },
            create: { cartId: userCart.id, variantId, quantity },
            update: { quantity },
          });
        }
        await tx.cart.delete({ where: { id: guestId } });
        return { guest };
      });
    },

    /** Removes guest carts that expired before `now`; their lines cascade. */
    async deleteExpiredGuests(now: Date): Promise<number> {
      const result = await db.cart.deleteMany({ where: { userId: null, expiresAt: { lt: now } } });
      return result.count;
    },
  };
}

export type CartRepo = ReturnType<typeof createCartRepo>;
