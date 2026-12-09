/** Processes queued emails: validates the job, renders it and hands it to SMTP. */
import type { Job } from "bullmq";
import type { SendMailOptions } from "nodemailer";
import { emailJobSchema, renderEmail } from "../modules/notifications/emails.ts";

export interface Mailer {
  sendMail(message: SendMailOptions): Promise<unknown>;
}

export function createEmailProcessor(mailer: Mailer, from: string) {
  return async (job: Pick<Job, "data">): Promise<void> => {
    // Job data comes from Redis: never trust its shape.
    const email = renderEmail(emailJobSchema.parse(job.data));
    await mailer.sendMail({
      from,
      to: email.to,
      subject: email.subject,
      text: email.text,
      html: email.html,
    });
  };
}
