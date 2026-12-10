/**
 * Customer authentication request/response shapes (CLAUDE.md §5.1), shared by the API (validation,
 * OpenAPI) and the storefront (forms). Every request object is strict: unknown fields are rejected.
 */
import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { z } from "zod";
import { CONTROL_CHARACTERS, ZERO_WIDTH, codePoints } from "./text.ts";

export const EMAIL_MAX_LENGTH = 254;
export const NAME_MAX_LENGTH = 200;
export const PASSWORD_MIN_LENGTH = 10;
/** Bounds the Argon2 work a single request can cause. */
export const PASSWORD_MAX_LENGTH = 256;
/** Phone numbers without a + prefix are read as Indian numbers (the store sells in India, §1). */
export const DEFAULT_PHONE_COUNTRY = "IN";

/** Trimmed and lower-cased, as stored in the database. */
export function normaliseEmail(value: string): string {
  return value.trim().toLowerCase();
}

export const emailSchema = z
  .string()
  .transform((value) => normaliseEmail(value.replace(ZERO_WIDTH, "")))
  .pipe(
    z
      .email({ error: "Enter a valid email address" })
      .max(EMAIL_MAX_LENGTH, { error: "Email address is too long" }),
  );

export const fullNameSchema = z
  .string()
  .transform((value) => value.replace(ZERO_WIDTH, "").trim().replace(/\s+/g, " "))
  .pipe(
    z
      .string()
      .min(1, { error: "Enter your full name" })
      .refine((value) => codePoints(value) <= NAME_MAX_LENGTH, { error: "Name is too long" })
      .refine((value) => !CONTROL_CHARACTERS.test(value), {
        error: "Name contains characters that are not allowed",
      }),
  );

/** Accepts national (Indian) or international input; outputs E.164, e.g. +919876543210. */
export const phoneSchema = z
  .string()
  .max(32, { error: "Enter a valid phone number" })
  .transform((value, ctx) => {
    const parsed = parsePhoneNumberFromString(
      value.replace(ZERO_WIDTH, "").trim(),
      DEFAULT_PHONE_COUNTRY,
    );
    if (!parsed?.isValid()) {
      ctx.addIssue({ code: "custom", message: "Enter a valid phone number" });
      return z.NEVER;
    }
    return parsed.number;
  });

/**
 * New passwords: length rules only, no composition rules (§5.1). Never trimmed or normalised:
 * the password is exactly what the person typed. Breach checking happens on the server.
 */
export const newPasswordSchema = z
  .string()
  .refine((value) => codePoints(value) >= PASSWORD_MIN_LENGTH, {
    error: `Use at least ${String(PASSWORD_MIN_LENGTH)} characters`,
  })
  .refine((value) => codePoints(value) <= PASSWORD_MAX_LENGTH, {
    error: `Use at most ${String(PASSWORD_MAX_LENGTH)} characters`,
  });

/** Sign-in passwords: any non-empty value up to the maximum (old accounts may predate rules). */
const currentPasswordSchema = z
  .string()
  .min(1, { error: "Enter your password" })
  .refine((value) => codePoints(value) <= PASSWORD_MAX_LENGTH, { error: "Password is too long" });

/** 32 random bytes, base64url: what the API puts in verification and reset links. */
export const emailTokenSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/, { error: "This link is invalid or has expired" });

export const registerRequestSchema = z.strictObject({
  fullName: fullNameSchema,
  email: emailSchema,
  phone: phoneSchema,
  password: newPasswordSchema,
});

export const loginRequestSchema = z.strictObject({
  email: emailSchema,
  password: currentPasswordSchema,
  rememberMe: z.boolean().default(false),
});

export const verifyEmailRequestSchema = z.strictObject({ token: emailTokenSchema });
export const resendVerificationRequestSchema = z.strictObject({ email: emailSchema });
export const forgotPasswordRequestSchema = z.strictObject({ email: emailSchema });
export const resetPasswordRequestSchema = z.strictObject({
  token: emailTokenSchema,
  password: newPasswordSchema,
});

export const sessionUserSchema = z.object({
  id: z.uuid(),
  fullName: z.string(),
  email: z.string(),
  emailVerified: z.boolean(),
});

export const sessionResponseSchema = z.object({ user: sessionUserSchema });
export const messageResponseSchema = z.object({ message: z.string() });
export const csrfResponseSchema = z.object({ token: z.string() });

export type RegisterRequest = z.infer<typeof registerRequestSchema>;
export type LoginRequest = z.infer<typeof loginRequestSchema>;
export type VerifyEmailRequest = z.infer<typeof verifyEmailRequestSchema>;
export type ResendVerificationRequest = z.infer<typeof resendVerificationRequestSchema>;
export type ForgotPasswordRequest = z.infer<typeof forgotPasswordRequestSchema>;
export type ResetPasswordRequest = z.infer<typeof resetPasswordRequestSchema>;
export type SessionUser = z.infer<typeof sessionUserSchema>;
