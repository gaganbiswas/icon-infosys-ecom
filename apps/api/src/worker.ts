/**
 * Background worker process (§2, §15.1): runs BullMQ queues in their own container so slow jobs
 * never compete with requests. Currently: transactional email.
 */
import { Worker } from "bullmq";
import closeWithGrace from "close-with-grace";
import { Redis } from "ioredis";
import { createTransport } from "nodemailer";
import { pino } from "pino";
import { ConfigError, loadConfig } from "./config.ts";
import type { Config } from "./config.ts";
import { createEmailProcessor } from "./jobs/email-worker.ts";
import { loggerOptions } from "./logger.ts";
import type { EmailJob } from "./modules/notifications/emails.ts";
import { EMAIL_QUEUE } from "./modules/notifications/queue.ts";

const SHUTDOWN_DELAY_MS = 25_000;

function configOrExit(): Config {
  try {
    return loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }
}

const config = configOrExit();
const logger = pino(loggerOptions(config));

const transport = createTransport({
  host: config.smtp.host,
  port: config.smtp.port,
  // Port 465 is implicit TLS; otherwise STARTTLS, which production requires.
  secure: config.smtp.port === 465,
  requireTLS: config.env === "production",
  ...(config.smtp.user === undefined
    ? {}
    : { auth: { user: config.smtp.user, pass: config.smtp.pass ?? "" } }),
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 30_000,
});

// BullMQ workers block on Redis, so they need a connection without a per-command retry limit.
const connection = new Redis(config.redisUrl, { maxRetriesPerRequest: null });
connection.on("error", (error) => {
  logger.warn({ err: error }, "redis connection error");
});

const emailWorker = new Worker<EmailJob>(
  EMAIL_QUEUE,
  createEmailProcessor(transport, config.smtp.from),
  {
    connection,
    concurrency: 5,
  },
);
emailWorker.on("failed", (job, error) => {
  // Job data holds personal data: log only identifiers.
  logger.warn(
    { err: error, jobId: job?.id, kind: job?.name, attempt: job?.attemptsMade },
    "email failed",
  );
});
emailWorker.on("completed", (job) => {
  logger.info({ jobId: job.id, kind: job.name }, "email sent");
});

closeWithGrace({ delay: SHUTDOWN_DELAY_MS }, async ({ signal, err }) => {
  if (err) logger.error({ err }, "fatal error; shutting down");
  else logger.info({ signal }, "shutting down");
  await emailWorker.close();
  transport.close();
  await connection.quit();
});

logger.info("worker started");
