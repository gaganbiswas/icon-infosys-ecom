/**
 * Background worker process (§2, §15.1): runs BullMQ queues in their own container so slow jobs
 * never compete with requests: transactional email and scheduled housekeeping.
 */
import { Queue, Worker } from "bullmq";
import closeWithGrace from "close-with-grace";
import { Redis } from "ioredis";
import { createTransport } from "nodemailer";
import { pino } from "pino";
import { ConfigError, loadConfig } from "./config.ts";
import type { Config } from "./config.ts";
import { createEmailProcessor } from "./jobs/email-worker.ts";
import {
  MAINTENANCE_QUEUE,
  PURGE_GUEST_CARTS,
  PURGE_GUEST_CARTS_EVERY_MS,
  createMaintenanceProcessor,
} from "./jobs/maintenance-worker.ts";
import { createCartRepo } from "./modules/cart/repo.ts";
import { createDatabase } from "./plugins/clients.ts";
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

const db = createDatabase(config);
const cartRepo = createCartRepo(db);
const maintenanceQueue = new Queue(MAINTENANCE_QUEUE, { connection });
await maintenanceQueue.upsertJobScheduler(
  PURGE_GUEST_CARTS,
  { every: PURGE_GUEST_CARTS_EVERY_MS },
  { name: PURGE_GUEST_CARTS, opts: { removeOnComplete: 100, removeOnFail: 500 } },
);
const maintenanceWorker = new Worker(
  MAINTENANCE_QUEUE,
  createMaintenanceProcessor({
    deleteExpiredGuestCarts: (now) => cartRepo.deleteExpiredGuests(now),
  }),
  { connection, concurrency: 1 },
);
maintenanceWorker.on("failed", (job, error) => {
  logger.warn({ err: error, jobId: job?.id, kind: job?.name }, "maintenance job failed");
});
maintenanceWorker.on("completed", (job, result: unknown) => {
  logger.info({ jobId: job.id, kind: job.name, result }, "maintenance job done");
});

closeWithGrace({ delay: SHUTDOWN_DELAY_MS }, async ({ signal, err }) => {
  if (err) logger.error({ err }, "fatal error; shutting down");
  else logger.info({ signal }, "shutting down");
  await Promise.all([emailWorker.close(), maintenanceWorker.close()]);
  await maintenanceQueue.close();
  transport.close();
  await db.$disconnect();
  await connection.quit();
});

logger.info("worker started");
