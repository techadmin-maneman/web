// Dye's price and length (src/domain/booking/dye.ts, docs/decisions/0428-dye.md): the usual ones, a service's own where
// they differ, and nowhere offered until both are set. The clock is the suite's, Monday 21 September 2026.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { dyeFor } from "../../../src/domain/booking/dye.ts";
import { appFor, fakeDependencies, markDatabase, request } from "../helpers.ts";
import { POST } from "../ops/ops-settings-fixtures.ts";

let ops: App;

const price = (item: string, tier: string, amount: number) =>
  request(ops, "/api/prices", {
    method: "POST",
    headers: POST,
    body: JSON.stringify({ item, tier, amount, gst_percent: 5, valid_from: "2026-09-22" }),
  });
const usualMinutes = (minutes: number) =>
  env.DB.prepare(
    "INSERT INTO dye_minutes (id, minutes, updated_by, updated_at) VALUES (1, ?1, 'ops@localhost', '2026-09-21T06:30:00Z')",
  )
    .bind(minutes)
    .run();
const on = { tier: "standard", on: "2026-09-23", city: null };

beforeEach(async () => {
  await markDatabase();
  ops = appFor("local", fakeDependencies(), {}, "ops");
});

describe("dye's price in the book", () => {
  it("takes the usual price under its standard tier only", async () => {
    expect((await price("dye", "standard", 80_000)).status).toBe(200);
    const answer = await price("dye", "premium", 80_000);
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: { fields: ["tier"] } });
  });

  it("takes a service's own price only for a service the table holds", async () => {
    expect((await price("dye_service", "standard", 90_000)).status).toBe(200);
    const answer = await price("dye_service", "lace", 90_000);
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: { fields: ["tier"] } });
  });
});

describe("dye on a service", () => {
  it("is offered nowhere until it has both a price and minutes", async () => {
    expect(await dyeFor(env.DB, { kind: "service", ...on })).toBeNull();
    await price("dye", "standard", 80_000);
    expect(await dyeFor(env.DB, { kind: "service", ...on })).toBeNull();
    await usualMinutes(30);
    expect(await dyeFor(env.DB, { kind: "service", ...on })).toEqual({
      minutes: 30,
      price: { amount: 80_000, amount_ex_gst: 76_190, gst_percent: 5 },
    });
  });

  it("takes a service's own price and minutes before the usual ones", async () => {
    await price("dye", "standard", 80_000);
    await usualMinutes(30);
    await price("dye_first_fit", "standard", 120_000);
    await env.DB.prepare("UPDATE services SET dye_minutes = 45 WHERE kind = 'first_fit' AND tier = 'standard'").run();
    expect(await dyeFor(env.DB, { kind: "first_fit", ...on })).toMatchObject({
      minutes: 45,
      price: { amount: 120_000 },
    });
    expect(await dyeFor(env.DB, { kind: "replacement", ...on })).toMatchObject({
      minutes: 30,
      price: { amount: 80_000 },
    });
  });

  it("is never offered on a demo, nor before its price applies", async () => {
    await price("dye", "standard", 80_000);
    await usualMinutes(30);
    expect(await dyeFor(env.DB, { kind: "consultation", ...on })).toBeNull();
    expect(await dyeFor(env.DB, { kind: "service", ...on, on: "2026-09-21" })).toBeNull();
  });
});
