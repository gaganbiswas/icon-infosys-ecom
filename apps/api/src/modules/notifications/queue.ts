/**
 * Email delivery is always queued (§9): requests never wait for SMTP, and failures retry with
 * exponential backoff up to 8 attempts, then stay in the failed set for admins (§15.4).
 */
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import type { EmailJob } from "./emails.ts";

export const EMAIL_QUEUE = "emails";

export interface EmailQueue {
  enqueue(job: EmailJob): Promise<void>;
  close(): Promise<void>;
}

export const EMAIL_JOB_OPTIONS = {
  attempts: 8,
  backoff: { type: "exponential", delay: 30_000 },
  // Job data holds personal data and single-use links: drop it once sent; keep failures a week.
  removeOnComplete: true,
  removeOnFail: { age: 7 * 24 * 60 * 60 },
} as const;

export function bullEmailQueue(redisUrl: string): EmailQueue {
  // Its own connection: producers fail fast (no offline queue) rather than hang a request.
  const connection = new Redis(redisUrl, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 5_000,
    commandTimeout: 2_000,
  });
  connection.on("error", () => {
    // Reported through failed enqueues and /readyz; ioredis reconnects by itself.
  });
  const queue = new Queue<EmailJob>(EMAIL_QUEUE, {
    connection,
    defaultJobOptions: EMAIL_JOB_OPTIONS,
  });
  return {
    async enqueue(job) {
      await queue.add(job.kind, job);
    },
    async close() {
      await queue.close();
      connection.disconnect();
    },
  };
}
