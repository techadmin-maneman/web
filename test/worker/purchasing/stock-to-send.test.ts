// What is read to say what to send or order (src/domain/purchasing/stock-to-send.ts). NOW is Monday 21 September 2026,
// 12 noon in India.
//
// What these hold: a booked visit's use is asked for from the place that has it, by the India day it is needed; what is
// on its way or on an open order, a draft included, is not asked for again; a retired item is asked for by nobody; and
// a fit whose client has no profile is named apart.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { toSendAndOrder } from "../../../src/domain/purchasing/stock-to-send.ts";
import { NOW, markDatabase, request } from "../helpers.ts";
import { IMRAN, working, type Working } from "../job-fixtures.ts";

let job: Working;
const list = () => toSendAndOrder(env.DB, "2026-09-21", 28);

const visit = (id: string, type: string, tier: string, starts: string) =>
  env.DB.batch([
    env.DB.prepare("INSERT INTO people (id, created_at, mobile_e164, name) VALUES (?1, ?2, ?3, 'A client')").bind(
      `person-${id}`,
      NOW.toISOString(),
      id === "v1" ? "+919810077777" : "+919810077778",
    ),
    env.DB.prepare(
      `INSERT INTO appointments (id, fsm_id, person_id, type, tier, status, window_start, window_end, technician_id,
         technician_draft, service_city, service_pincode, synced_at)
       VALUES (?1, ?1, ?2, ?3, ?4, 'scheduled', ?5, ?5, ?6, 0, 'Gurgaon', '122018', ?7)`,
    ).bind(id, `person-${id}`, type, tier, starts, IMRAN, NOW.toISOString()),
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
