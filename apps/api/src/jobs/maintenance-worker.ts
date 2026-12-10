/**
 * Housekeeping on a schedule. BullMQ job schedulers are idempotent by ID and run each tick on one
 * worker only (§15.1), so every replica can register them safely at start-up.
 */
import type { Job } from "bullmq";

export const MAINTENANCE_QUEUE = "maintenance";
export const PURGE_GUEST_CARTS = "purge-guest-carts";
/** Guest carts expire after 30 days; sweeping every 6 hours keeps the table small. */
export const PURGE_GUEST_CARTS_EVERY_MS = 6 * 60 * 60_000;

export interface MaintenanceDeps {
  deleteExpiredGuestCarts: (now: Date) => Promise<number>;
  now?: () => Date;
}

export function createMaintenanceProcessor({
  deleteExpiredGuestCarts,
  now = () => new Date(),
}: MaintenanceDeps) {
  return async (job: Pick<Job, "name">): Promise<{ deleted: number }> => {
    if (job.name === PURGE_GUEST_CARTS) return { deleted: await deleteExpiredGuestCarts(now()) };
    throw new Error(`Unknown maintenance job: ${job.name}`);
  };
}
