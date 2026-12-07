// The morning look at the stock (src/domain/inventory/stock-watch.ts; docs/decisions/0159-stock-views-and-expiry.md), as the
// cron runs it. NOW is Monday 21 September 2026, 12 noon in India; the look is due each morning from 9 am.
//
// What these hold: a place holding a lot that expires within 30 days, or has expired, is told of once, naming each lot,
// and a kit by its technician's ID alone; its alert closes once the place holds none of them; a transfer a week on its
// way is told of, and closes once settled; and a morning looked at once is not looked at again until the next.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createLogger } from "../../../src/log.ts";
import { CRON_JOBS } from "../../../src/scheduled/cron.ts";
import { runCronJobs } from "../../../src/scheduled/cron-runner.ts";
import { LOCAL_CONFIG, markDatabase } from "../helpers.ts";
import { IMRAN, working, type Working } from "../job-fixtures.ts";

let job: Working;

/** 9.30 am in India, `days` after NOW's day. */
const morning = (days = 0) => new Date(Date.parse("2026-09-21T04:00:00.000Z") + days * 86_400_000);

const MORNING_JOBS = CRON_JOBS.filter((each) => ["expiring_stock", "overdue_transfers"].includes(each.name));

const look = (at: Date) =>
  runCronJobs(MORNING_JOBS, { env, deps: { ...job.deps, now: () => at }, config: LOCAL_CONFIG, log: createLogger() });

const open = () =>
  env.DB.prepare("SELECT key FROM alerts WHERE resolved_at IS NULL AND key NOT LIKE 'low_stock%' ORDER BY key").all();

beforeEach(async () => {
  await markDatabase();
  job = await working();
  await job.opsPost("/api/consumables", { name: "Solvent", unit: "ml", sku: "bottle", sku_size: 40, sku_cost: 2000 });
  await job.opsPost("/api/stock/deliveries", {
    consumable_code: "solvent",
    quantity: 300,
    lot_code: "SV-OLD",
    expires_on: "2026-10-10",
  });
  await job.opsPost("/api/stock/deliveries", {
    consumable_code: "solvent",
    quantity: 300,
    lot_code: "SV-NEW",
    expires_on: "2027-06-30",
  });
});

describe("stock that expires soon", () => {
  it("is told of once a place, each lot named, a kit by its technician's ID, and closes once it is gone", async () => {
    await job.opsPost("/api/stock/transfers", {
      consumable_code: "solvent",
      quantity: 100,
      from: "central",
      to: IMRAN,
    });
    await look(morning());
    expect([...job.deps.alerts].sort()).toEqual([
      expect.stringContaining(
        "what expires in National warehouse within 30 days: Solvent lot SV-OLD, 5 bottles, expires 10 Oct 2026",
      ),
      expect.stringContaining(
        `what expires in technician ${IMRAN}'s kit within 30 days: Solvent lot SV-OLD, 2 bottles + 20 ml`,
      ),
    ]);
    expect(job.deps.alerts.join(" ")).not.toContain("SV-NEW");

    await job.opsPost("/api/stock/write-offs", {
      consumable_code: "solvent",
      place_id: IMRAN,
      quantity: 100,
      note: "Past its date",
    });
    await look(morning(1));
    expect((await open()).results).toEqual([{ key: "stock_expiring:central" }]);
  });

  it("is looked at once a morning: a look later that day is not due until the next", async () => {
    await look(morning());
    const told = job.deps.alerts.length;
    expect(told).toBeGreaterThan(0);
    expect(await look(new Date("2026-09-21T06:30:00.000Z"))).toEqual([]);
    expect(job.deps.alerts).toHaveLength(told);
  });
});

describe("a transfer long on its way", () => {
  it("is told of a week after it was sent, and closes once received", async () => {
    const added = await job.opsPost("/api/stock/places", {
      kind: "stockroom",
      name: "Gurgaon stockroom",
      parent_id: "central",
      city: "Gurgaon",
    });
    const room = (await added.json<{ places: { id: string; name: string }[] }>()).places.find(
      (place) => place.name === "Gurgaon stockroom",
    )?.id;
    const sent = await job.opsPost("/api/stock/transfers", {
      consumable_code: "solvent",
      quantity: 50,
      from: "central",
      to: room,
    });
    const transfer = (await sent.json<{ in_transit: { id: string }[] }>()).in_transit[0]?.id ?? "";

    await look(morning(6));
    expect((await open()).results).not.toContainEqual({ key: `transfer_overdue:${transfer}` });
    await look(morning(8));
    expect(job.deps.alerts.at(-1)).toContain(
      "1 bottle + 10 ml of Solvent sent from National warehouse to Gurgaon stockroom",
    );

    await job.opsPost(`/api/stock/transfers/${transfer}/receive`, {});
    await look(morning(9));
    expect((await open()).results).not.toContainEqual({ key: `transfer_overdue:${transfer}` });
  });

  it("is told of once for a technician's kit, and closes once all of it is in", async () => {
    await job.opsPost("/api/consumables", { name: "Gloves", unit: "box", sku_cost: 30_000 });
    await job.opsPost("/api/stock/deliveries", { consumable_code: "gloves", quantity: 5 });
    const id = crypto.randomUUID();
    const sent = await job.opsPost(`/api/technicians/${IMRAN}/kit/deliveries`, {
      id,
      kind: "kit",
      template_id: null,
      request_id: null,
      from: "central",
      lines: [
        { consumable_code: "solvent", quantity: 2 },
        { consumable_code: "gloves", quantity: 1 },
      ],
    });
    expect(sent.status).toBe(200);
    const overdue = async () =>
      (await open()).results.filter((alert) => String(alert.key).startsWith("transfer_overdue:"));

    await look(morning(8));
    expect(await overdue()).toEqual([{ key: `transfer_overdue:${id}` }]);
    expect(job.deps.alerts.filter((alert) => alert.includes("still on the way"))).toEqual([
      expect.stringContaining(`the 2 items sent from National warehouse to technician ${IMRAN}'s kit on 2026-09-21`),
    ]);

    const { results } = await env.DB.prepare("SELECT id FROM stock_transfers").all<{ id: string }>();
    const [first, second] = results.map((transfer) => transfer.id);
    await job.opsPost(`/api/stock/transfers/${first ?? ""}/send-back`);
    await look(morning(9));
    expect(await overdue()).toEqual([{ key: `transfer_overdue:${id}` }]);
    await job.opsPost(`/api/stock/transfers/${second ?? ""}/send-back`);
    await look(morning(10));
    expect(await overdue()).toEqual([]);
  });
});
