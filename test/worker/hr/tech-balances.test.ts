// What is left of each kind on a technician's leave screen (src/routes/tech/leave.ts) waits on Frappe HR no longer than
// the phone waits for the list: the asks come back on time without it. NOW is Monday 21 September 2026.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { createStubHr } from "../../../src/providers/hr/stub.ts";
import { markDatabase } from "../helpers.ts";
import { IMRAN, working } from "../job-fixtures.ts";

interface Asks {
  requests: { id: string }[];
  balances: { casual: number; sick: number; privilege: number } | null;
}

beforeEach(async () => {
  await markDatabase();
});

it("shows the asks without what is left while Frappe takes longer than the phone waits", async () => {
  const hanging = { ...createStubHr(), balances: () => new Promise<never>(() => undefined) };
  const job = await working("service", { hr: hanging });
  await env.DB.prepare("UPDATE technicians SET hr_employee = 'HR-EMP-00002' WHERE id = ?1").bind(IMRAN).run();
  await job.post("/api/tech/leave", { from: "2026-09-26", to: "2026-09-26" }, crypto.randomUUID());
  const started = Date.now();
  const asks = await (await job.get("/api/tech/leave")).json<Asks>();
  expect(Date.now() - started).toBeLessThan(3_500);
  expect(asks.balances).toBeNull();
  expect(asks.requests).toHaveLength(1);
});
