/**
 * Customer authentication (CLAUDE.md §5.1): registration, email verification, sign-in with
 * brute-force protection, sessions, and password reset.
 *
 * No account enumeration: registration, resend and forgot-password give the same response whether
 * or not the email is registered, and sign-in fails with one generic message. Work that only
 * happens for existing accounts (lookups, emails) runs after the response via `defer`, so timing
 * does not reveal it either.
 */
import type { FastifyBaseLogger } from "fastify";
import type { LoginRequest, RegisterRequest, SessionUser } from "@icon/shared/auth";
import type { BreachedPasswordChecker } from "../../lib/breached-passwords.ts";
import { AppError } from "../../lib/errors.ts";
import { hashPassword, needsRehash, verifyPassword } from "../../lib/password.ts";
import { generateToken, hashToken } from "../../lib/tokens.ts";
import type { EmailJob } from "../notifications/emails.ts";
import type { EmailQueue } from "../notifications/queue.ts";
import { isActive } from "./repo.ts";
import type { Account, ActiveAccount, AuthRepo } from "./repo.ts";
import type { SessionRecord, SessionStore } from "./sessions.ts";
import { loginDelayMs } from "./throttle.ts";
import type { LoginThrottle, SendLimiter } from "./throttle.ts";

const MINUTE = 60_000;
export const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * MINUTE;
export const PASSWORD_RESET_TTL_MS = 30 * MINUTE;

export interface AuthServiceDeps {
  repo: AuthRepo;
  sessions: SessionStore;
  throttle: LoginThrottle;
  sendLimiter: SendLimiter;
  emails: EmailQueue;
  breachChecker: BreachedPasswordChecker;
  storefrontUrl: string;
  logger: FastifyBaseLogger;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  /** Runs work after the response is sent. Tests pass one they can await. */
  defer?: (task: () => Promise<void>) => void;
}

export interface AuthenticatedSession {
  user: SessionUser;
  record: SessionRecord;
}

export const invalidCredentials = () =>
  new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password.");

export const invalidToken = () =>
  new AppError(
    400,
    "INVALID_OR_EXPIRED_TOKEN",
    "This link is invalid or has expired. Please request a new one.",
  );

export const breachedPassword = () =>
  new AppError(400, "VALIDATION_ERROR", "The request is invalid.", [
    {
      path: "/password",
      message: "This password has appeared in a data breach. Please choose a different one.",
    },
  ]);

function tooManyAttempts(lockedForMs: number): AppError {
  return new AppError(
    429,
    "TOO_MANY_ATTEMPTS",
    "Too many sign-in attempts. Please try again later.",
    undefined,
    { "retry-after": String(Math.ceil(lockedForMs / 1000)) },
  );
}

export function toSessionUser(account: ActiveAccount): SessionUser {
  return {
    id: account.id,
    fullName: account.fullName,
    email: account.email,
    emailVerified: account.emailVerifiedAt !== null,
  };
}

const defaultSleep = (ms: number) =>
  ms <= 0 ? Promise.resolve() : new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createAuthService(deps: AuthServiceDeps) {
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? defaultSleep;
  const log = deps.logger;
  const defer =
    deps.defer ??
    ((task: () => Promise<void>) => {
      void task().catch((error: unknown) => {
        log.error({ err: error }, "deferred auth task failed");
      });
    });

  // Unknown emails are checked against this hash so sign-in takes the same time either way.
  let dummyHash: Promise<string> | undefined;
  const timingHash = () => (dummyHash ??= hashPassword(generateToken()));

  const link = (path: string, token: string) => `${deps.storefrontUrl}${path}#token=${token}`;

  /** Email is never allowed to fail the request that triggered it (§15.4). */
  async function sendEmail(job: EmailJob): Promise<void> {
    try {
      await deps.emails.enqueue(job);
    } catch (error) {
      log.error({ err: error, kind: job.kind }, "could not queue email");
    }
  }

  async function startEmailVerification(account: ActiveAccount): Promise<void> {
    const token = generateToken();
    await deps.repo.createEmailVerification(
      account.id,
      account.email,
      hashToken(token),
      new Date(now().getTime() + EMAIL_VERIFICATION_TTL_MS),
    );
    await sendEmail({
      kind: "verify-email",
      to: account.email,
      name: account.fullName,
      link: link("/verify-email", token),
    });
  }

  return {
    async register(input: RegisterRequest): Promise<void> {
      if (await deps.breachChecker.isBreached(input.password)) throw breachedPassword();
      // Hash before knowing whether the email is taken, so both paths cost the same.
      const passwordHash = await hashPassword(input.password);
      const token = generateToken();
      const created = await deps.repo.createAccount(
        { fullName: input.fullName, email: input.email, phone: input.phone, passwordHash },
        {
          tokenHash: hashToken(token),
          expiresAt: new Date(now().getTime() + EMAIL_VERIFICATION_TTL_MS),
        },
      );
      // Duplicate email or phone: same response, nothing sent (§5.1, §15.2).
      if (!created) return;
      await sendEmail({
        kind: "verify-email",
        to: input.email,
        name: input.fullName,
        link: link("/verify-email", token),
      });
    },

    async verifyEmail(token: string): Promise<void> {
      const verified = await deps.repo.consumeEmailVerification(hashToken(token), now());
      if (!verified) throw invalidToken();
    },

    async resendVerification(email: string): Promise<void> {
      if (!(await deps.sendLimiter.allow("verify-email", email))) return;
      defer(async () => {
        const account = await deps.repo.findByEmail(email);
        if (isActive(account) && account.emailVerifiedAt === null) {
          await startEmailVerification(account);
        }
      });
    },

    async login(input: LoginRequest, previousToken: string | undefined) {
      const { lockedForMs, failures } = await deps.throttle.status(input.email);
      if (lockedForMs > 0) throw tooManyAttempts(lockedForMs);
      await sleep(loginDelayMs(failures, deps.throttle.policy));

      const account: Account | null = await deps.repo.findByEmail(input.email);
      const hash = account?.passwordHash ?? (await timingHash());
      const passwordMatches = await verifyPassword(hash, input.password);

      if (!passwordMatches || !isActive(account)) {
        const { lockedNow } = await deps.throttle.recordFailure(input.email);
        if (lockedNow && isActive(account)) {
          await sendEmail({
            kind: "account-locked",
            to: account.email,
            name: account.fullName,
            resetLink: `${deps.storefrontUrl}/forgot-password`,
            unlockMinutes: Math.round(deps.throttle.policy.lockMs / MINUTE),
          });
        }
        throw invalidCredentials();
      }

      await deps.throttle.clear(input.email);
      if (needsRehash(account.passwordHash)) {
        await deps.repo.updatePasswordHash(account.id, await hashPassword(input.password));
      }
      // Session fixation: a sign-in always gets a brand-new session ID (§5.1).
      if (previousToken) await deps.sessions.destroy(previousToken);
      const { token, record } = await deps.sessions.create(account.id, input.rememberMe);
      return { user: toSessionUser(account), token, record };
    },

    /** The signed-in customer for a session token, or null. Disabled accounts lose access at once. */
    async authenticate(token: string): Promise<AuthenticatedSession | null> {
      const record = await deps.sessions.get(token);
      if (!record) return null;
      const account = await deps.repo.findById(record.userId);
      const passwordChangedSince =
        account?.passwordChangedAt != null &&
        account.passwordChangedAt.getTime() > record.createdAt;
      if (!isActive(account) || passwordChangedSince) {
        await deps.sessions.destroy(token);
        return null;
      }
      return { user: toSessionUser(account), record };
    },

    async logout(token: string | undefined): Promise<void> {
      if (token) await deps.sessions.destroy(token);
    },

    async logoutAll(userId: string): Promise<void> {
      await deps.sessions.destroyAllForUser(userId);
    },

    async forgotPassword(email: string): Promise<void> {
      if (!(await deps.sendLimiter.allow("password-reset", email))) return;
      defer(async () => {
        const account = await deps.repo.findByEmail(email);
        if (!isActive(account)) return;
        const token = generateToken();
        await deps.repo.createPasswordReset(
          account.id,
          hashToken(token),
          new Date(now().getTime() + PASSWORD_RESET_TTL_MS),
        );
        await sendEmail({
          kind: "password-reset",
          to: account.email,
          name: account.fullName,
          link: link("/reset-password", token),
        });
      });
    },

    async resetPassword(token: string, password: string): Promise<void> {
      // Check the new password before using up the link, so a rejected password can be retried.
      if (await deps.breachChecker.isBreached(password)) throw breachedPassword();
      const account = await deps.repo.resetPassword(
        hashToken(token),
        await hashPassword(password),
        now(),
      );
      if (!account) throw invalidToken();
      // Sessions older than the password change are already rejected by authenticate(); deleting
      // them is clean-up, so a Redis hiccup here must not fail the reset.
      try {
        await deps.sessions.destroyAllForUser(account.id);
        await deps.throttle.unlock(account.email);
      } catch (error) {
        log.warn({ err: error }, "could not clear sessions after password reset");
      }
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
