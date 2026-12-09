import { describe, expect, it, vi } from "vitest";
import { createEmailProcessor } from "../../jobs/email-worker.ts";
import { emailJobSchema, escapeHtml, renderEmail } from "./emails.ts";

describe("renderEmail", () => {
  it("includes the link in both text and HTML, and the brand name", () => {
    const email = renderEmail({
      kind: "verify-email",
      to: "anne@example.com",
      name: "Anne",
      link: "http://localhost:3000/verify-email#token=abc",
    });
    expect(email.subject).toBe("Confirm your email address | Icon Infosys");
    expect(email.text).toContain("http://localhost:3000/verify-email#token=abc");
    expect(email.html).toContain('href="http://localhost:3000/verify-email#token=abc"');
    expect(email.html).toContain("Icon Infosys");
  });

  it("escapes names so they cannot inject HTML", () => {
    const email = renderEmail({
      kind: "password-reset",
      to: "anne@example.com",
      name: `<img src=x onerror="alert(1)">`,
      link: "http://localhost:3000/reset-password#token=abc",
    });
    expect(email.html).not.toContain("<img");
    expect(email.html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });

  it("escapes every HTML-significant character", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });

  it("describes the lockout", () => {
    const email = renderEmail({
      kind: "account-locked",
      to: "anne@example.com",
      name: "Anne",
      resetLink: "http://localhost:3000/forgot-password",
      unlockMinutes: 15,
    });
    expect(email.text).toContain("15 minutes");
  });
});

describe("email processor", () => {
  it("sends the rendered email from the configured address", async () => {
    const sendMail = vi.fn(() => Promise.resolve({}));
    const process = createEmailProcessor({ sendMail }, "Icon Infosys <no-reply@localhost>");
    await process({
      data: {
        kind: "verify-email",
        to: "anne@example.com",
        name: "Anne",
        link: "http://localhost:3000/verify-email#token=abc",
      },
    });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "Icon Infosys <no-reply@localhost>",
        to: "anne@example.com",
        subject: "Confirm your email address | Icon Infosys",
      }),
    );
  });

  it("rejects malformed job data without sending", async () => {
    const sendMail = vi.fn(() => Promise.resolve({}));
    const process = createEmailProcessor({ sendMail }, "x@localhost");
    await expect(process({ data: { kind: "verify-email", to: "not-an-email" } })).rejects.toThrow();
    await expect(process({ data: { kind: "unknown" } })).rejects.toThrow();
    expect(sendMail).not.toHaveBeenCalled();
    expect(emailJobSchema.safeParse({ kind: "verify-email" }).success).toBe(false);
  });
});
