// Add-ons, dye the first (src/domain/booking/add-ons.ts, src/domain/booking/add-on-settings.ts,
// src/routes/ops/services.add-ons.ts, docs/decisions/0430-add-ons.md): each one's usual price and minutes, a service's own
// where they differ, added and changed from the console and audited, and offered nowhere until it has both or once it is
// switched off. A second add-on is added beside dye throughout. The clock is the suite's, Monday 21 September 2026.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { addOnsFor } from "../../../src/domain/booking/add-ons.ts";
import { addAddOn } from "../../../src/domain/booking/add-on-settings.ts";
import { appFor, fakeDependencies, markDatabase, request } from "../helpers.ts";
import { auditFor, POST } from "../ops/ops-settings-fixtures.ts";

let ops: App;

const send = (path: string, method: string, body: object) =>
  request(ops, path, { method, headers: POST, body: JSON.stringify(body) });
const price = (item: string, tier: string, amount: number) =>
  send("/api/prices", "POST", { item, tier, amount, gst_percent: 5, valid_from: "2026-09-22" });
const dyeMinutes = (minutes: number) => send("/api/add-ons/dye", "PATCH", { minutes });
const SCALP = {
  name: "Scalp care",
  amount: 50_000,
  gst_percent: 5,
  minutes: 20,
  goes_with: ["service", "replacement"],
  consumable: null,
};
const on = { on: "2026-09-23", city: null };
const offered = async (kind: "consultation" | "first_fit" | "service" | "replacement", day = on) =>
  addOnsFor(env.DB, { kind, tier: "standard" }, day);

beforeEach(async () => {
  await markDatabase();
  ops = appFor("local", fakeDependencies(), {}, "ops");
});

describe("an add-on's price in the book", () => {
  it("takes the usual price under its standard tier only", async () => {
    expect((await price("add_on:dye", "standard", 80_000)).status).toBe(200);
    const answer = await price("add_on:dye", "premium", 80_000);
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: { fields: ["tier"] } });
  });

  it("takes a service's own price only for a service it goes with and the table holds", async () => {
    expect((await price("add_on:dye:service", "standard", 90_000)).status).toBe(200);
    expect((await price("add_on:dye:service", "lace", 90_000)).status).toBe(400);
    expect((await price("add_on:dye:consultation", "standard", 90_000)).status).toBe(400);
    await send("/api/add-ons", "POST", SCALP);
    expect((await price("add_on:scalp_care:first_fit", "standard", 90_000)).status).toBe(400);
  });

  it("refuses an add-on no one has added", async () => {
    const answer = await price("add_on:henna", "standard", 80_000);
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: { fields: ["item"] } });
  });
});

describe("add-ons offered with a service", () => {
  it("offers dye nowhere until it has both a price and minutes", async () => {
    expect(await offered("service")).toEqual([]);
    await price("add_on:dye", "standard", 80_000);
    expect(await offered("service")).toEqual([]);
    await dyeMinutes(30);
    expect(await offered("service")).toEqual([
      { code: "dye", name: "Dye", minutes: 30, price: { amount: 80_000, amount_ex_gst: 76_190, gst_percent: 5 } },
    ]);
  });

  it("offers each with the visits it goes with, in the order they were added", async () => {
    await price("add_on:dye", "standard", 80_000);
    await dyeMinutes(30);
    await send("/api/add-ons", "POST", SCALP);
    expect((await offered("service")).map((addOn) => addOn.code)).toEqual(["dye", "scalp_care"]);
    expect((await offered("first_fit")).map((addOn) => addOn.code)).toEqual(["dye"]);
    expect(await offered("replacement")).toMatchObject([
      { code: "dye" },
      { code: "scalp_care", name: "Scalp care", minutes: 20, price: { amount: 50_000 } },
    ]);
  });

  it("takes a service's own price and minutes before the usual ones", async () => {
    await price("add_on:dye", "standard", 80_000);
    await dyeMinutes(30);
    await price("add_on:dye:first_fit", "standard", 120_000);
    await send("/api/add-ons/dye/services/first_fit/standard/minutes", "POST", { minutes: 45 });
    expect(await offered("first_fit")).toMatchObject([{ minutes: 45, price: { amount: 120_000 } }]);
    expect(await offered("replacement")).toMatchObject([{ minutes: 30, price: { amount: 80_000 } }]);
  });

  it("is never offered on a demo, before its price applies, or once switched off", async () => {
    await price("add_on:dye", "standard", 80_000);
    await dyeMinutes(30);
    await send("/api/add-ons", "POST", SCALP);
    expect(await offered("consultation")).toEqual([]);
    expect((await offered("service", { ...on, on: "2026-09-21" })).map((addOn) => addOn.code)).toEqual(["scalp_care"]);
    await send("/api/add-ons/dye", "PATCH", { offered: false });
    expect((await offered("service")).map((addOn) => addOn.code)).toEqual(["scalp_care"]);
  });
});

interface Catalogue {
  add_ons: {
    code: string;
    name: string;
    minutes: number | null;
    goes_with: string[];
    offered: boolean;
    prices: { amount: number; valid_from: string }[];
    visits: { kind: string; tier: string; minutes: number | null; prices: { amount: number }[] }[];
  }[];
}

const listed = async (answer: Response, code: string) =>
  (await answer.json<Catalogue>()).add_ons.find((addOn) => addOn.code === code);
const details = async (action: string): Promise<unknown[]> =>
  (await auditFor(action)).results.map((entry): unknown => JSON.parse(entry.detail));

describe("add-ons in Settings, Services and fees", () => {
  it("lists dye as the migration leaves it: no minutes, no price, with every kind of visit", async () => {
    const dye = await listed(await request(ops, "/api/services"), "dye");
    expect(dye).toEqual({
      code: "dye",
      name: "Dye",
      minutes: null,
      goes_with: ["first_fit", "service", "replacement"],
      consumable: null,
      offered: true,
      prices: [],
      visits: [],
    });
  });

  it("names the kit's items an add-on may use: those still offered, by name", async () => {
    const add = (code: string, name: string, retired: string | null) =>
      env.DB.prepare(
        `INSERT INTO consumables (code, name, unit, unit_cost, reorder_kit, retired_date, created_at, updated_at)
         VALUES (?1, ?2, 'piece', 1, 0, ?3, '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z')`,
      ).bind(code, name, retired);
    await env.DB.batch([
      add("zz_serum", "Zz scalp serum", null),
      add("aa_dye", "Aa hair dye", "2026-10-01"),
      add("old_dye", "Old hair dye", "2026-09-21"),
    ]);
    const { kit } = await (await request(ops, "/api/services")).json<{ kit: { code: string; name: string }[] }>();
    const ours = kit.filter((item) => ["zz_serum", "aa_dye", "old_dye"].includes(item.code));
    expect(ours).toEqual([
      { code: "aa_dye", name: "Aa hair dye" },
      { code: "zz_serum", name: "Zz scalp serum" },
    ]);
  });

  it("adds one with its first price from today, audited", async () => {
    const answer = await send("/api/add-ons", "POST", SCALP);
    expect(answer.status).toBe(200);
    expect(await listed(answer, "scalp_care")).toMatchObject({
      name: "Scalp care",
      minutes: 20,
      goes_with: ["service", "replacement"],
      offered: true,
      prices: [{ amount: 50_000, valid_from: "2026-09-21" }],
    });
    expect(await details("add_on.add")).toEqual([
      { name: "Scalp care", minutes: 20, goes_with: "service,replacement", consumable: null },
    ]);
  });

  it("refuses a name taken or blank, minutes out of bounds, no visit, and an item not in the kit", async () => {
    await send("/api/add-ons", "POST", SCALP);
    for (const [change, field] of [
      [{ name: "scalp CARE" }, "name"],
      [{ name: " " }, "name"],
      [{ minutes: 4 }, "minutes"],
      [{ goes_with: [] }, "goes_with"],
      [{ consumable: "no-such-item" }, "consumable"],
    ] as const) {
      const answer = await send("/api/add-ons", "POST", { ...SCALP, name: "Henna", ...change });
      expect(answer.status, field).toBe(400);
      expect(await answer.json()).toMatchObject({ error: { fields: [field] } });
    }
    expect(await details("add_on.add")).toHaveLength(1);
  });

  it("refuses the name where another add took it after the look and before the write", async () => {
    const addedFirst = new Proxy(env.DB, {
      get(db, key) {
        if (key !== "batch") return Reflect.get(db, key, db) as unknown;
        return async (statements: D1PreparedStatement[]) => {
          await send("/api/add-ons", "POST", SCALP);
          return db.batch(statements);
        };
      },
    });
    const write = { actor: { kind: "staff", id: "ops@localhost" }, requestId: "r-1", now: new Date() } as const;
    expect(await addAddOn(addedFirst, { ...write, addOn: { ...SCALP, goes_with: ["service"] } })).toMatchObject({
      refused: "invalid",
      field: "name",
    });
    expect(await details("add_on.add")).toHaveLength(1);
  });

  it("changes one, audited once however often the same change is sent", async () => {
    const answer = await dyeMinutes(30);
    expect(answer.status).toBe(200);
    expect((await listed(answer, "dye"))?.minutes).toBe(30);
    await dyeMinutes(30);
    await send("/api/add-ons/dye", "PATCH", { minutes: 40, goes_with: ["service"], offered: false });
    expect(await details("add_on.change")).toEqual([
      { minutes_from: null, minutes_to: 30 },
      {
        minutes_from: 30,
        minutes_to: 40,
        goes_with_from: "first_fit,service,replacement",
        goes_with_to: "service",
        offered: false,
      },
    ]);
  });

  it("refuses a change to an add-on no one has added, or out of bounds", async () => {
    expect((await send("/api/add-ons/henna", "PATCH", { minutes: 30 })).status).toBe(404);
    for (const minutes of [4, 241]) {
      const answer = await dyeMinutes(minutes);
      expect(answer.status).toBe(400);
      expect(await answer.json()).toMatchObject({ error: { fields: ["minutes"] } });
    }
    expect((await send("/api/add-ons/dye", "PATCH", { goes_with: [] })).status).toBe(400);
    expect(await details("add_on.change")).toEqual([]);
  });

  it("sets a service's own minutes, and takes the add-on's own back with null", async () => {
    await price("add_on:dye", "standard", 80_000);
    await dyeMinutes(30);
    await send("/api/add-ons", "POST", SCALP);
    const set = await send("/api/add-ons/dye/services/first_fit/standard/minutes", "POST", { minutes: 45 });
    expect(set.status).toBe(200);
    expect((await listed(set, "dye"))?.visits).toMatchObject([{ kind: "first_fit", tier: "standard", minutes: 45 }]);
    await send("/api/add-ons/scalp_care/services/service/standard/minutes", "POST", { minutes: 25 });
    expect(await offered("service")).toMatchObject([{ minutes: 30 }, { minutes: 25 }]);
    const back = await send("/api/add-ons/dye/services/first_fit/standard/minutes", "POST", { minutes: null });
    expect((await listed(back, "dye"))?.visits).toEqual([]);
    expect(await offered("first_fit")).toMatchObject([{ minutes: 30 }]);
    expect(await details("add_on.visit_minutes")).toEqual([
      { service: "first_fit/standard", from: null, to: 45 },
      { service: "service/standard", from: null, to: 25 },
      { service: "first_fit/standard", from: 45, to: null },
    ]);
  });

  it("refuses a demo, a service it does not go with or the table does not hold, and minutes out of bounds", async () => {
    await send("/api/add-ons", "POST", SCALP);
    const minutes = (path: string, value: number) => send(`/api/add-ons/${path}/minutes`, "POST", { minutes: value });
    expect((await minutes("dye/services/consultation/standard", 30)).status).toBe(404);
    expect((await minutes("dye/services/service/lace", 30)).status).toBe(404);
    expect((await minutes("scalp_care/services/first_fit/standard", 30)).status).toBe(404);
    expect((await minutes("henna/services/service/standard", 30)).status).toBe(404);
    expect((await minutes("dye/services/service/standard", 2)).status).toBe(400);
    expect(await details("add_on.visit_minutes")).toEqual([]);
  });
});
