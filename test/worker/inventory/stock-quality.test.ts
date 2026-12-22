// Failure rates and value at risk (src/domain/inventory/stock-quality.ts, src/routes/ops/stock-quality.ts;
// docs/decisions/0188-failure-rates-and-value-at-risk.md). NOW is Monday 21 September 2026, 12 noon in India.
//
// What these hold: the pieces fitted from labelled stock are counted with those that failed, by stock code, lot and
// the technician who fitted them; and what a place will not use of a lot before it expires, at its pace over the last
// four weeks, is valued at cost, the expired written off and the rest moved to where it goes fastest.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { markDatabase, NOW, request } from "../helpers.ts";
import { IMRAN, JOB, PERSON, working, type Working } from "../job-fixtures.ts";
import { enforce, listStaff, opsAs, person } from "../ops/staff-fixtures.ts";

let job: Working;

beforeEach(async () => {
  await markDatabase();
  job = await working("first_fit");
  await env.DB.prepare(
    `INSERT INTO services (kind, tier, name, minutes, sort, updated_by, updated_at)
     VALUES ('first_fit', 'essential', 'Mane Man Essential', 120, 1, 'test', ?1)`,
  )
    .bind(NOW.toISOString())
    .run();
});

/** Someone who manages Inventory in one city alone. */
async function managerIn(city: string) {
  const email = `${city.toLowerCase()}-stock@maneman.in`;
  await enforce();
  await listStaff(email, [`supply_chain:manage:city:${city}`]);
  return opsAs(person(email));
}

/** Four labelled pieces of one hair system taken in on lot L1, by their labels. */
async function labelledStock(): Promise<string[]> {
  const added = await job.opsPost("/api/hair-systems", {
    product: "essential",
    base_width_in: 8,
    base_length_in: 10,
    colour: "1B",
    grey_percent: 20,
    density_percent: 100,
    unit_cost: 1_200_000,
  });
  const code = (await added.json<{ code: string }>()).code;
  await job.opsPost("/api/stock/deliveries", {
    consumable_code: code,
    quantity: 4,
    lot_code: "L1",
    expires_on: "2028-03-31",
  });
  const labels = await env.DB.prepare("SELECT code FROM stock_units ORDER BY code").all<{ code: string }>();
  return labels.results.map((unit) => unit.code);
}

/** Lot L1 as Harbour Hair's order brought it in, each at ?1. */
const RECEIVED = [
  `INSERT INTO suppliers (id, name, country, currency, payment_terms_days, warranty_days, created_at, updated_at)
   VALUES ('sup-1', 'Harbour Hair', 'CN', 'USD', 30, 90, ?1, ?1)`,
  `INSERT INTO purchase_orders (id, number, supplier_id, currency, state, drafted_by, drafted_at, updated_at)
   VALUES ('po-1', 1, 'sup-1', 'USD', 'received', 'ops@maneman.test', ?1, ?1)`,
  `INSERT INTO po_lines (id, po_id, consumable_code, quantity, unit_price)
   SELECT 'pol-1', 'po-1', consumable_code, 4, 12000 FROM stock_lots WHERE lot_code = 'L1' AND ?1 IS NOT NULL`,
  `INSERT INTO receipts (id, po_id, received_by, received_at, rupee_rate, rate_micro, freight_paise, duty_paise,
     clearing_paise) VALUES ('rc-1', 'po-1', 'ops@maneman.test', ?1, 8325, 83250000, 0, 0, 0)`,
  `INSERT INTO receipt_lines (id, receipt_id, po_line_id, received, damaged, qc_failed, landed_unit_paise, lot_code)
   SELECT 'rl-1', 'rc-1', 'pol-1', 4, 0, 0, 999000, 'L1' WHERE ?1 IS NOT NULL`,
];

describe("failure rates", () => {
  it("count the pieces fitted from labelled stock, and those that failed, by code, lot and technician", async () => {
    const labels = (await labelledStock()).slice(0, 2);
    await env.DB.batch(
      labels.flatMap((label, index) => [
        env.DB.prepare("UPDATE stock_units SET state = 'fitted', place = NULL WHERE code = ?1").bind(label),
        env.DB.prepare(
          `INSERT INTO pieces (id, fsm_id, person_id, piece_code, fitted_at, replacement_due_at, appointment_id, failed_at,
             synced_at)
           VALUES (?1, ?1, ?2, ?3, '2026-08-01', '2027-02-01', ?4, ?5, ?6)`,
        ).bind(`piece-${String(index)}`, PERSON, label, JOB, index === 0 ? "2026-09-01" : null, NOW.toISOString()),
      ]),
    );
    const rates = await (
      await request(job.ops, "/api/quality/failures")
    ).json<{
      by_code: { fitted: number; failed: number; rate_percent: number | null }[];
      by_lot: { name: string }[];
      by_supplier: unknown[];
      by_technician: { name: string; fitted: number; failed: number }[];
    }>();
    expect(rates.by_code).toMatchObject([{ fitted: 2, failed: 1, rate_percent: 50 }]);
    expect(rates.by_lot[0]?.name).toContain("L1");
    expect(rates.by_supplier).toEqual([]);
    expect(rates.by_technician).toMatchObject([{ name: "Imran Qureshi", fitted: 2, failed: 1 }]);
  });

  it("are the whole business's in one city, whose own technicians alone are named, and no supplier", async () => {
    const [label = ""] = await labelledStock();
    await env.DB.batch([
      ...RECEIVED.map((sql) => env.DB.prepare(sql).bind(NOW.toISOString())),
      env.DB.prepare("UPDATE technicians SET city = 'Gurgaon' WHERE id = ?1").bind(IMRAN),
      env.DB.prepare("UPDATE stock_units SET state = 'fitted', place = NULL WHERE code = ?1").bind(label),
      env.DB.prepare(
        `INSERT INTO pieces (id, fsm_id, person_id, piece_code, fitted_at, replacement_due_at, appointment_id, synced_at)
         VALUES ('piece-0', 'piece-0', ?1, ?2, '2026-08-01', '2027-02-01', ?3, ?4)`,
      ).bind(PERSON, label, JOB, NOW.toISOString()),
    ]);
    const ratesFor = async (ops: Working["ops"]) =>
      (await request(ops, "/api/quality/failures")).json<
        Record<"by_code" | "by_supplier" | "by_technician", { name: string; fitted: number }[]>
      >();
    const read = async (city: string) => ratesFor(await managerIn(city));
    expect((await ratesFor(job.ops)).by_supplier).toEqual([
      expect.objectContaining({ name: "Harbour Hair", fitted: 1 }),
    ]);
    const here = await read("Gurgaon");
    expect(here.by_supplier).toEqual([]);
    expect(here.by_technician).toEqual([expect.objectContaining({ name: "Imran Qureshi", fitted: 1 })]);
    const elsewhere = await read("Delhi");
    expect(elsewhere.by_code).toEqual(here.by_code);
    expect(elsewhere.by_code).toEqual([expect.objectContaining({ fitted: 1 })]);
    expect(elsewhere.by_technician).toEqual([]);
  });

  it("say how many must be fitted before a rate is marked, as Settings has it", async () => {
    const fewest = async () =>
      (await (await request(job.ops, "/api/quality/failures")).json<{ fewest_fitted: number }>()).fewest_fitted;
    expect(await fewest()).toBe(10);
    const value = { failure_days: 365, pace_days: 28, fewest_fitted: 5 };
    expect((await job.opsPost("/api/settings/stock_quality", { value })).status).toBe(200);
    expect(await fewest()).toBe(5);
  });

  // Of every piece fitted, how many failed for each reason (docs/decisions/0273-why-a-hair-system-failed.md).
  it("count of every piece fitted those that failed for each reason, a reworded one once and one with none left out", async () => {
    const failures: [string | null, string | null][] = [
      ["edges_lifting", "Edges lifting at the front"],
      ["edges_lifting", "Edges lifting"],
      [null, "Torn at the crown"],
      // One failed with no reason kept, from before reasons were asked.
      [null, null],
    ];
    const labels = await labelledStock();
    await env.DB.batch(
      labels.flatMap((label, index) => [
        env.DB.prepare("UPDATE stock_units SET state = 'fitted', place = NULL WHERE code = ?1").bind(label),
        env.DB.prepare(
          `INSERT INTO pieces (id, fsm_id, person_id, piece_code, fitted_at, replacement_due_at, appointment_id, failed_at,
             failure_code, failure_reason, synced_at)
           VALUES (?1, ?1, ?2, ?3, '2026-08-01', '2027-02-01', ?4, '2026-09-01', ?5, ?6, ?7)`,
        ).bind(`piece-${String(index)}`, PERSON, label, JOB, ...(failures[index] ?? [null, null]), NOW.toISOString()),
      ]),
    );
    const rates = await (
      await request(job.ops, "/api/quality/failures")
    ).json<{ by_reason: { name: string; fitted: number; failed: number }[] }>();
    expect(rates.by_reason).toMatchObject([
      { name: "Edges lifting", fitted: 4, failed: 2 },
      { name: "Torn at the crown", fitted: 4, failed: 1 },
    ]);
    // What was typed may name a client or a technician, of any city.
    const inOneCity = await (
      await request(await managerIn("Delhi"), "/api/quality/failures")
    ).json<{ by_reason: { name: string; fitted: number; failed: number }[] }>();
    expect(inOneCity.by_reason).toMatchObject([
      { name: "Edges lifting", fitted: 4, failed: 2 },
      { name: "Other", fitted: 4, failed: 1 },
    ]);
  });
});

describe("value at risk", () => {
  it("values what a place will not use before each lot expires, writing off the expired and moving the rest", async () => {
    await job.opsPost("/api/consumables", { name: "Solvent", unit: "ml", sku_cost: 50 });
    await job.opsPost("/api/stock/deliveries", {
      consumable_code: "solvent",
      quantity: 100,
      lot_code: "SOON",
      expires_on: "2026-10-01",
    });
    await job.opsPost("/api/stock/transfers", { consumable_code: "solvent", quantity: 28, from: "central", to: IMRAN });
    await job.opsPost("/api/stock/deliveries", {
      consumable_code: "solvent",
      quantity: 5,
      lot_code: "OLD",
      expires_on: "2026-10-30",
    });
    await env.DB.batch([
      env.DB.prepare("UPDATE stock_lots SET expires_on = '2026-09-01' WHERE lot_code = 'OLD'"),
      env.DB.prepare(
        `INSERT INTO job_events (id, appointment_id, event_id, technician_id, kind, body, occurred_at, received_at, updated_at)
         VALUES ('used-1', ?1, 'used-1', ?2, 'consumables', '{}', ?3, ?3, ?3)`,
      ).bind(JOB, IMRAN, NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO stock_movements (id, consumable_code, location, technician_id, quantity, reason, appointment_id,
           job_event_id, actor_kind, actor, created_at)
         VALUES ('used-1', 'solvent', 'kit', ?2, -30, 'used', ?1, 'used-1', 'technician', ?2, ?3)`,
      ).bind(JOB, IMRAN, NOW.toISOString()),
    ]);
    const risk = await (
      await request(job.ops, "/api/stock/expiry-risk")
    ).json<{
      total_value: number;
      lots: {
        place_id: string;
        lot_code: string;
        quantity: number;
        value: number;
        suggestion: string;
        move_to: string | null;
        lot_id: string;
        expires_on: string;
      }[];
    }>();
    // Stock lists the same lots, by the same days, so one near its day is on Stock's Expiring too.
    const { holdings } = await (
      await request(job.ops, "/api/stock")
    ).json<{ holdings: { place_id: string; lots: { id: string; expires_on: string | null }[] }[] }>();
    const held = holdings.flatMap((each) => each.lots.map((lot) => [lot.id, each.place_id, lot.expires_on]));
    expect(held).toEqual(expect.arrayContaining(risk.lots.map((lot) => [lot.lot_id, lot.place_id, lot.expires_on])));
    const central = risk.lots.filter((lot) => lot.place_id === "central");
    expect(central).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          lot_code: "SOON",
          unit: "ml",
          quantity: 62,
          value: 3100,
          suggestion: "move",
          move_to: "Imran Qureshi",
        }),
        expect.objectContaining({ lot_code: "OLD", quantity: 5, value: 250, suggestion: "write_off" }),
      ]),
    );
    expect(risk.total_value).toBeGreaterThanOrEqual(3350);
  });

  it("suggests a move only to a place within the caller's own city", async () => {
    await job.opsPost("/api/consumables", { name: "Solvent", unit: "ml", sku_cost: 50 });
    const lot = { consumable_code: "solvent", quantity: 100, lot_code: "SOON", expires_on: "2026-10-01" };
    await job.opsPost("/api/stock/deliveries", lot);
    const room = { id: "delhi-stockroom" };
    await env.DB.prepare(
      `INSERT INTO stock_places (id, kind, name, parent_id, city, created_by, created_at)
       VALUES (?1, 'stockroom', 'Delhi stockroom', 'central', 'Delhi', 'test', ?2)`,
    )
      .bind(room.id, NOW.toISOString())
      .run();
    const sent = await job.opsPost("/api/stock/transfers", {
      consumable_code: "solvent",
      quantity: 40,
      from: "central",
      to: room.id,
    });
    const { in_transit } = await sent.json<{ in_transit: { id: string }[] }>();
    for (const transfer of in_transit) await job.opsPost(`/api/stock/transfers/${transfer.id}/receive`, {});
    await env.DB.prepare(
      `INSERT INTO stock_movements (id, consumable_code, location, technician_id, quantity, reason, transfer_id, actor_kind, actor, created_at)
       VALUES ('out-1', 'solvent', 'kit', ?1, -30, 'transferred', 'move-1', 'staff', 'test', ?2)`,
    )
      .bind(IMRAN, NOW.toISOString())
      .run();
    const at = async (app: Working["ops"]) => {
      const res = await request(app, "/api/stock/expiry-risk");
      const { lots } = await res.json<{ lots: { place_id: string; suggestion: string; move_to: string | null }[] }>();
      return lots.filter((each) => each.place_id === room.id);
    };
    expect(await at(job.ops)).toEqual([expect.objectContaining({ suggestion: "move" })]);
    expect(await at(await managerIn("Delhi"))).toEqual([
      expect.objectContaining({ suggestion: "use_first", move_to: null }),
    ]);
  });

  it("has the place that holds a lot use it first where no other place lets it go", async () => {
    await job.opsPost("/api/consumables", { name: "Tape", unit: "strip", sku_cost: 20 });
    await job.opsPost("/api/stock/deliveries", {
      consumable_code: "tape",
      quantity: 10,
      lot_code: "T1",
      expires_on: "2026-10-31",
    });
    const risk = await (
      await request(job.ops, "/api/stock/expiry-risk")
    ).json<{
      lots: { lot_code: string; quantity: number; value: number; suggestion: string; move_to: string | null }[];
    }>();
    expect(risk.lots).toEqual([
      expect.objectContaining({ lot_code: "T1", quantity: 10, value: 200, suggestion: "use_first", move_to: null }),
    ]);
  });
});
