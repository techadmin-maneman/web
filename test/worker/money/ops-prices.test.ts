// The business inputs ops set for themselves, on the ops surface
// (src/routes/ops/settings.ts, docs/decisions/0061-ops-editable-inputs.md). NOW
// is Monday 21 September 2026, 12 noon in India. Every pincode here is real
// only as a number; nothing is a person, a mobile or an address.
//
// What these hold: an empty store behaves as the committed code does, a change
// reaches the routes that read it without a deploy, a figure outside the bounds
// never lands, every change is recorded under the Access identity behind it,
// and neither ops nor a file can leave the business with nowhere to go.

import { aPackage } from "../fixtures/index.ts";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { correctPrice, lateFeeOn, priceOf, withdrawPrice } from "../../../src/domain/money/price-book.ts";
import { appFor, fakeDependencies, markDatabase, request } from "../helpers.ts";
import { POST, auditFor } from "../ops/ops-settings-fixtures.ts";

let ops: App;

const post = (path: string, body: unknown, bindings: Partial<Env> = {}) =>
  request(ops, path, { method: "POST", headers: POST, body: JSON.stringify(body) }, bindings);

beforeEach(async () => {
  await markDatabase();
  ops = appFor("local", fakeDependencies(), {}, "ops");
});

describe("the price book", () => {
  it("marks the one row that applies today, and leaves the rest past or still to come", async () => {
    await post("/api/prices", {
      item: "service",
      tier: "standard",
      amount: 250_000,
      gst_percent: 0,
      valid_from: "2026-10-01",
    });
    const body = await (
      await request(ops, "/api/prices")
    ).json<{ prices: { item: string; tier: string; valid_from: string; in_force: boolean }[] }>();
    const service = body.prices.filter((price) => price.item === "service" && price.tier === "standard");
    // The seeded rows are migrations 0016 (from January) and 0018 (from the 22nd),
    // and today is the 21st, so January's is what is charged and the other two are not.
    expect(service.filter((price) => price.in_force).map((price) => price.valid_from)).toEqual(["2026-01-01"]);
    expect(service.map((price) => price.valid_from)).toEqual(["2026-10-01", "2026-09-22", "2026-01-01"]);
  });

  // A row nothing reads is a price nobody is charged.
  it("refuses an item the book does not price", async () => {
    const answer = await post("/api/prices", {
      item: "consultaton",
      tier: "standard",
      amount: 50_000,
      gst_percent: 0,
      valid_from: "2026-09-22",
    });
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: { fields: ["item"] } });
  });

  it("refuses a price dated before today, since a visit was invoiced under the old one", async () => {
    const answer = await post("/api/prices", {
      item: "service",
      tier: "standard",
      amount: 250_000,
      gst_percent: 0,
      valid_from: "2026-09-01",
    });
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: { fields: ["valid_from"] } });
  });

  // A price from today changed what a client had been quoted that day.
  it("takes a new price from tomorrow at the earliest, and leaves today's as it was", async () => {
    const change = { item: "late_fee_first_fit", tier: "standard", amount: 600_000, gst_percent: 0 };
    const today = await post("/api/prices", { ...change, valid_from: "2026-09-21" });
    expect(today.status).toBe(400);
    expect(await today.json()).toMatchObject({ error: { code: "invalid_request", fields: ["valid_from"] } });
    expect((await auditFor("price.set")).results).toHaveLength(0);

    expect((await post("/api/prices", { ...change, valid_from: "2026-09-22" })).status).toBe(200);
    expect(await lateFeeOn(env.DB, "late_fee_first_fit", "2026-09-21")).toMatchObject({ amount_ex_gst: 400_000 });
    expect(await lateFeeOn(env.DB, "late_fee_first_fit", "2026-09-22")).toMatchObject({ amount_ex_gst: 600_000 });
  });

  // Nobody can have been quoted a price that did not exist, so a first one applies from today; once one applies
  // today, a client may have been quoted it, so the next waits for tomorrow.
  it("takes a first price from today, and a second that day only from tomorrow", async () => {
    const { hairSystem } = await aPackage({ code: "lace", name: "Lace", firstFit: 3_000_000 });
    await env.DB.prepare("DELETE FROM price_book WHERE item = 'hair_system' AND tier = ?1").bind(hairSystem).run();
    const first = { item: "hair_system", tier: hairSystem, gst_percent: 18, valid_from: "2026-09-21" };
    expect((await post("/api/prices", { ...first, amount: 3_200_000 })).status).toBe(200);
    const again = await post("/api/prices", { ...first, amount: 3_100_000 });
    expect(again.status).toBe(400);
    expect(await again.json()).toMatchObject({ error: { fields: ["valid_from"] } });
    expect((await post("/api/prices", { ...first, amount: 3_100_000, valid_from: "2026-09-22" })).status).toBe(200);
  });

  // A price written on an earlier day for today has been in force, and quoted, since midnight.
  it("refuses a price from today where one written before applies from today", async () => {
    const { hairSystem } = await aPackage({ code: "lace", name: "Lace", firstFit: 3_000_000 });
    await env.DB.prepare("UPDATE price_book SET valid_from = '2026-09-21' WHERE item = 'hair_system' AND tier = ?1")
      .bind(hairSystem)
      .run();
    const today = await post("/api/prices", {
      item: "hair_system",
      tier: hairSystem,
      amount: 3_100_000,
      gst_percent: 18,
      valid_from: "2026-09-21",
    });
    expect(today.status).toBe(400);
  });

  it("refuses part of a rupee, and a rate no GST slab reaches", async () => {
    const base = { item: "service", tier: "standard", gst_percent: 0, valid_from: "2026-09-22" };
    const partRupee = await post("/api/prices", { ...base, amount: 250_050 });
    expect(await partRupee.json()).toMatchObject({ error: { fields: ["amount"] } });
    const noSlab = await post("/api/prices", { ...base, amount: 250_000, gst_percent: 40 });
    expect(await noSlab.json()).toMatchObject({ error: { fields: ["gst_percent"] } });
  });

  // Ops set what the client pays; a round price stays round at any rate (docs/decisions/0274-gst-on.md).
  it("takes a price as the client pays it, GST included, and keeps the part before GST beside it", async () => {
    const price = { item: "service", tier: "standard", amount: 3_200_000, gst_percent: 18, valid_from: "2026-09-22" };
    expect((await post("/api/prices", price)).status).toBe(200);
    const body = await (await request(ops, "/api/prices")).json<{ prices: Record<string, unknown>[] }>();
    expect(body.prices).toContainEqual(
      expect.objectContaining({
        item: "service",
        valid_from: "2026-09-22",
        amount: 3_200_000,
        amount_ex_gst: 2_711_864,
      }),
    );
    const row = await env.DB.prepare(
      "SELECT amount_paise, amount_ex_gst FROM price_book WHERE item = 'service' AND tier = 'standard' AND valid_from = '2026-09-22'",
    ).first();
    expect(row).toEqual({ amount_paise: 3_200_000, amount_ex_gst: 2_711_864 });
  });

  // The Worker from before amounts writes only the figure before GST, while the two are deployed one after the other.
  it("reads a row changed by the Worker from before amounts by its figure before GST", async () => {
    await env.DB.prepare(
      "UPDATE price_book SET amount_ex_gst = 300000 WHERE item = 'service' AND tier = 'standard' AND valid_from = '2026-09-22'",
    ).run();
    expect(await priceOf(env.DB, "service", { on: "2026-09-22", tier: "standard" })).toEqual({
      amount_ex_gst: 300_000,
      amount: 300_000,
      gst_percent: 0,
    });
  });

  // A tier is a service now, added in the console before it is priced (docs/decisions/0085-services-ops-can-edit.md).
  it("prices a service ops added to a kind, which is how a new kind of visit is priced", async () => {
    expect((await post("/api/services", { kind: "consultation", name: "Lace" })).status).toBe(201);
    const answer = await post("/api/prices", {
      item: "consultation",
      tier: "lace",
      amount: 4_000_000,
      gst_percent: 0,
      valid_from: "2026-09-22",
    });
    expect(answer.status).toBe(200);
    const body = await answer.json<{ prices: { item: string; tier: string; amount_ex_gst: number }[] }>();
    expect(body.prices).toContainEqual(
      expect.objectContaining({ item: "consultation", tier: "lace", amount_ex_gst: 4_000_000 }),
    );
  });

  // A hair system sells at a price of its own, by its stock code (docs/decisions/0211-packages.md).
  it("prices a hair system by its stock code, and refuses a code no hair system has", async () => {
    const { hairSystem } = await aPackage({ code: "lace", name: "Lace", firstFit: 3_000_000 });
    const priced = { item: "hair_system", amount: 3_200_000, gst_percent: 18, valid_from: "2026-09-22" };
    expect((await post("/api/prices", { ...priced, tier: hairSystem })).status).toBe(200);
    const unknown = await post("/api/prices", { ...priced, tier: "hs_nothing" });
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toMatchObject({ error: { code: "invalid_request", fields: ["tier"] } });
  });

  // A price for a tier no service carries is a price nobody could ever be sold.
  it("refuses a tier no service of the kind carries, and names the box", async () => {
    const answer = await post("/api/prices", {
      item: "consultation",
      tier: "lace",
      amount: 4_000_000,
      gst_percent: 0,
      valid_from: "2026-09-22",
    });
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: { code: "invalid_request", fields: ["tier"] } });
    expect((await auditFor("price.set")).results).toHaveLength(0);
  });

  it("keeps a late fee to one figure a kind, its standard tier's", async () => {
    const fee = { item: "late_fee_first_fit", amount: 500_000, gst_percent: 0, valid_from: "2026-09-22" };
    expect((await post("/api/prices", { ...fee, tier: "standard" })).status).toBe(200);
    const answer = await post("/api/prices", { ...fee, tier: "premium" });
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ error: { fields: ["tier"] } });
  });

  it("records who set it, from what and from when", async () => {
    await post("/api/prices", {
      item: "service",
      tier: "standard",
      amount: 250_000,
      gst_percent: 0,
      valid_from: "2026-10-01",
    });
    const { results } = await auditFor("price.set");
    expect(results[0]).toMatchObject({ actor: "ops@localhost", subject_id: "service/standard" });
    expect(JSON.parse(results[0]?.detail ?? "{}")).toEqual({
      // January's row, 5% on its Rs. 2,000.
      from: 210_000,
      to: 250_000,
      gst_percent: 0,
      valid_from: "2026-10-01",
    });
  });

  // The first price of a service once was recorded as from -1.
  it("records from as null where the book had no price for it", async () => {
    await post("/api/services", { kind: "consultation", name: "Lace" });
    await post("/api/prices", {
      item: "consultation",
      tier: "lace",
      amount: 4_000_000,
      gst_percent: 0,
      valid_from: "2026-09-22",
    });
    const { results } = await auditFor("price.set");
    expect(JSON.parse(results[0]?.detail ?? "{}")).toMatchObject({ from: null, to: 4_000_000 });
  });
});

// A price set for a day still to come is a decision somebody has to be able to take back before it lands.
describe("withdrawing a price still to come", () => {
  const OCTOBER = {
    item: "service",
    tier: "standard",
    amount: 250_000,
    gst_percent: 18,
    valid_from: "2026-10-01",
  };
  const DAY = { item: OCTOBER.item, tier: OCTOBER.tier, valid_from: OCTOBER.valid_from };
  const HELD = { amount: OCTOBER.amount, gst_percent: OCTOBER.gst_percent };
  const withdraw = (row: typeof DAY & { holds?: typeof HELD }) => post("/api/prices/withdraw", row);
  const serviceRows = async () =>
    (
      await (await request(ops, "/api/prices")).json<{ prices: { item: string; tier: string; valid_from: string }[] }>()
    ).prices
      .filter((price) => price.item === "service" && price.tier === "standard")
      .map((price) => price.valid_from);

  it("takes the row out of the book, so the price before it goes on applying", async () => {
    await post("/api/prices", OCTOBER);
    const answer = await withdraw({ item: "service", tier: "standard", valid_from: "2026-10-01" });
    expect(answer.status).toBe(200);
    expect(await serviceRows()).toEqual(["2026-09-22", "2026-01-01"]);
  });

  it("records who withdrew it, and what it would have been", async () => {
    await post("/api/prices", OCTOBER);
    await withdraw({ item: "service", tier: "standard", valid_from: "2026-10-01" });
    const { results } = await auditFor("price.withdraw");
    expect(results[0]).toMatchObject({ actor: "ops@localhost", subject_id: "service/standard" });
    expect(JSON.parse(results[0]?.detail ?? "{}")).toEqual({
      amount: 250_000,
      gst_percent: 18,
      valid_from: "2026-10-01",
    });
  });

  it("refuses the price in force and a spent one, since a visit may have been invoiced under either", async () => {
    await env.DB.prepare(
      "INSERT INTO price_book (item, tier, amount_ex_gst, gst_percent, valid_from) VALUES ('service', 'standard', 250000, 18, '2026-09-21')",
    ).run();
    for (const validFrom of ["2026-01-01", "2026-09-21"]) {
      const answer = await withdraw({ item: "service", tier: "standard", valid_from: validFrom });
      expect(answer.status, validFrom).toBe(400);
      expect(await answer.json()).toMatchObject({ error: { code: "invalid_request", fields: ["valid_from"] } });
    }
    expect((await auditFor("price.withdraw")).results).toHaveLength(0);
  });

  it("answers not_found for a row the book does not hold", async () => {
    expect((await withdraw({ item: "service", tier: "standard", valid_from: "2026-12-01" })).status).toBe(404);
  });

  it("answers the price of that very day a new one wrote over, somebody else's or its own, and none where it had none", async () => {
    const replacedBy = async (amount: number) =>
      (await (await post("/api/prices", { ...OCTOBER, amount })).json<{ replaced: unknown }>()).replaced;
    expect(await replacedBy(250_000)).toBeNull();
    expect(await replacedBy(260_000)).toEqual(HELD);
    expect(await replacedBy(260_000)).toEqual({ ...HELD, amount: 260_000 });
  });

  it.each([
    ["withdrawn", () => withdraw({ ...DAY, holds: HELD })],
    [
      "corrected",
      () =>
        post("/api/prices/correct", { ...OCTOBER, amount: 240_000, was_valid_from: DAY.valid_from, was_holds: HELD }),
    ],
  ])("is %s only while it holds what was asked, or another's price set since would go", async (_name, act) => {
    const october = async () =>
      (await (await request(ops, "/api/prices")).json<{ prices: (typeof OCTOBER)[] }>()).prices.find(
        (price) => price.item === "service" && price.tier === "standard" && price.valid_from === DAY.valid_from,
      )?.amount;
    await post("/api/prices", { ...OCTOBER, amount: 270_000 });
    expect((await act()).status).toBe(404);
    expect(await october()).toBe(270_000);
    await post("/api/prices", { ...OCTOBER, gst_percent: 5 });
    expect((await act()).status).toBe(404);
    await post("/api/prices", OCTOBER);
    expect((await act()).status).toBe(200);
    expect(await october()).not.toBe(250_000);
  });

  it.each([
    ["withdrawn", withdrawPrice],
    ["corrected", correctPrice],
  ] as const)(
    "is not %s where another's price lands between the look and the write, and nothing is logged",
    async (_name, act) => {
      const theirs = () => post("/api/prices", { ...OCTOBER, amount: 270_000 });
      const db = {
        prepare: (sql: string) => env.DB.prepare(sql),
        batch: async (writes: D1PreparedStatement[]) => {
          await theirs();
          return env.DB.batch(writes);
        },
      } as unknown as D1Database;
      await post("/api/prices", OCTOBER);
      const row = { ...DAY, holds: HELD };
      const price = { ...OCTOBER, amount: 240_000 };
      const actor = { kind: "staff", id: "ops@maneman.test" } as never;
      const logged = async () =>
        (await env.DB.prepare("SELECT count(*) AS n FROM audit_log WHERE action LIKE 'price.%'").first<{ n: number }>())
          ?.n;
      const before = (await logged()) ?? 0;
      const now = { actor, requestId: "r", now: new Date("2026-09-16T06:30:00.000Z") };
      expect(await act(db, { ...now, row, was: row, price } as never)).toBe("not_found");
      expect(await logged()).toBe(before + 1);
      const held = await env.DB.prepare(
        "SELECT amount_paise FROM price_book WHERE item = 'service' AND valid_from = ?1",
      )
        .bind(DAY.valid_from)
        .all<{ amount_paise: number }>();
      expect(held.results).toEqual([{ amount_paise: 270_000 }]);
    },
  );
});
