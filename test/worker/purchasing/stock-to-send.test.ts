// What is read to say what to send or order (src/domain/purchasing/stock-to-send.ts). NOW is Monday 21 September 2026,
// 12 noon in India.
//
// What these hold: a booked visit's use is asked for from the place that has it, by the India day it is needed; what is
// on its way or on an open order, a draft included, is not asked for again; a retired item is asked for by nobody; a
// fit no stock code is known for is named apart, with why; stock expired, recalled or reserved to a client's custom order is never offered,
// on its way or held, nor is one of that client's fits or that order counted with the rest; a lot is offered only for a
// visit it is still good on the day of; what a visit under way uses is offered to nobody; and a city's staff read their
// own cities alone, their own need of an order that serves another too, and no order, supplier or stock figure of a place
// out of their reach.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { toSendAndOrder } from "../../../src/domain/purchasing/stock-to-send.ts";
import { aCustomOrder, aHairProfile, aPerson, aVisit } from "../fixtures/index.ts";
import { NOW, markDatabase, request, slowBoards } from "../helpers.ts";
import { IMRAN, SAMEER, working, type Working } from "../job-fixtures.ts";
import { enforce, listStaff, opsAs, person } from "../ops/staff-fixtures.ts";

let job: Working;
const list = () => toSendAndOrder(env.DB, "2026-09-21", 28);

const visit = async (
  id: string,
  type: string,
  tier: string,
  starts: string,
  { technician, city } = { technician: IMRAN, city: "Gurgaon" },
) => {
  await aPerson({ id: `person-${id}` });
  await aVisit({
    id,
    person_id: `person-${id}`,
    type,
    tier,
    window_start: starts,
    technician_id: technician,
    technician_draft: 0,
    service_city: city,
  });
};

const drafted = (quantity: number) =>
  env.DB.batch([
    env.DB.prepare(
      `INSERT INTO suppliers (id, name, country, currency, payment_terms_days, warranty_days, created_at,
         updated_at)
       VALUES ('sup', 'Example Supplies', 'India', 'INR', 30, 0, ?1, ?1)`,
    ).bind(NOW.toISOString()),
    env.DB.prepare(
      `INSERT INTO purchase_orders (id, number, supplier_id, currency, state, drafted_by, drafted_at, updated_at)
       VALUES ('po', 1, 'sup', 'INR', 'drafted', 'test', ?1, ?1)`,
    ).bind(NOW.toISOString()),
    env.DB.prepare(
      "INSERT INTO po_lines (id, po_id, consumable_code, quantity, unit_price) VALUES ('l', 'po', 'solvent', ?1, 100)",
    ).bind(quantity),
  ]);

beforeEach(async () => {
  await markDatabase();
  job = await working();
  await env.DB.prepare("DELETE FROM appointments").run();
  await env.DB.prepare("UPDATE technicians SET city = 'Gurgaon'").run();
  await job.opsPost("/api/consumables", { name: "Solvent", unit: "ml", sku_cost: 50 });
  await job.opsPost("/api/service-usage", {
    visit_type: "service",
    tier: "standard",
    items: [{ code: "solvent", quantity: 10 }],
  });
  // 01:00 on the 24th in India, still the 23rd in UTC.
  await visit("v1", "service", "standard", "2026-09-23T19:30:00.000Z");
});

describe("what to send or order for the visits booked", () => {
  it("asks the warehouse for what a kit lacks, by the India day it is needed", async () => {
    await job.opsPost("/api/stock/deliveries", { consumable_code: "solvent", quantity: 100 });
    expect((await list()).moves).toMatchObject([
      { kind: "transfer", from: "central", to: IMRAN, amount: 10, there: 100, day: "2026-09-24", comingId: null },
    ]);
  });

  it("does not ask again for what is on its way", async () => {
    await job.opsPost("/api/stock/deliveries", { consumable_code: "solvent", quantity: 100 });
    await env.DB.prepare(
      `INSERT INTO stock_transfers (id, consumable_code, quantity, from_place, to_place, state, sent_by, sent_at)
       VALUES ('t1', 'solvent', 10, 'central', ?1, 'in_transit', 'test', ?2)`,
    )
      .bind(IMRAN, NOW.toISOString())
      .run();
    const { moves, sent } = await list();
    expect(moves).toMatchObject([{ id: "t1", comingId: "t1", day: "2026-09-24" }]);
    expect(sent.get("t1")).toEqual({ at: NOW.toISOString(), by: "test" });
  });

  it("asks for an order where no place has any, and only for the rest once some is on a draft", async () => {
    expect((await list()).moves).toMatchObject([{ kind: "order", supplierId: null, amount: 10 }]);
    await drafted(4);
    const { moves, orders } = await list();
    expect(moves).toMatchObject([
      { kind: "order", amount: 4, comingId: "po/solvent" },
      { kind: "order", amount: 6, comingId: null },
    ]);
    expect(orders.get("po/solvent")).toMatchObject({ id: "po", state: "drafted" });
  });

  it("asks for nothing of a retired item", async () => {
    await env.DB.prepare("UPDATE consumables SET retired_date = '2026-09-01' WHERE code = 'solvent'").run();
    expect((await list()).moves).toEqual([]);
  });

  it("counts an item with enough, and names a fit with no profile to match", async () => {
    await job.opsPost("/api/stock/deliveries", { consumable_code: "solvent", quantity: 100 });
    await job.opsPost("/api/stock/transfers", { consumable_code: "solvent", quantity: 10, from: "central", to: IMRAN });
    await visit("f1", "first_fit", "essential", "2026-09-25T05:30:00.000Z");
    const { moves, unmatched } = await list();
    expect(moves).toEqual([]);
    expect((await (await request(job.ops, "/api/stock/to-send")).json<{ enough: number }>()).enough).toBe(1);
    expect(unmatched).toMatchObject([
      { appointmentId: "f1", personId: "person-f1", city: "Gurgaon", why: "no_profile" },
    ]);
  });

  it("says when a fit's client has a profile that no stock code is made to", async () => {
    await visit("f1", "first_fit", "essential", "2026-09-25T05:30:00.000Z");
    await aHairProfile("person-f1");
    expect((await list()).unmatched).toMatchObject([{ appointmentId: "f1", why: "no_code" }]);
  });
});

describe("a visit under way", () => {
  const begin = (id: string) =>
    env.DB.prepare("UPDATE appointments SET status = 'in_progress' WHERE id = ?1").bind(id).run();
  const asks = async () => (await list()).moves.map(({ kind, from, to }) => ({ kind, from, to }));
  const elsewhere = { technician: SAMEER, city: "Mumbai" };

  beforeEach(async () => {
    await env.DB.prepare("UPDATE technicians SET city = 'Mumbai' WHERE id = ?1").bind(SAMEER).run();
  });

  it("keeps what it uses in its technician's kit until its use is recorded", async () => {
    await job.opsPost("/api/stock/deliveries", { consumable_code: "solvent", quantity: 10 });
    await job.opsPost("/api/stock/transfers", { consumable_code: "solvent", quantity: 10, from: "central", to: IMRAN });
    await env.DB.prepare("UPDATE appointments SET window_start = '2026-09-21T05:30:00.000Z' WHERE id = 'v1'").run();
    await visit("later", "service", "standard", "2026-09-24T05:30:00.000Z", elsewhere);
    await begin("v1");
    expect(await asks()).toEqual([{ kind: "order", from: null, to: "central" }]);
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO job_events (id, appointment_id, event_id, technician_id, kind, body, occurred_at, received_at,
           updated_at)
         VALUES ('step', 'v1', 'step', ?1, 'consumables', '{}', ?2, ?2, ?2)`,
      ).bind(IMRAN, NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO stock_movements (id, consumable_code, location, technician_id, quantity, reason, appointment_id,
           job_event_id, actor_kind, actor, created_at)
         VALUES ('used', 'solvent', 'kit', ?1, -4, 'used', 'v1', 'step', 'technician', ?1, ?2)`,
      ).bind(IMRAN, NOW.toISOString()),
    ]);
    // Six are left, too few to send: what was used is not counted off them again.
    await visit("next", "service", "standard", "2026-09-22T05:30:00.000Z");
    expect((await list()).moves).toMatchObject([
      { kind: "order", amount: 4, day: "2026-09-22" },
      { kind: "order", amount: 10, day: "2026-09-24" },
    ]);
  });

  /** Essential patches in a kit, by the day each expires, and a first fit there under way; the patches' stock code. */
  const fitting = async (...expiring: string[]) => {
    await env.DB.prepare(
      `INSERT INTO services (kind, tier, name, minutes, sort, updated_by, updated_at)
       VALUES ('first_fit', 'essential', 'Mane Man Essential', 120, 1, 'test', ?1)`,
    )
      .bind(NOW.toISOString())
      .run();
    const spec = { base_width_in: 8, base_length_in: 10, colour: "1B", grey_percent: 20, density_percent: 100 };
    const added = await job.opsPost("/api/hair-systems", { product: "essential", ...spec, unit_cost: 1_200_000 });
    const { code } = await added.json<{ code: string }>();
    for (const expires_on of expiring)
      await job.opsPost("/api/stock/deliveries", {
        consumable_code: code,
        quantity: 1,
        lot_code: expires_on,
        expires_on,
      });
    const patches = { consumable_code: code, quantity: expiring.length };
    await job.opsPost("/api/stock/transfers", { ...patches, from: "central", to: IMRAN });
    await visit("now", "first_fit", "essential", "2026-09-21T05:30:00.000Z");
    await aHairProfile("person-now");
    await begin("now");
    return code;
  };
  const labelsIn = async (kit: string) => {
    const read = await request(job.ops, `/api/stock/units?place_id=${kit}`);
    const { items } = await read.json<{ items: { units: { code: string; expires_on: string; kept: boolean }[] }[] }>();
    return (items[0]?.units ?? []).sort((a, b) => a.expires_on.localeCompare(b.expires_on));
  };
  const sendFrom = (kit: string, code: string, units?: string[], sent_with = 0) =>
    job.opsPost("/api/stock/transfers", {
      ...{ consumable_code: code, quantity: 1, from: kit, to: SAMEER, wait_for_scan: true },
      ...{ listed_at: NOW.toISOString(), sent_with, ...(units === undefined ? {} : { units }) },
    });

  it("keeps the label it is fitting, the soonest to expire, from the drawer and from a send", async () => {
    const code = await fitting("2028-06-30", "2027-06-30");
    const [first, second] = await labelsIn(IMRAN);
    expect([first?.kept, second?.kept]).toEqual([true, false]);
    const refused = await sendFrom(IMRAN, code, [first?.code ?? ""]);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: { fields: ["units"] } });
    // By number, the other goes; then none is free.
    expect((await sendFrom(IMRAN, code)).status).toBe(200);
    expect((await labelsIn(IMRAN)).map((unit) => unit.code)).toEqual([first?.code]);
    expect((await sendFrom(IMRAN, code, undefined, 1)).status).toBe(400);
  });

  it("keeps a patch never labelled that it is fitting", async () => {
    const code = await fitting("2028-06-30");
    await env.DB.batch([
      env.DB.prepare("DELETE FROM stock_unit_events"),
      env.DB.prepare("DELETE FROM stock_units WHERE consumable_code = ?1").bind(code),
    ]);
    expect((await sendFrom(IMRAN, code)).status).toBe(400);
    await env.DB.prepare("UPDATE appointments SET status = 'completed' WHERE id = 'now'").run();
    expect((await sendFrom(IMRAN, code)).status).toBe(200);
  });

  it("keeps the hair patch being fitted", async () => {
    await env.DB.prepare(
      `INSERT INTO services (kind, tier, name, minutes, sort, updated_by, updated_at)
       VALUES ('first_fit', 'essential', 'Mane Man Essential', 120, 1, 'test', ?1)`,
    )
      .bind(NOW.toISOString())
      .run();
    const spec = { base_width_in: 8, base_length_in: 10, colour: "1B", grey_percent: 20, density_percent: 100 };
    const added = await job.opsPost("/api/hair-systems", { product: "essential", ...spec, unit_cost: 1_200_000 });
    const { code } = await added.json<{ code: string }>();
    await env.DB.prepare("DELETE FROM appointments").run();
    await job.opsPost("/api/stock/deliveries", { consumable_code: code, quantity: 1 });
    await job.opsPost("/api/stock/transfers", { consumable_code: code, quantity: 1, from: "central", to: IMRAN });
    await visit("now", "first_fit", "essential", "2026-09-21T05:30:00.000Z");
    await visit("later", "first_fit", "essential", "2026-09-24T05:30:00.000Z", elsewhere);
    for (const id of ["now", "later"]) await aHairProfile(`person-${id}`);
    const before = await asks();
    expect(before).toEqual([{ kind: "order", from: null, to: "central" }]);
    await begin("now");
    expect(await asks()).toEqual(before);

    // Its patch is recorded a step before its consumables, which stay its technician's until theirs is.
    await job.opsPost("/api/service-usage", {
      visit_type: "first_fit",
      tier: "essential",
      items: [{ code: "solvent", quantity: 10 }],
    });
    await job.opsPost("/api/stock/deliveries", { consumable_code: "solvent", quantity: 10 });
    await job.opsPost("/api/stock/transfers", { consumable_code: "solvent", quantity: 10, from: "central", to: IMRAN });
    const solvent = async () =>
      (await list()).moves.filter((move) => move.code === "solvent").map(({ kind, from }) => ({ kind, from }));
    const use = async (kind: "piece" | "consumables", used: string, quantity: number) =>
      env.DB.batch([
        env.DB.prepare(
          `INSERT INTO job_events (id, appointment_id, event_id, technician_id, kind, body, occurred_at, received_at,
             updated_at)
           VALUES (?1, 'now', ?1, ?2, ?1, '{}', ?3, ?3, ?3)`,
        ).bind(kind, IMRAN, NOW.toISOString()),
        env.DB.prepare(
          `INSERT INTO stock_movements (id, consumable_code, location, technician_id, quantity, reason, appointment_id,
             job_event_id, actor_kind, actor, created_at)
           VALUES (?1, ?4, 'kit', ?2, ?5, 'used', 'now', ?1, 'technician', ?2, ?3)`,
        ).bind(kind, IMRAN, NOW.toISOString(), used, -quantity),
      ]);
    await use("piece", code, 1);
    expect(await solvent()).toEqual([{ kind: "order", from: null }]);
    // Four used of the ten expected: the six left are free to send, the other four to order.
    await use("consumables", "solvent", 4);
    expect(await solvent()).toContainEqual({ kind: "transfer", from: IMRAN });
  });
});

describe("a lot that expires inside the weeks ahead", () => {
  const deliver = (quantity: number, lot: string, expires_on: string) =>
    job.opsPost("/api/stock/deliveries", { consumable_code: "solvent", quantity, lot_code: lot, expires_on });
  const asks = async () =>
    (await list()).moves.map(({ kind, amount, day, goodOn, comingId }) => [
      ...[kind, amount, day, goodOn, comingId === null],
    ]);

  it("is offered for the visits up to its last day alone, held or on its way", async () => {
    await visit("v2", "service", "standard", "2026-10-08T05:30:00.000Z");
    await deliver(100, "SOON", "2026-09-30");
    expect(await asks()).toEqual([
      ["transfer", 10, "2026-09-24", "2026-09-24", true],
      ["order", 10, "2026-10-08", null, true],
    ]);
    await deliver(100, "GOOD", "2028-01-01");
    expect(await asks()).toEqual([
      ["transfer", 10, "2026-09-24", "2026-09-24", true],
      ["transfer", 10, "2026-10-08", null, true],
    ]);
    const { moves } = await (await request(job.ops, "/api/stock/to-send")).json<{ moves: { good_on: string }[] }>();
    expect(moves.map(({ good_on }) => good_on)).toEqual(["2026-09-24", "2026-10-18"]);
    await job.opsPost("/api/stock/transfers", {
      ...{ consumable_code: "solvent", quantity: 10, from: "central", to: IMRAN, wait_for_scan: true },
      ...{ listed_at: NOW.toISOString(), good_on: "2026-09-24" },
    });
    expect(await asks()).toEqual([
      ["transfer", 10, "2026-09-24", null, false],
      ["transfer", 10, "2026-10-08", null, true],
    ]);
  });
});

describe("stock expired or recalled", () => {
  const deliver = (quantity: number, lot: string, expires_on: string) =>
    job.opsPost("/api/stock/deliveries", { consumable_code: "solvent", quantity, lot_code: lot, expires_on });
  const recalled = (lot: string) =>
    env.DB.prepare("UPDATE stock_lots SET recalled_at = ?2 WHERE lot_code = ?1").bind(lot, NOW.toISOString()).run();
  const sent = (quantity: number) =>
    job.opsPost("/api/stock/transfers", {
      ...{ consumable_code: "solvent", quantity, from: "central", to: IMRAN, wait_for_scan: true },
      listed_at: NOW.toISOString(),
      good_on: "2026-09-24",
    });

  beforeEach(async () => {
    // Good to the end of its day: the 21st is today.
    await deliver(4, "VISIT", "2026-09-24");
    await deliver(50, "PAST", "2026-09-20");
    await deliver(50, "BACK", "2028-01-01");
    await recalled("BACK");
  });

  it("is never offered, nor counted for a visit, while On hand goes on showing it", async () => {
    expect((await list()).moves).toMatchObject([
      { kind: "transfer", from: "central", amount: 4, there: 4 },
      { kind: "order", amount: 6 },
    ]);
    const { holdings } = await (
      await request(job.ops, "/api/stock")
    ).json<{ holdings: { consumable_code: string; place_id: string; quantity: number; free: number }[] }>();
    expect(holdings.find((each) => each.consumable_code === "solvent" && each.place_id === "central")).toMatchObject({
      quantity: 104,
      free: 4,
    });
  });

  it("is not taken by a transfer sent from the list, two pressed at once included", async () => {
    expect(await (await sent(5)).json()).toMatchObject({
      error: { code: "invalid_request", fields: ["quantity.held"] },
    });
    const both = await Promise.all([sent(4), sent(4)]);
    expect(both.map((answer) => answer.status).sort()).toEqual([200, 409]);
    const { results } = await env.DB.prepare(
      "SELECT l.lot_code, b.quantity FROM stock_lot_balances b JOIN stock_lots l ON l.id = b.lot_id ORDER BY 1",
    ).all();
    expect(results).toEqual([
      { lot_code: "BACK", quantity: 50 },
      { lot_code: "PAST", quantity: 50 },
      { lot_code: "VISIT", quantity: 0 },
    ]);
  });

  it("is not counted on its way: a kit's visits still ask for their own", async () => {
    expect((await sent(4)).status).toBe(200);
    expect((await list()).moves).toMatchObject([
      { amount: 4, day: "2026-09-24" },
      { kind: "order", amount: 6 },
    ]);
    await recalled("VISIT");
    expect((await list()).moves).toMatchObject([
      { kind: "order", amount: 10, day: "2026-09-24" },
      { comingId: expect.any(String) as string, amount: 4, day: null },
    ]);
  });
});

describe("a piece made for a client", () => {
  let code: string;

  beforeEach(async () => {
    await env.DB.prepare("DELETE FROM appointments").run();
    await env.DB.prepare(
      `INSERT INTO services (kind, tier, name, minutes, sort, updated_by, updated_at)
       VALUES ('first_fit', 'essential', 'Mane Man Essential', 120, 1, 'test', ?1)`,
    )
      .bind(NOW.toISOString())
      .run();
    const spec = { base_width_in: 8, base_length_in: 10, colour: "1B", grey_percent: 20, density_percent: 100 };
    const added = await job.opsPost("/api/hair-systems", { product: "essential", ...spec, unit_cost: 1_200_000 });
    code = (await added.json<{ code: string }>()).code;
    for (const id of ["own", "other"]) {
      await visit(id, "first_fit", "essential", "2026-09-25T05:30:00.000Z");
      await aHairProfile(`person-${id}`);
    }
  });

  it("is never offered to another's fit, and its own client's fit asks for no other", async () => {
    await job.opsPost("/api/stock/deliveries", { consumable_code: code, quantity: 1 });
    expect((await list()).moves).toMatchObject([
      { kind: "transfer", code, from: "central", amount: 1, needs: [{ uses: 2 }] },
      { kind: "order", code, amount: 1 },
    ]);
    const { id } = await aCustomOrder({ person_id: "person-own" });
    await env.DB.prepare("UPDATE stock_units SET custom_order_id = ?1").bind(id).run();
    expect((await list()).moves).toMatchObject([{ kind: "order", code, amount: 1, needs: [{ uses: 1 }] }]);
  });

  it.each(["custom order", "repair"])("is not counted for another's fit on its way, kept for a %s", async (kept) => {
    await job.opsPost("/api/stock/deliveries", { consumable_code: code, quantity: 1 });
    const { id } = await aCustomOrder({ person_id: "person-own" });
    const onItsWay = (order: string | null, repair: string | null) =>
      env.DB.prepare(
        `UPDATE stock_units SET state = 'in_transit', transfer_id = 't1', place = ?1, custom_order_id = ?2,
           repair_since = ?3`,
      )
        .bind(IMRAN, order, repair)
        .run();
    await env.DB.batch([
      env.DB.prepare("DELETE FROM stock_balances WHERE consumable_code = ?1").bind(code),
      env.DB.prepare(
        `INSERT INTO stock_transfers (id, consumable_code, quantity, from_place, to_place, state, sent_by, sent_at)
         VALUES ('t1', ?1, 1, 'central', ?2, 'in_transit', 'test', ?3)`,
      ).bind(code, IMRAN, NOW.toISOString()),
    ]);
    await (kept === "repair" ? onItsWay(null, NOW.toISOString()) : onItsWay(id ?? null, null));
    expect((await list()).moves).toMatchObject([
      { kind: "order", amount: 1, comingId: null, day: "2026-09-25" },
      { comingId: "t1", amount: 1, day: null },
    ]);
    await onItsWay(null, null);
    expect((await list()).moves).toMatchObject([{ comingId: "t1", day: "2026-09-25" }]);
  });

  it("once recalled is no longer its client's to wait for", async () => {
    await job.opsPost("/api/stock/deliveries", { consumable_code: code, quantity: 1, lot_code: "L1" });
    const { id } = await aCustomOrder({ person_id: "person-own" });
    await env.DB.prepare("UPDATE stock_units SET custom_order_id = ?1").bind(id).run();
    expect((await list()).moves).toMatchObject([{ kind: "order", amount: 1 }]);
    await env.DB.prepare("UPDATE stock_lots SET recalled_at = ?1").bind(NOW.toISOString()).run();
    expect((await list()).moves).toMatchObject([{ kind: "order", amount: 2 }]);
  });

  it("answers for one of its client's fits, not for every one", async () => {
    await aCustomOrder({ person_id: "person-own" });
    await env.DB.prepare("UPDATE appointments SET person_id = 'person-own'").run();
    expect((await list()).moves).toMatchObject([{ kind: "order", code, amount: 1, needs: [{ uses: 1 }] }]);
  });

  it("is not counted as stock on order for the rest", async () => {
    const { id } = await aCustomOrder({ person_id: "person-own" });
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO purchase_orders (id, number, supplier_id, currency, state, drafted_by, drafted_at, updated_at)
         VALUES ('po', 1, 'sup-custom-orders', 'USD', 'drafted', 'test', ?1, ?1)`,
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO po_lines (id, po_id, consumable_code, quantity, unit_price, custom_order_id)
         VALUES ('l', 'po', ?1, 1, 100, ?2)`,
      ).bind(code, id),
    ]);
    expect((await list()).moves).toMatchObject([{ kind: "order", code, amount: 1, comingId: null }]);
    await env.DB.prepare("UPDATE po_lines SET custom_order_id = NULL").run();
    expect((await list()).moves).toMatchObject([{ kind: "order", code, amount: 1, comingId: `po/${code}` }]);
  });
});

describe("a city's own staff", () => {
  interface Read {
    moves: { id: string; needed_on: string | null; need: { city: string | null } | null }[];
    unmatched: { appointment_id: string }[];
    enough: number;
  }
  const read = async (app: Working["ops"]) => (await request(app, "/api/stock/to-send")).json<Read>();
  const mumbai = { technician: SAMEER, city: "Mumbai" };

  const onItsWay = (id: string, from: string, to: string) =>
    env.DB.prepare(
      `INSERT INTO stock_transfers (id, consumable_code, quantity, from_place, to_place, state, sent_by, sent_at)
       VALUES (?1, 'spare', 1, ?2, ?3, 'in_transit', 'test', ?4)`,
    )
      .bind(id, from, to, NOW.toISOString())
      .run();

  it("read their own cities' needs, fits and items with enough, and what is on its way to or from them", async () => {
    await env.DB.prepare("UPDATE technicians SET city = 'Mumbai' WHERE id = ?1").bind(SAMEER).run();
    await job.opsPost("/api/consumables", { name: "Spare", unit: "ml", sku_cost: 50 });
    await visit("v2", "service", "standard", "2026-09-24T05:30:00.000Z", mumbai);
    await visit("f1", "first_fit", "essential", "2026-09-25T05:30:00.000Z");
    await visit("f2", "first_fit", "essential", "2026-09-25T05:30:00.000Z", mumbai);
    await onItsWay("out", IMRAN, SAMEER);
    await onItsWay("theirs", "central", SAMEER);

    const all = await read(job.ops);
    expect(all.moves.map((move) => move.need?.city ?? move.id).sort()).toEqual(["Gurgaon", "Mumbai", "out", "theirs"]);
    expect(all.unmatched.map((fit) => fit.appointment_id).sort()).toEqual(["f1", "f2"]);

    await listStaff("head@maneman.in", ["supply_chain:view:city:Gurgaon"]);
    await enforce();
    const own = await read(opsAs(person("head@maneman.in")));
    expect(own.moves.map((move) => move.need?.city ?? move.id).sort()).toEqual(["Gurgaon", "out"]);
    expect(own.unmatched.map((fit) => fit.appointment_id)).toEqual(["f1"]);
    expect(own.enough).toBe(0);
  });

  it("see beside Stock how many moves still wait in their own cities, none of those on their way", async () => {
    await env.DB.prepare("UPDATE technicians SET city = 'Mumbai' WHERE id = ?1").bind(SAMEER).run();
    await visit("v2", "service", "standard", "2026-09-24T05:30:00.000Z", mumbai);
    const badge = async (app: Working["ops"], query = "", bindings: Partial<Env> = {}) => {
      const answer = await request(app, `/api/tasks${query}`, undefined, bindings);
      return (await answer.json<{ stock_to_send: number | null }>()).stock_to_send;
    };
    expect(await badge(job.ops)).toBe(2);
    // As the tab lists them, whatever city the console is on.
    expect(await badge(job.ops, "?city=Mumbai")).toBe(2);
    await drafted(4);
    // One is part on order: it waits for the rest alone.
    expect(await badge(job.ops)).toBe((await read(job.ops)).moves.length - 1);
    // One that cannot be counted leaves the board as it is.
    expect(await badge(job.ops, "", { DB: slowBoards(env.DB, "FROM supplier_items") })).toBeNull();
    await listStaff("head@maneman.in", ["supply_chain:view:city:Gurgaon"]);
    await listStaff("care@maneman.in", ["customer_care:view:national"]);
    await enforce();
    expect(await badge(opsAs(person("head@maneman.in")))).toBe(1);
    expect(await badge(opsAs(person("care@maneman.in")))).toBe(0);
  });

  it("read their own need of an order that serves another city too", async () => {
    await env.DB.prepare("UPDATE technicians SET city = 'Mumbai' WHERE id = ?1").bind(SAMEER).run();
    await visit("v2", "service", "standard", "2026-09-26T05:30:00.000Z", mumbai);
    await drafted(1);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM po_lines"),
      env.DB.prepare("DELETE FROM purchase_orders"),
      env.DB.prepare(
        `INSERT INTO supplier_items (supplier_id, consumable_code, unit_price, pack_size, minimum_order, lead_time_days,
           gst_percent, updated_at) VALUES ('sup', 'solvent', 100, 1, 100, 7, 18, ?1)`,
      ).bind(NOW.toISOString()),
    ]);
    await listStaff("head@maneman.in", ["supply_chain:view:city:Gurgaon"]);
    await listStaff("west@maneman.in", ["supply_chain:view:city:Mumbai"]);
    await enforce();
    const order = { needed_on: "2026-09-24", need: { city: "Gurgaon" } };
    expect((await read(job.ops)).moves).toMatchObject([order]);
    expect((await read(opsAs(person("head@maneman.in")))).moves).toMatchObject([order]);
    expect((await read(opsAs(person("west@maneman.in")))).moves).toMatchObject([
      { needed_on: "2026-09-26", need: { city: "Mumbai" } },
    ]);
  });

  describe("are told no order, supplier or stock figure of a place out of their reach", () => {
    type Row = Record<string, unknown> & { id: string };
    const lists = async () => {
      await listStaff("head@maneman.in", ["supply_chain:view:city:Gurgaon"]);
      await enforce();
      const whole = async (app: Working["ops"]) =>
        (await request(app, "/api/stock/to-send")).json<{ moves: Row[]; refills: { moves: Row[] }[] }>();
      return { all: await whole(job.ops), own: await whole(opsAs(person("head@maneman.in"))) };
    };
    const supplies = () =>
      env.DB.prepare(
        `INSERT INTO supplier_items (supplier_id, consumable_code, unit_price, pack_size, minimum_order, lead_time_days,
           gst_percent, updated_at) VALUES ('sup', 'solvent', 100, 1, 60, 7, 18, ?1)`,
      )
        .bind(NOW.toISOString())
        .run();
    const need = { city: "Gurgaon", has: 0, uses: 10 };
    const blank = { supplier: null, amount: null, there: null, lead_days: null, sent: null, order: null };

    it("of an order on its way or still to be placed", async () => {
      await drafted(4);
      await supplies();
      const { all, own } = await lists();
      expect(all.moves).toMatchObject([
        { amount: 4, supplier: { id: "sup" }, order: { id: "po", number: 1, drafted_by: "test" }, kept_back: null },
        { amount: 60, supplier: { id: "sup" }, lead_days: 7, order: null, kept_back: null },
      ]);
      const to = { id: "central" };
      expect(own.moves).toMatchObject([
        { ...blank, to, needed_on: "2026-09-24", need, kept_back: "on_order" },
        { ...blank, to, needed_on: "2026-09-24", need, kept_back: "to_order" },
      ]);
      expect(JSON.stringify(own)).not.toMatch(/\bsup\b|\bpo\b|Example Supplies/);
      expect(new Set(own.moves.map(({ id }) => id)).size).toBe(2);
    });

    it("of an item no supplier lists, but that none does", async () => {
      const { own } = await lists();
      expect(own.moves).toMatchObject([{ ...blank, kind: "order", kept_back: null }]);
    });

    it("of a transfer, but where it leaves and what is on its way to them", async () => {
      await job.opsPost("/api/stock/deliveries", { consumable_code: "solvent", quantity: 100 });
      await job.opsPost("/api/consumables", { name: "Spare", unit: "ml", sku_cost: 50 });
      await onItsWay("theirs", "central", IMRAN);
      const { all, own } = await lists();
      const from = { id: "central" };
      expect(all.moves).toMatchObject([
        { from, amount: 10, there: 100 },
        { from, amount: 1 },
      ]);
      expect(own.moves).toMatchObject([
        { from, amount: 10, there: null, need },
        { id: "theirs", from, amount: 1, sent: { transfer_id: "theirs", by: "test" } },
      ]);
    });

    it("of what is to be sent between two places that are not theirs", async () => {
      await job.opsPost("/api/stock/places", { kind: "hub", name: "North hub", parent_id: "central", zone: "NCR" });
      await job.opsPost("/api/stock/deliveries", { consumable_code: "solvent", quantity: 100 });
      await env.DB.prepare("UPDATE appointments SET technician_id = NULL").run();
      const { all, own } = await lists();
      const hub = { from: { id: "central" }, to: { name: "North hub" } };
      expect(all.moves).toMatchObject([{ ...hub, amount: 10, there: 100 }]);
      expect(own.moves).toMatchObject([{ ...hub, amount: null, there: null, need: { of: "city", has: 0, uses: 10 } }]);
    });

    it("of what is on its way between two places that are not theirs", async () => {
      await job.opsPost("/api/stock/places", { kind: "hub", name: "North hub", parent_id: "central", zone: "NCR" });
      const hub = await env.DB.prepare("SELECT id FROM stock_places WHERE kind = 'hub'").first<{ id: string }>();
      await env.DB.prepare(
        `INSERT INTO stock_transfers (id, consumable_code, quantity, from_place, to_place, state, sent_by, sent_at)
         VALUES ('hubs', 'solvent', 40, 'central', ?1, 'in_transit', 'test', ?2)`,
      )
        .bind(hub?.id, NOW.toISOString())
        .run();
      const { all, own } = await lists();
      expect(all.moves).toMatchObject([{ id: "hubs", amount: 40, sent: { by: "test" } }]);
      expect(own.moves).toMatchObject([{ id: "hubs", amount: null, sent: { by: null }, need }]);
    });

    it("of what lifts a low place of theirs", async () => {
      await env.DB.prepare("DELETE FROM appointments").run();
      await env.DB.prepare("UPDATE consumables SET reorder_kit = 20 WHERE code = 'solvent'").run();
      await drafted(1);
      await env.DB.prepare("DELETE FROM po_lines").run();
      await supplies();
      const { all, own } = await lists();
      const asked = (list: typeof all) => list.refills.flatMap(({ moves }) => moves);
      expect(asked(all)).toContainEqual(
        expect.objectContaining({ amount: 60, supplier: expect.anything() as unknown }),
      );
      const order = { ...blank, kind: "order", kept_back: "to_order" };
      expect(asked(own)).toMatchObject([order, order]);
    });
  });

  it("count as enough only what their own visits use", async () => {
    await env.DB.prepare("UPDATE technicians SET city = 'Mumbai' WHERE id = ?1").bind(SAMEER).run();
    await job.opsPost("/api/stock/deliveries", { consumable_code: "solvent", quantity: 100 });
    await job.opsPost("/api/stock/transfers", { consumable_code: "solvent", quantity: 10, from: "central", to: IMRAN });
    await listStaff("head@maneman.in", ["supply_chain:view:city:Gurgaon"]);
    await listStaff("west@maneman.in", ["supply_chain:view:city:Mumbai"]);
    await enforce();
    expect((await read(opsAs(person("head@maneman.in")))).enough).toBe(1);
    expect((await read(opsAs(person("west@maneman.in")))).enough).toBe(0);
  });

  it.each([
    ["once it is allotted to them", 0],
    ["and one drafted to them, where its own city keeps no stock", 1],
  ])("count a visit where its technician's kit is, %s", async (_, draft) => {
    await env.DB.prepare("DELETE FROM appointments").run();
    await visit("v2", "service", "standard", "2026-09-24T05:30:00.000Z", { technician: IMRAN, city: "Mumbai" });
    await env.DB.prepare("UPDATE appointments SET technician_draft = ?1").bind(draft).run();
    await job.opsPost("/api/stock/deliveries", { consumable_code: "solvent", quantity: 100 });
    await job.opsPost("/api/stock/transfers", { consumable_code: "solvent", quantity: 10, from: "central", to: IMRAN });
    await listStaff("head@maneman.in", ["supply_chain:view:city:Gurgaon"]);
    await listStaff("west@maneman.in", ["supply_chain:view:city:Mumbai"]);
    await enforce();
    expect((await read(opsAs(person("head@maneman.in")))).enough).toBe(1);
    expect((await read(opsAs(person("west@maneman.in")))).enough).toBe(0);
  });
});

describe("a place that is low or out", () => {
  const kits = (quantity: number) =>
    [IMRAN, SAMEER].sort().map((place) => ({
      code: "solvent",
      place,
      moves: [{ kind: "transfer", from: "central", to: place, amount: quantity, day: null }],
    }));

  beforeEach(async () => {
    await env.DB.prepare("DELETE FROM appointments").run();
    await env.DB.prepare("UPDATE consumables SET reorder_kit = 20 WHERE code = 'solvent'").run();
    await job.opsPost("/api/stock/deliveries", { consumable_code: "solvent", quantity: 100 });
  });
  const refills = async () => {
    const all = (await list()).refills.filter(({ code }) => code === "solvent");
    return all.sort((a, b) => a.place.localeCompare(b.place));
  };

  it("is to be sent what lifts it above the level of its kind of place", async () => {
    expect(await refills()).toMatchObject(kits(21));
  });

  it("is to be sent nothing of a tool, or of a retired item", async () => {
    await env.DB.prepare("UPDATE consumables SET tool = 1 WHERE code = 'solvent'").run();
    expect(await refills()).toEqual([]);
    await env.DB.prepare("UPDATE consumables SET tool = 0, retired_date = '2026-09-01' WHERE code = 'solvent'").run();
    expect(await refills()).toEqual([]);
  });

  it("is read by its own city's staff", async () => {
    await env.DB.prepare("UPDATE technicians SET city = 'Mumbai' WHERE id = ?1").bind(SAMEER).run();
    await listStaff("head@maneman.in", ["supply_chain:view:city:Gurgaon"]);
    await enforce();
    const read = async (app: Working["ops"]) => {
      const answer = await request(app, "/api/stock/to-send");
      const body = await answer.json<{ refills: { place_id: string; consumable_code: string }[] }>();
      return body.refills.filter((each) => each.consumable_code === "solvent").map((each) => each.place_id);
    };
    expect((await read(job.ops)).sort()).toEqual([IMRAN, SAMEER].sort());
    expect(await read(opsAs(person("head@maneman.in")))).toEqual([IMRAN]);
  });
});
