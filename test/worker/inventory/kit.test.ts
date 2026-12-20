// The technician's kit (src/routes/tech/kit.ts, src/domain/inventory/kit.ts; docs/decisions/0164-the-kit-screen.md). NOW is
// Monday 21 September 2026, 12 noon in India.
//
// What these hold: a top-up sent to wait for the technician's scan arrives only when they receive it, of the pieces
// they scanned, once, the rest lost only where they say so and otherwise still on its way; the kit shows what it holds by lot and label, what is coming, and its pieces to hand back, never a
// cost; and handing back marks each returned piece handed in at the kit's place and sends the expired stock there.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { markDatabase, NOW, request } from "../helpers.ts";
import { aVisit } from "../fixtures/index.ts";
import { IMRAN, JOB, PERSON, working, type Working } from "../job-fixtures.ts";

let job: Working;
let code: string;

interface Kit {
  held: { code: string; quantity: number; low: boolean; lots: { lot_code: string }[]; units: { code: string }[] }[];
  coming: { id: string; code: string; quantity: number; from: string; units: string[] }[];
  returned: { piece_code: string }[];
}

const kit = async () => (await job.get("/api/tech/kit")).json<Kit>();
const heldOf = async (of: string) => (await kit()).held.find((item) => item.code === of)?.quantity ?? 0;

beforeEach(async () => {
  await markDatabase();
  job = await working();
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
  code = (await added.json<{ code: string }>()).code;
  await job.opsPost("/api/stock/deliveries", { consumable_code: code, quantity: 2, lot_code: "HS-1" });
});

describe("a top-up that waits for the technician's scan", () => {
  it("arrives only when they receive it, of the pieces scanned, once", async () => {
    const sent = { consumable_code: code, quantity: 2, from: "central", to: IMRAN, wait_for_scan: true };
    expect((await job.opsPost("/api/stock/transfers", sent)).status).toBe(200);
    expect(await heldOf(code)).toBe(0);
    const [coming] = (await kit()).coming;
    expect(coming).toMatchObject({ code, quantity: 2, from: "National warehouse" });
    const [first = "", second = ""] = coming?.units ?? [];

    const received = await job.post(
      `/api/tech/kit/transfers/${coming?.id ?? ""}/receive`,
      { units: [first], rest: "missing" },
      "event-kit-01",
    );
    expect(received.status).toBe(200);
    const after = await received.json<Kit>();
    expect(after.held.find((item) => item.code === code)).toMatchObject({ quantity: 1, units: [{ code: first }] });
    expect(after.coming).toEqual([]);
    expect(
      await env.DB.prepare("SELECT state FROM stock_units WHERE code = ?1").bind(second).first<string>("state"),
    ).toBe("missing");

    const again = await job.post(`/api/tech/kit/transfers/${coming?.id ?? ""}/receive`, {}, "event-kit-02");
    expect(again.status).toBe(409);
  });

  it("keeps the pieces not scanned on their way unless the technician says they're missing", async () => {
    const sent = { consumable_code: code, quantity: 2, from: "central", to: IMRAN, wait_for_scan: true };
    await job.opsPost("/api/stock/transfers", sent);
    const [coming] = (await kit()).coming;
    const [first = "", second = ""] = coming?.units ?? [];
    const receipt = `/api/tech/kit/transfers/${coming?.id ?? ""}/receive`;

    const part = await (await job.post(receipt, { units: [first] }, "event-kit-01")).json<Kit>();
    expect(part.held.find((item) => item.code === code)).toMatchObject({ quantity: 1, units: [{ code: first }] });
    expect(part.coming).toMatchObject([{ id: coming?.id, quantity: 1, units: [second] }]);
    expect(
      await env.DB.prepare("SELECT state FROM stock_units WHERE code = ?1").bind(second).first<string>("state"),
    ).toBe("in_transit");

    const rest = await job.post(receipt, { units: [second] }, "event-kit-02");
    expect(rest.status).toBe(200);
    const after = await rest.json<Kit>();
    expect(after.held.find((item) => item.code === code)).toMatchObject({ quantity: 2, lots: [{ lot_code: "HS-1" }] });
    expect(after.coming).toEqual([]);
    expect(
      await env.DB.prepare("SELECT state FROM stock_transfers WHERE id = ?1")
        .bind(coming?.id ?? "")
        .first<string>("state"),
    ).toBe("received");
  });

  it("is no other technician's to receive, and a plain hand-over still arrives at once", async () => {
    await job.opsPost("/api/stock/places", {
      kind: "stockroom",
      name: "Gurgaon stockroom",
      parent_id: "central",
      city: "Gurgaon",
    });
    const room = await env.DB.prepare("SELECT id FROM stock_places WHERE kind = 'stockroom'").first<string>("id");
    await job.opsPost("/api/stock/transfers", { consumable_code: code, quantity: 1, from: "central", to: room });
    const elsewhere = await env.DB.prepare("SELECT id FROM stock_transfers").first<string>("id");
    expect((await job.post(`/api/tech/kit/transfers/${elsewhere ?? ""}/receive`, {}, "event-kit-01")).status).toBe(404);

    await job.opsPost("/api/stock/transfers", { consumable_code: code, quantity: 1, from: "central", to: IMRAN });
    expect(await heldOf(code)).toBe(1);
  });
});

describe("the kit", () => {
  it("shows what it holds by lot and label, and never a cost", async () => {
    await job.opsPost("/api/stock/transfers", { consumable_code: code, quantity: 2, from: "central", to: IMRAN });
    const response = await job.get("/api/tech/kit");
    const text = await response.clone().text();
    expect(text).not.toContain("cost");
    const [item] = (await response.json<Kit>()).held;
    expect(item).toMatchObject({ code, quantity: 2, lots: [{ lot_code: "HS-1" }] });
    expect(item?.units).toHaveLength(2);
  });
});

describe("the week ahead", () => {
  it("weighs what the visits booked from today to six days on will use against what the kit holds", async () => {
    await job.opsPost("/api/consumables", { name: "Solvent", unit: "ml", sku_cost: 50 });
    await job.opsPost("/api/service-usage", {
      visit_type: "service",
      tier: "standard",
      items: [{ code: "solvent", quantity: 10 }],
    });
    await job.opsPost("/api/stock/counts", { consumable_code: "solvent", place_id: IMRAN, counted: 4 });
    // The fixture's service today, one six days on, and one a week on, past the forecast. Those ahead are drafts,
    // fixed only the evening before (ADR 0290), and still count with whoever has them now.
    for (const days of [6, 7]) {
      await aVisit({
        person_id: PERSON,
        technician_id: IMRAN,
        window_start: new Date(NOW.getTime() + days * 24 * 60 * 60_000).toISOString(),
        technician_draft: 1,
      });
    }
    const { forecast } = await (await job.get("/api/tech/kit")).json<{ forecast: unknown[] }>();
    expect(forecast).toEqual([
      { code: "solvent", name: "Solvent", unit: "ml", sku: "ml", sku_size: 1, need: 20, have: 4, coming: 0 },
    ]);
  });

  it("counts the visits it is taken from, and each product's pieces as the evening's check reads them", async () => {
    await job.opsPost("/api/stock/transfers", { consumable_code: code, quantity: 2, from: "central", to: IMRAN });
    // The client's own product, which a replacement is fitted with, whatever its booking's tier.
    await env.DB.prepare(
      `INSERT INTO hair_profiles (id, person_id, staff, created_at, product, base_width_in, base_length_in, colour,
         grey_percent, density_percent)
       VALUES ('hp-week', ?1, 'ops@localhost', ?2, 'essential', 8, 10, '1B', 20, 100)`,
    )
      .bind(PERSON, NOW.toISOString())
      .run();
    const at = (days: number) => new Date(NOW.getTime() + days * 24 * 60 * 60_000).toISOString();
    // An Essential first fit two days on; a replacement on the standard service five days on; a consultation and fit
    // in one visit, whose client chooses at the visit; and a first fit a week on, past the forecast.
    await aVisit({
      person_id: PERSON,
      technician_id: IMRAN,
      type: "first_fit",
      tier: "essential",
      window_start: at(2),
    });
    await aVisit({ person_id: PERSON, technician_id: IMRAN, type: "replacement", tier: null, window_start: at(5) });
    await aVisit({
      person_id: PERSON,
      technician_id: IMRAN,
      type: "first_fit",
      tier: "essential",
      one_visit: "booked",
      window_start: at(3),
    });
    await aVisit({
      person_id: PERSON,
      technician_id: IMRAN,
      type: "first_fit",
      tier: "essential",
      window_start: at(7),
    });

    const week = await (await job.get("/api/tech/kit")).json<{ visits: number; pieces: unknown[] }>();
    // The fixture's service today, and the three inside the seven days.
    expect(week.visits).toBe(4);
    expect(week.pieces).toEqual([{ product: "essential", name: "Mane Man Essential", need: 2, have: 2 }]);
  });

  it("counts nothing expired as held, which goes back to ops instead", async () => {
    await job.opsPost("/api/consumables", { name: "Solvent", unit: "ml", sku_cost: 50 });
    await job.opsPost("/api/service-usage", {
      visit_type: "service",
      tier: "standard",
      items: [{ code: "solvent", quantity: 10 }],
    });
    await job.opsPost("/api/stock/deliveries", {
      consumable_code: "solvent",
      quantity: 10,
      lot_code: "SV-OLD",
      expires_on: "2026-09-20",
    });
    await job.opsPost("/api/stock/transfers", { consumable_code: "solvent", quantity: 10, from: "central", to: IMRAN });
    const kit = await (
      await job.get("/api/tech/kit")
    ).json<{
      forecast: unknown[];
      held: { code: string; quantity: number; usable: number }[];
    }>();
    expect(kit.forecast).toEqual([
      { code: "solvent", name: "Solvent", unit: "ml", sku: "ml", sku_size: 1, need: 10, have: 0, coming: 0 },
    ]);
    // In kit says the same: held, and none of it fit to use.
    expect(kit.held.find((item) => item.code === "solvent")).toMatchObject({ quantity: 10, usable: 0 });
  });
});

describe("what the kit holds fit to use", () => {
  it("counts nothing recalled, which goes back to ops, and is low by what is left", async () => {
    await job.opsPost("/api/consumables", { name: "Solvent", unit: "ml", sku_cost: 50 });
    await job.opsPost("/api/consumables/solvent", { reorder_kit: 5 });
    await job.opsPost("/api/service-usage", {
      visit_type: "service",
      tier: "standard",
      items: [{ code: "solvent", quantity: 10 }],
    });
    for (const [lot, quantity, expires] of [
      ["SV-RECALLED", 10, "2027-12-31"],
      ["SV-GOOD", 2, "2028-06-30"],
    ] as const) {
      await job.opsPost("/api/stock/deliveries", {
        consumable_code: "solvent",
        quantity,
        lot_code: lot,
        expires_on: expires,
      });
    }
    await job.opsPost("/api/stock/transfers", { consumable_code: "solvent", quantity: 12, from: "central", to: IMRAN });
    await env.DB.prepare("UPDATE stock_lots SET recalled_at = ?1 WHERE lot_code = 'SV-RECALLED'")
      .bind(NOW.toISOString())
      .run();
    const kit = await (
      await job.get("/api/tech/kit")
    ).json<{
      forecast: { have: number }[];
      held: { code: string; quantity: number; usable: number; low: boolean; lots: { recalled: boolean }[] }[];
    }>();
    const solvent = kit.held.find((item) => item.code === "solvent");
    // Low for what is fit to use; ops' own count, the whole balance, does not find it so until the lot goes back.
    expect(solvent).toMatchObject({ quantity: 12, usable: 2, low: true, ops_told: false });
    expect(solvent?.lots.some((each) => each.recalled)).toBe(true);
    expect(kit.forecast).toMatchObject([{ have: 2 }]);

    // Handed back, the recalled lot itself goes: the kit holds the 2 ml of good stock, against the level of 5, which
    // ops' own count now finds low too, so ops are told.
    const back = await job.post("/api/tech/kit/hand-back", { pieces: [], expired: true }, "kit-back");
    const after = await back.json<{
      held: { code: string; quantity: number; usable: number; ops_told: boolean; lots: { lot_code: string }[] }[];
    }>();
    const left = after.held.find((item) => item.code === "solvent");
    expect(left).toMatchObject({ quantity: 2, usable: 2, ops_told: true });
    expect(left?.lots.map((lot) => lot.lot_code)).toEqual(["SV-GOOD"]);
  });
});

describe("handing back expired stock", () => {
  it("sends what Return to ops lists, the lots within the kit's count, and leaves what is fit to use", async () => {
    await job.opsPost("/api/consumables", { name: "Solvent", unit: "ml", sku_cost: 50 });
    // Used on a job before the kit held any: its count goes below nought while its lots hold nothing.
    await job.workTo("consumables");
    await job.post(`/api/tech/jobs/${JOB}/consumables`, { items: [{ code: "solvent", quantity: 2 }] }, "event-use-01");
    for (const [lot, expires] of [
      ["SV-OLD", "2026-09-20"],
      ["SV-NEW", "2027-12-31"],
    ] as const) {
      await job.opsPost("/api/stock/deliveries", {
        consumable_code: "solvent",
        quantity: 5,
        lot_code: lot,
        expires_on: expires,
      });
    }
    await job.opsPost("/api/stock/transfers", { consumable_code: "solvent", quantity: 10, from: "central", to: IMRAN });

    type Held = { code: string; quantity: number; usable: number; lots: { lot_code: string; quantity: number }[] };
    const solventOf = async (answer: Response) =>
      (await answer.json<{ held: Held[] }>()).held.find((item) => item.code === "solvent");
    const before = await solventOf(await job.get("/api/tech/kit"));
    // Count 8; the lots hold 10, so the 2 over come off the expired lot, which lists 3 to hand back.
    expect(before).toMatchObject({ quantity: 8, usable: 5 });
    const after = await solventOf(await job.post("/api/tech/kit/hand-back", { pieces: [], expired: true }, "kit-back"));
    expect(after).toMatchObject({ quantity: 5, usable: 5 });
    expect(after?.lots.map((lot) => lot.lot_code)).toEqual(["SV-NEW"]);
  });
});

describe("the kit's hair systems", () => {
  it("leaves out one it holds none of, and never calls one running low", async () => {
    await job.opsPost(`/api/consumables/${code}`, { reorder_kit: 2 });
    await job.opsPost("/api/stock/transfers", { consumable_code: code, quantity: 2, from: "central", to: IMRAN });
    expect((await kit()).held.find((item) => item.code === code)).toMatchObject({ quantity: 2, low: false });

    await job.opsPost("/api/stock/transfers", { consumable_code: code, quantity: 2, from: IMRAN, to: "central" });
    expect((await kit()).held.map((item) => item.code)).not.toContain(code);
  });
});

describe("handing back", () => {
  it("marks each returned hair patch handed in at the kit's place, and sends the expired stock there", async () => {
    await job.opsPost("/api/stock/transfers", { consumable_code: code, quantity: 2, from: "central", to: IMRAN });
    await job.opsPost("/api/consumables", { name: "Solvent", unit: "ml", sku_cost: 50 });
    await job.opsPost("/api/stock/deliveries", {
      consumable_code: "solvent",
      quantity: 100,
      lot_code: "OLD",
      expires_on: "2026-09-01",
    });
    await job.opsPost("/api/stock/transfers", { consumable_code: "solvent", quantity: 40, from: "central", to: IMRAN });
    const [worn = ""] = (await kit()).held.find((item) => item.code === code)?.units.map((unit) => unit.code) ?? [];
    await env.DB.batch([
      env.DB.prepare("UPDATE stock_units SET state = 'returned' WHERE code = ?1").bind(worn),
      env.DB.prepare(
        `INSERT INTO piece_returns (id, piece_code, appointment_id, technician_id, reason, returned_at)
         VALUES ('pr-1', ?1, ?2, ?3, 'Base lifting', ?4)`,
      ).bind(worn, JOB, IMRAN, NOW.toISOString()),
    ]);
    expect((await kit()).returned).toEqual([
      { piece_code: worn, returned_at: NOW.toISOString(), reason: "Base lifting" },
    ]);

    const refused = await job.post("/api/tech/kit/hand-back", { pieces: ["MM-ESS-9999999-A"] }, "event-kit-01");
    expect(refused.status).toBe(400);

    const handed = await job.post("/api/tech/kit/hand-back", { pieces: [worn], expired: true }, "event-kit-02");
    expect(handed.status).toBe(200);
    const after = await handed.json<Kit>();
    expect(after.returned).toEqual([]);
    expect(after.held.find((item) => item.code === "solvent")).toBeUndefined();
    expect(await env.DB.prepare("SELECT handed_in_to FROM piece_returns").first<string>("handed_in_to")).toBe(
      "central",
    );
    expect(
      await env.DB.prepare("SELECT place FROM stock_units WHERE code = ?1").bind(worn).first<string>("place"),
    ).toBe("central");
    const { results } = await env.DB.prepare(
      "SELECT consumable_code, quantity, to_place, state FROM stock_transfers WHERE from_place = ?1",
    )
      .bind(IMRAN)
      .all();
    expect(results).toEqual([{ consumable_code: "solvent", quantity: 40, to_place: "central", state: "in_transit" }]);
    expect((await request(job.ops, "/api/stock")).status).toBe(200);
  });
});
