// Stock leaving a place while something else leaves it (src/domain/inventory/stock-leaving.ts;
// docs/decisions/0157-lots-and-expiry.md). NOW is Monday 21 September 2026, 12 noon in India.
//
// What these hold: two movements that each read a lot before the other wrote never take it below nothing; one that
// named the lot is refused, one that did not takes the next lot; and expired stock that moved as it was handed back
// leaves the pieces handed back with it in the kit; and a count of labelled units is saved where their lot says fewer.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { handBack } from "../../../src/domain/inventory/kit.ts";
import { sendDelivery } from "../../../src/domain/inventory/kit-deliveries.ts";
import { heldOf } from "../../../src/domain/inventory/stock-leaving.ts";
import { sendStock } from "../../../src/domain/inventory/stock-transit.ts";
import { count, writeOff } from "../../../src/domain/inventory/stock.ts";
import { racedBy } from "../booking/raced-db.ts";
import { markDatabase, NOW } from "../helpers.ts";
import { IMRAN, JOB, working, type Working } from "../job-fixtures.ts";

const BY_OPS = { actor: { kind: "staff" as const, id: "ops@localhost" }, requestId: "leaving-1", now: NOW };
const SHORT_OF_LOT = { ok: false, fields: ["quantity.lot"] };

let job: Working;

/** What the warehouse, or the place named, holds of each lot, those used up and any below nothing too. */
const lots = async (place = "central") => {
  const { results } = await env.DB.prepare(
    `SELECT l.lot_code, b.quantity FROM stock_lot_balances b JOIN stock_lots l ON l.id = b.lot_id
     WHERE b.place = ?1 ORDER BY l.lot_code`,
  )
    .bind(place)
    .all<{ lot_code: string; quantity: number }>();
  return Object.fromEntries(results.map((row) => [row.lot_code, row.quantity]));
};

const lotId = async (lot: string) =>
  (await env.DB.prepare("SELECT id FROM stock_lots WHERE lot_code = ?1").bind(lot).first<string>("id")) ?? "";

const lose =
  (lot: string, quantity: number, place = "central") =>
  async () =>
    writeOff(env.DB, { code: "solvent", place, quantity, note: "Spilt", lotId: await lotId(lot) }, BY_OPS);

/** The database, with `raced` landing between a movement's read and its write. */
const racedMovement = (raced: () => Promise<unknown>, write = "INSERT INTO stock_movements") => racedBy(raced, write);

beforeEach(async () => {
  await markDatabase();
  job = await working();
  await job.opsPost("/api/consumables", { name: "Solvent", unit: "ml", sku_cost: 50 });
  for (const [lot_code, expires_on] of [
    ["LATE", "2027-06-30"],
    ["SOON", "2026-10-31"],
  ]) {
    await job.opsPost("/api/stock/deliveries", { consumable_code: "solvent", quantity: 100, lot_code, expires_on });
  }
});

describe("two movements of one lot at once", () => {
  const named = { code: "solvent", quantity: 60, from: "central", to: IMRAN };

  it.each([
    ["a transfer", false],
    ["a transfer its technician scans in", true],
  ])("refuses %s of more than the other left of the lot it names", async (_, waitForScan) => {
    const db = racedMovement(lose("LATE", 60));
    const moved = await sendStock(db, { ...named, lotId: await lotId("LATE"), waitForScan }, BY_OPS);
    expect(moved).toMatchObject(SHORT_OF_LOT);
    expect(await lots()).toEqual({ LATE: 40, SOON: 100 });
  });

  it("refuses a write-off of more than the other left of the lot it names", async () => {
    const lost = { code: "solvent", place: "central", quantity: 60, note: "Spoilt", lotId: await lotId("LATE") };
    expect(await writeOff(racedMovement(lose("LATE", 60)), lost, BY_OPS)).toMatchObject(SHORT_OF_LOT);
    expect(await lots()).toEqual({ LATE: 40, SOON: 100 });
  });

  it("takes the rest from the next lot where none is named", async () => {
    expect(await sendStock(racedMovement(lose("SOON", 60)), named, BY_OPS)).toMatchObject({ ok: true });
    expect(await lots()).toEqual({ LATE: 80, SOON: 0 });
    expect(await lots(IMRAN)).toEqual({ LATE: 20, SOON: 40 });
  });

  it("counts again where the lots moved but the place holds as much as it did", async () => {
    const moved = async () => {
      await lose("SOON", 60)();
      await job.opsPost("/api/stock/deliveries", {
        consumable_code: "solvent",
        quantity: 60,
        lot_code: "LATE",
        expires_on: "2027-06-30",
      });
    };
    const counted = { code: "solvent", place: "central", counted: 130, note: null };
    expect(await count(racedMovement(moved), counted, BY_OPS)).toMatchObject({ ok: true });
    expect(await lots()).toEqual({ LATE: 130, SOON: 0 });
  });

  it("sends a technician's items from the next lot", async () => {
    const sending = {
      id: "delivery-1",
      technicianId: IMRAN,
      kind: "items" as const,
      templateId: null,
      requestId: null,
      from: "central",
      lines: [{ code: "solvent", quantity: 60 }],
    };
    const db = racedMovement(lose("SOON", 60), "INSERT INTO kit_deliveries");
    expect(await sendDelivery(db, sending, BY_OPS)).toMatchObject({ ok: true });
    expect(await lots()).toEqual({ LATE: 80, SOON: 0 });
  });
});

describe("a count of hair patches whose lot says fewer than the units held", () => {
  it.each([1, 0])("saves both as missing where the lot says %i, and takes the lot to nothing", async (left) => {
    await env.DB.prepare(
      `INSERT INTO services (kind, tier, name, minutes, sort, updated_by, updated_at)
       VALUES ('first_fit', 'essential', 'Mane Man Essential', 120, 1, 'test', ?1)`,
    )
      .bind(NOW.toISOString())
      .run();
    const added = await job.opsPost("/api/hair-systems", {
      product: "essential",
      base_width_in: 8,
      base_length_in: 10,
      colour: "1B",
      grey_percent: 20,
      density_percent: 100,
      unit_cost: 1_200_000,
    });
    const { code } = await added.json<{ code: string }>();
    const delivered = { consumable_code: code, quantity: 2, lot_code: "ESS-1", expires_on: "2028-03-31" };
    await job.opsPost("/api/stock/deliveries", delivered);
    // A fit that read its kit before a count marked its unit missing leaves its lot one short of the units there.
    await env.DB.batch([
      env.DB.prepare("UPDATE stock_balances SET quantity = ?1 WHERE consumable_code = ?2").bind(left, code),
      env.DB.prepare(
        "UPDATE stock_lot_balances SET quantity = ?1 WHERE lot_id = (SELECT id FROM stock_lots WHERE lot_code = 'ESS-1')",
      ).bind(left),
    ]);
    const units = async () =>
      (await env.DB.prepare("SELECT code, state FROM stock_units").all<{ code: string; state: string }>()).results;
    const missing = (await units()).map((unit) => unit.code);
    expect(missing).toHaveLength(2);
    const counted = { code, place: "central", counted: 0, note: null, missing };
    expect(await count(env.DB, counted, BY_OPS)).toMatchObject({ ok: true });
    expect((await units()).map((unit) => unit.state)).toEqual(["missing", "missing"]);
    expect((await lots())["ESS-1"]).toBe(0);
    expect(await heldOf(env.DB, code, "central")).toBe(0);
  });
});

describe("handing back expired stock that moves meanwhile", () => {
  it("is refused, and leaves the returned hair patch in the kit to hand back again", async () => {
    await job.opsPost("/api/stock/transfers", {
      consumable_code: "solvent",
      quantity: 100,
      from: "central",
      to: IMRAN,
      lot_id: await lotId("SOON"),
    });
    await env.DB.batch([
      env.DB.prepare("UPDATE stock_lots SET expires_on = '2026-09-01' WHERE lot_code = 'SOON'"),
      env.DB.prepare(
        `INSERT INTO piece_returns (id, piece_code, appointment_id, technician_id, reason, returned_at)
         VALUES ('pr-1', 'MM-STA-0000123-K', ?1, ?2, 'Base lifting', ?3)`,
      ).bind(JOB, IMRAN, NOW.toISOString()),
    ]);
    const handed = { pieces: ["MM-STA-0000123-K"], expired: true };
    const byTechnician = { ...BY_OPS, actor: { kind: "technician" as const, id: IMRAN } };
    const waiting = () => env.DB.prepare("SELECT handed_in_at FROM piece_returns").first<string>("handed_in_at");

    const refused = await handBack(racedMovement(lose("SOON", 30, IMRAN)), IMRAN, handed, byTechnician);
    expect(refused).toMatchObject({ ok: false, fields: ["expired"] });
    expect(await waiting()).toBeNull();
    expect(await lots(IMRAN)).toEqual({ SOON: 70 });

    expect(await handBack(env.DB, IMRAN, handed, byTechnician)).toEqual({ ok: true });
    expect(await waiting()).toBe(NOW.toISOString());
    expect(await lots(IMRAN)).toEqual({ SOON: 0 });
  });
});
