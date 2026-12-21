// Dye's price and length (src/domain/booking/dye.ts, src/routes/ops/services.dye.ts, docs/decisions/0428-dye.md): the usual ones,
// a service's own where they differ, set from the console and audited, and nowhere offered until both are set. The clock is the suite's, Monday 21 September 2026.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { dyeFor } from "../../../src/domain/booking/dye.ts";
import { appFor, fakeDependencies, markDatabase, request } from "../helpers.ts";
import { auditFor, POST } from "../ops/ops-settings-fixtures.ts";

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

interface Catalogue {
  dye: { minutes: number | null; prices: { amount: number }[] };
  services: { kind: string; tier: string; dye: { minutes: number | null; prices: { amount: number }[] } | null }[];
}

const post = (path: string, body: object) =>
  request(ops, path, { method: "POST", headers: POST, body: JSON.stringify(body) });
const serviceIn = (catalogue: Catalogue, kind: string) =>
  catalogue.services.find((service) => service.kind === kind && service.tier === "standard");

describe("dye's minutes, set from the console", () => {
  it("lists dye unset, and every visit dye is added to with none of its own", async () => {
    const catalogue: Catalogue = await (await request(ops, "/api/services")).json();
    expect(catalogue.dye).toMatchObject({ minutes: null, prices: [] });
    expect(serviceIn(catalogue, "first_fit")?.dye).toEqual({ minutes: null, prices: [] });
    expect(serviceIn(catalogue, "consultation")?.dye).toBeNull();
  });

  it("sets the usual minutes, audited once however often they are sent", async () => {
    const answer = await post("/api/dye/minutes", { minutes: 30 });
    expect(answer.status).toBe(200);
    expect((await answer.json<Catalogue>()).dye.minutes).toBe(30);
    await post("/api/dye/minutes", { minutes: 30 });
    await post("/api/dye/minutes", { minutes: 40 });
    const { results } = await auditFor("dye.minutes");
    expect(results.map((entry): unknown => JSON.parse(entry.detail))).toEqual([
      { from: null, to: 30 },
      { from: 30, to: 40 },
    ]);
  });

  it("refuses minutes outside 5 to 240", async () => {
    for (const minutes of [4, 241]) {
      const answer = await post("/api/dye/minutes", { minutes });
      expect(answer.status).toBe(400);
      expect(await answer.json()).toMatchObject({ error: { fields: ["minutes"] } });
    }
    expect((await auditFor("dye.minutes")).results).toEqual([]);
  });

  it("sets a package's service's own minutes, and takes the usual back with null", async () => {
    await price("dye", "standard", 80_000);
    await usualMinutes(30);
    await price("dye_first_fit", "standard", 120_000);
    const set = await post("/api/services/first_fit/standard/dye-minutes", { minutes: 45 });
    expect(set.status).toBe(200);
    expect(serviceIn(await set.json(), "first_fit")?.dye).toMatchObject({ minutes: 45, prices: [{ amount: 120_000 }] });
    expect(await dyeFor(env.DB, { kind: "first_fit", ...on })).toMatchObject({ minutes: 45 });
    const back = await post("/api/services/first_fit/standard/dye-minutes", { minutes: null });
    expect(serviceIn(await back.json(), "first_fit")?.dye?.minutes).toBeNull();
    expect(await dyeFor(env.DB, { kind: "first_fit", ...on })).toMatchObject({ minutes: 30 });
    const { results } = await auditFor("service.dye_minutes");
    expect(results.map((entry): unknown[] => [entry.subject_id, JSON.parse(entry.detail)])).toEqual([
      ["first_fit/standard", { from: null, to: 45 }],
      ["first_fit/standard", { from: 45, to: null }],
    ]);
  });

  it("refuses a demo, a service the table does not hold, and minutes out of bounds", async () => {
    expect((await post("/api/services/consultation/standard/dye-minutes", { minutes: 30 })).status).toBe(404);
    expect((await post("/api/services/service/lace/dye-minutes", { minutes: 30 })).status).toBe(404);
    expect((await post("/api/services/service/standard/dye-minutes", { minutes: 2 })).status).toBe(400);
    expect((await auditFor("service.dye_minutes")).results).toEqual([]);
  });
});
