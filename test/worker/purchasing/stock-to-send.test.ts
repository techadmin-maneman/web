// What is read to say what to send or order (src/domain/purchasing/stock-to-send.ts). NOW is Monday 21 September 2026,
// 12 noon in India.
//
// What these hold: a booked visit's use is asked for from the place that has it, by the India day it is needed; what is
// on its way or on an open order, a draft included, is not asked for again; a retired item is asked for by nobody; a
// fit whose client has no profile is named apart; a piece reserved to a client's custom order is never offered, nor is
// that client's fit or that order counted with the rest; and a city's staff read their own cities alone.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { toSendAndOrder } from "../../../src/domain/purchasing/stock-to-send.ts";
import { aCustomOrder, aHairProfile } from "../fixtures/index.ts";
import { NOW, markDatabase, request } from "../helpers.ts";
import { IMRAN, SAMEER, working, type Working } from "../job-fixtures.ts";
import { enforce, listStaff, opsAs, person } from "../ops/staff-fixtures.ts";

let job: Working;
const list = () => toSendAndOrder(env.DB, "2026-09-21", 28);

let clients = 0;
const visit = (
  id: string,
  type: string,
  tier: string,
  starts: string,
  { technician, city } = { technician: IMRAN, city: "Gurgaon" },
) =>
  env.DB.batch([
    env.DB.prepare("INSERT INTO people (id, created_at, mobile_e164, name) VALUES (?1, ?2, ?3, 'A client')").bind(
      `person-${id}`,
      NOW.toISOString(),
      `+9198100${String(77_000 + (clients += 1))}`,
    ),
    env.DB.prepare(
      `INSERT INTO appointments (id, fsm_id, person_id, type, tier, status, window_start, window_end, technician_id,
         technician_draft, service_city, service_pincode, synced_at)
       VALUES (?1, ?1, ?2, ?3, ?4, 'scheduled', ?5, ?5, ?6, 0, ?8, '122018', ?7)`,
    ).bind(id, `person-${id}`, type, tier, starts, technician, NOW.toISOString(), city),
  ]);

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
    expect(unmatched).toMatchObject([{ appointmentId: "f1", personId: "person-f1", city: "Gurgaon" }]);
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
      { kind: "transfer", code, from: "central", amount: 1, need: { uses: 2 } },
      { kind: "order", code, amount: 1 },
    ]);
    const { id } = await aCustomOrder({ person_id: "person-own" });
    await env.DB.prepare("UPDATE stock_units SET custom_order_id = ?1").bind(id).run();
    expect((await list()).moves).toMatchObject([{ kind: "order", code, amount: 1, need: { uses: 1 } }]);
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
});
