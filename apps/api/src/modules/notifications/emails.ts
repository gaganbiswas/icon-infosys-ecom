/**
 * Transactional email jobs and their content. Plain, functional templates for the auth emails;
 * Milestone 9 replaces the rendering with React Email templates (§2, §5.10).
 */
import { BRAND } from "@icon/shared/brand";
import { z } from "zod";

export const emailJobSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("verify-email"),
    to: z.email(),
    name: z.string(),
    link: z.url(),
  }),
  z.strictObject({
    kind: z.literal("password-reset"),
    to: z.email(),
    name: z.string(),
    link: z.url(),
  }),
  z.strictObject({
    kind: z.literal("account-locked"),
    to: z.email(),
    name: z.string(),
    resetLink: z.url(),
    unlockMinutes: z.number().int().positive(),
  }),
]);

export type EmailJob = z.infer<typeof emailJobSchema>;

export interface RenderedEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Escapes text for HTML element content and double-quoted attributes. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function layout(paragraphs: string[], action?: { label: string; href: string }): string {
  const body = paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("");
  const button = action
    ? `<p><a href="${escapeHtml(action.href)}">${escapeHtml(action.label)}</a></p>`
    : "";
  return `<!doctype html><html lang="en-GB"><body>${body}${button}<p>${escapeHtml(BRAND.name)}</p></body></html>`;
}

export function renderEmail(job: EmailJob): RenderedEmail {
  const greeting = `Hello ${job.name},`;
  switch (job.kind) {
    case "verify-email": {
      const lines = [
        greeting,
        `Please confirm your email address to finish setting up your ${BRAND.name} account.`,
        "This link works once and expires in 24 hours. If you did not create an account, ignore this email.",
      ];
      return {
        to: job.to,
        subject: `Confirm your email address | ${BRAND.name}`,
        text: `${lines.join("\n\n")}\n\n${job.link}\n\n${BRAND.name}`,
        html: layout(lines, { label: "Confirm email address", href: job.link }),
      };
    }
    case "password-reset": {
      const lines = [
        greeting,
        "We received a request to reset your password.",
        "This link works once and expires in 30 minutes. If you did not ask for this, ignore this email: your password stays the same.",
      ];
      return {
        to: job.to,
        subject: `Reset your password | ${BRAND.name}`,
        text: `${lines.join("\n\n")}\n\n${job.link}\n\n${BRAND.name}`,
        html: layout(lines, { label: "Reset password", href: job.link }),
      };
    }
    case "account-locked": {
      const lines = [
        greeting,
        `Sign-in to your account was paused for ${String(job.unlockMinutes)} minutes after several unsuccessful attempts.`,
        "If this was you, wait and try again. If it was not, reset your password now.",
      ];
      return {
        to: job.to,
        subject: `Unusual sign-in activity | ${BRAND.name}`,
        text: `${lines.join("\n\n")}\n\n${job.resetLink}\n\n${BRAND.name}`,
        html: layout(lines, { label: "Reset password", href: job.resetLink }),
      };
    }
  }
}
