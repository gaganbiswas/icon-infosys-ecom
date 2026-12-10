/**
 * Process entry point: load config (fail fast), create clients, serve, and shut down gracefully
 * (CLAUDE.md §15.1): stop accepting connections, finish in-flight requests, close DB/Redis, exit.
 */
import closeWithGrace from "close-with-grace";
import { pino } from "pino";
import { buildApp } from "./app.ts";
import { ConfigError, loadConfig } from "./config.ts";
import type { Config } from "./config.ts";
import { hibpChecker, noBreachCheck } from "./lib/breached-passwords.ts";
import { createStorage } from "./lib/storage.ts";
import { loggerOptions } from "./logger.ts";
import { bullEmailQueue } from "./modules/notifications/queue.ts";
import { createCache, createDatabase } from "./plugins/clients.ts";

/** Shorter than Docker's stop_grace_period (30 s) so we exit before being killed. */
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
const db = createDatabase(config);
const cache = createCache(config, (error) => {
  logger.warn({ err: error }, "redis connection error");
});
const app = await buildApp({
  config,
  db,
  cache,
  logger,
  emails: bullEmailQueue(config.redisUrl),
  breachChecker: config.passwordBreachCheck === "hibp" ? hibpChecker({ logger }) : noBreachCheck,
  storage: createStorage(config.storage),
});

closeWithGrace({ delay: SHUTDOWN_DELAY_MS }, async ({ signal, err }) => {
  if (err) {
    app.log.error({ err }, "fatal error; shutting down");
  } else {
    app.log.info({ signal }, "shutting down");
  }
  await app.close();
});

await app.listen({ host: config.host, port: config.port });
