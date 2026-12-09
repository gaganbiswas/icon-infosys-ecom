/** The only layer of the auth module that touches Prisma (§3). */
import { Prisma } from "../../generated/prisma/client.ts";
import type { Database } from "../../plugins/clients.ts";

const ACCOUNT_SELECT = {
  id: true,
  fullName: true,
  email: true,
  passwordHash: true,
  status: true,
  emailVerifiedAt: true,
  passwordChangedAt: true,
  deletedAt: true,
  anonymizedAt: true,
} as const;

export type Account = Prisma.UserGetPayload<{ select: typeof ACCOUNT_SELECT }>;

/** An account that may sign in: active, not deleted or anonymised, with a password. */
export type ActiveAccount = Account & { email: string; fullName: string; passwordHash: string };

export function isActive(account: Account | null): account is ActiveAccount {
  return (
    account !== null &&
    account.status === "ACTIVE" &&
    account.deletedAt === null &&
    account.anonymizedAt === null &&
    account.email !== null &&
    account.fullName !== null &&
    account.passwordHash !== null
  );
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export interface NewAccount {
  fullName: string;
  email: string;
  phone: string;
  passwordHash: string;
}

export function createAuthRepo(db: Database) {
  return {
    findByEmail(email: string): Promise<Account | null> {
      return db.user.findUnique({ where: { email }, select: ACCOUNT_SELECT });
    },

    findById(id: string): Promise<Account | null> {
      return db.user.findUnique({ where: { id }, select: ACCOUNT_SELECT });
    },

    /**
     * Creates the account and its first verification token together. Returns null when the email
     * or phone is already registered: the unique index is the source of truth (§15.2).
     */
    async createAccount(
      account: NewAccount,
      verification: { tokenHash: Uint8Array<ArrayBuffer>; expiresAt: Date },
    ): Promise<{ id: string } | null> {
      try {
        return await db.$transaction(async (tx) => {
          const user = await tx.user.create({ data: account, select: { id: true } });
          await tx.emailVerification.create({
            data: { userId: user.id, email: account.email, ...verification },
          });
          return user;
        });
      } catch (error) {
        if (isUniqueViolation(error)) return null;
        throw error;
      }
    },

    async createEmailVerification(
      userId: string,
      email: string,
      tokenHash: Uint8Array<ArrayBuffer>,
      expiresAt: Date,
    ): Promise<void> {
      await db.emailVerification.create({ data: { userId, email, tokenHash, expiresAt } });
    },

    /**
     * Uses a verification token once. The conditional update makes concurrent uses race-safe:
     * only one can claim the row. The address must still be the account's current email.
     */
    consumeEmailVerification(tokenHash: Uint8Array<ArrayBuffer>, now: Date): Promise<boolean> {
      return db.$transaction(async (tx) => {
        const verification = await tx.emailVerification.findUnique({
          where: { tokenHash },
          select: { id: true, userId: true, email: true },
        });
        if (!verification) return false;
        const claimed = await tx.emailVerification.updateMany({
          where: { id: verification.id, usedAt: null, expiresAt: { gt: now } },
          data: { usedAt: now },
        });
        if (claimed.count !== 1) return false;
        const verified = await tx.user.updateMany({
          where: {
            id: verification.userId,
            email: verification.email,
            status: "ACTIVE",
            deletedAt: null,
            anonymizedAt: null,
          },
          data: { emailVerifiedAt: now },
        });
        return verified.count === 1;
      });
    },

    async createPasswordReset(
      userId: string,
      tokenHash: Uint8Array<ArrayBuffer>,
      expiresAt: Date,
    ): Promise<void> {
      await db.passwordReset.create({ data: { userId, tokenHash, expiresAt } });
    },

    /**
     * Uses a reset token once and sets the new password; every other outstanding reset link for the
     * account stops working. Returns the account, or null if the token is unusable.
     */
    resetPassword(
      tokenHash: Uint8Array<ArrayBuffer>,
      passwordHash: string,
      now: Date,
    ): Promise<{ id: string; email: string } | null> {
      return db.$transaction(async (tx) => {
        const reset = await tx.passwordReset.findUnique({
          where: { tokenHash },
          select: { id: true, userId: true },
        });
        if (!reset) return null;
        const claimed = await tx.passwordReset.updateMany({
          where: { id: reset.id, usedAt: null, expiresAt: { gt: now } },
          data: { usedAt: now },
        });
        if (claimed.count !== 1) return null;
        const user = await tx.user.findUnique({
          where: { id: reset.userId },
          select: ACCOUNT_SELECT,
        });
        if (!isActive(user)) return null;
        await tx.user.update({
          where: { id: user.id },
          data: { passwordHash, passwordChangedAt: now },
        });
        await tx.passwordReset.updateMany({
          where: { userId: user.id, usedAt: null },
          data: { usedAt: now },
        });
        return { id: user.id, email: user.email };
      });
    },

    async updatePasswordHash(userId: string, passwordHash: string): Promise<void> {
      await db.user.update({ where: { id: userId }, data: { passwordHash } });
    },
  };
}

export type AuthRepo = ReturnType<typeof createAuthRepo>;
