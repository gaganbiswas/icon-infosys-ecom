import { describe, expect, it } from "vitest";
import { PURGE_GUEST_CARTS, createMaintenanceProcessor } from "./maintenance-worker.ts";

describe("maintenance processor", () => {
  it("purges guest carts that expired before now", async () => {
    const now = new Date("2026-12-10T12:00:00Z");
    const seen: Date[] = [];
    const process = createMaintenanceProcessor({
      deleteExpiredGuestCarts: (at) => {
        seen.push(at);
        return Promise.resolve(3);
      },
      now: () => now,
    });
    expect(await process({ name: PURGE_GUEST_CARTS })).toEqual({ deleted: 3 });
    expect(seen).toEqual([now]);
  });

  it("fails unknown jobs loudly", async () => {
    const process = createMaintenanceProcessor({
      deleteExpiredGuestCarts: () => Promise.resolve(0),
    });
    await expect(process({ name: "mystery" })).rejects.toThrow("Unknown maintenance job");
  });
});
