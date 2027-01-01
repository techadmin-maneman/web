// Movements (src/routes/ops/stock.movements.ts): those from a file (docs/decisions/0349-stock-movements-from-a-file.md)
// and those of a period (docs/decisions/0392-rows-deleted-together-totals-and-periods.md). NOW is Monday 21 September
// 2026, 12 noon in India.
//
// What these hold. From a file: the rows are written in order, each as its own route writes it and with its audit entry; one
// refused or failing as it is written stops the rest and keeps those before it, which are told of if they leave a
// place low; a hair system, a transfer to the place it leaves, or a place outside the caller's cities writes nothing;
// a request takes at most fifty rows; and one whose stock could not be read after it is still answered as recorded, once. Of a period: India's days, both ends counted; only the places within reach;
// and a read cut short says so.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { MOVEMENTS_SHOWN } from "../../../src/domain/inventory/stock-movements.ts";
import { markDatabase, request } from "../helpers.ts";
import { aPackage } from "../fixtures/index.ts";
import { IMRAN, SAMEER, working, type Working } from "../job-fixtures.ts";
import { enforce, listStaff, opsAs, person, post } from "../ops/staff-fixtures.ts";
import { type Stock } from "./stock-fixtures.ts";

let job: Working;

interface Recorded extends Stock {
  recorded: number;
  refused: { index: number; fields: string[] } | null;
}

const send = (movements: readonly object[]) => job.opsPost("/api/stock/movements", { movements });

/** What a place holds of tape strips, as the Stock screen reads it. */
async function held(place: string): Promise<number> {
  const { holdings } = await (await request(job.ops, "/api/stock")).json<Stock>();
  return holdings.find((each) => each.consumable_code === "tape_strips" && each.place_id === place)?.quantity ?? 0;
}

const auditActions = async () =>
  (await env.DB.prepare("SELECT action FROM audit_log WHERE action LIKE 'stock.%' ORDER BY rowid").all()).results.map(
    (row) => row.action,
  );

beforeEach(async () => {
  await markDatabase();
  job = await working();
  expect((await job.opsPost("/api/consumables", { name: "Tape strips", unit: "strip", sku_cost: 1200 })).status).toBe(
    200,
  );
});

describe("movements from a file", () => {
  it("writes each row in order, as its own route does, with its audit entry", async () => {
    const answer = await send([
      { kind: "delivery", consumable_code: "tape_strips", quantity: 100, lot_code: "LOT-7", expires_on: "2027-09-01" },
      { kind: "transfer", consumable_code: "tape_strips", quantity: 20, from: "central", to: IMRAN },
      { kind: "count", consumable_code: "tape_strips", place_id: IMRAN, counted: 15 },
      { kind: "write_off", consumable_code: "tape_strips", place_id: IMRAN, quantity: 2, note: "Torn in the bag" },
    ]);

    expect(answer.status).toBe(201);
    const body = await answer.json<Recorded>();
    expect(body).toMatchObject({ recorded: 4, refused: null });
    // The answer is the stock as it now stands, as every write's is.
    expect(body.holdings).toContainEqual(expect.objectContaining({ place_id: IMRAN, quantity: 13 }));
    expect(await held("central")).toBe(80);
    expect(await held(IMRAN)).toBe(13);
    expect(await auditActions()).toEqual(["stock.receive", "stock.transfer", "stock.count", "stock.write_off"]);
  });

  it("stops at a row refused as it is written, keeping those before it", async () => {
    const answer = await send([
      { kind: "delivery", consumable_code: "tape_strips", quantity: 10 },
      { kind: "write_off", consumable_code: "tape_strips", place_id: "central", quantity: 50, note: "Lost" },
      { kind: "delivery", consumable_code: "tape_strips", quantity: 5 },
    ]);

    expect(answer.status).toBe(201);
    expect(await answer.json<Recorded>()).toMatchObject({
      recorded: 1,
      refused: { index: 1, fields: ["quantity.held"] },
    });
    expect(await held("central")).toBe(10);
  });

  it("writes nothing for a hair system, which moves by its labels, or a transfer to the place it leaves", async () => {
    const { hairSystem } = await aPackage({ code: "essential", name: "Mane Man Essential", firstFit: 3_000_000 });

    const answer = await send([
      { kind: "delivery", consumable_code: "tape_strips", quantity: 10 },
      { kind: "delivery", consumable_code: hairSystem, quantity: 1 },
      { kind: "transfer", consumable_code: "tape_strips", quantity: 1, from: IMRAN, to: IMRAN },
    ]);

    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({
      error: { code: "invalid_request", fields: ["movements.1.consumable_code", "movements.2.to"] },
    });
    expect(await held("central")).toBe(0);
  });

  it("writes nothing where a row is outside the caller's cities, the warehouse's delivery included", async () => {
    await env.DB.prepare("UPDATE technicians SET city = CASE id WHEN ?1 THEN 'Gurgaon' ELSE 'Delhi' END")
      .bind(IMRAN)
      .run();
    await listStaff("head@maneman.in", ["supply_chain:act:city:Gurgaon"]);
    await enforce();
    const head = opsAs(person("head@maneman.in"));
    const row = { kind: "count", consumable_code: "tape_strips", counted: 4 };

    const theirs = await post(head, "/api/stock/movements", { movements: [{ ...row, place_id: IMRAN }] });
    expect(theirs.status).toBe(201);
    // The stock answer names where they may record, so the console's file keeps to it.
    expect((await theirs.json<Stock>()).recordable_places).toEqual([IMRAN]);
    // A count to another figure, so a row of Imran's written beside Sameer's would show.
    for (const outside of [
      [
        { ...row, place_id: IMRAN, counted: 9 },
        { ...row, place_id: SAMEER },
      ],
      [{ kind: "delivery", consumable_code: "tape_strips", quantity: 3 }],
    ]) {
      const answer = await post(head, "/api/stock/movements", { movements: outside });
      expect(answer.status).toBe(404);
    }
    expect(await held(IMRAN)).toBe(4);
    expect(await held("central")).toBe(0);
  });

  it("names the places one may record at, not every place one sees", async () => {
    await env.DB.prepare("UPDATE technicians SET city = CASE id WHEN ?1 THEN 'Gurgaon' ELSE 'Delhi' END")
      .bind(IMRAN)
      .run();
    await listStaff("head@maneman.in", ["supply_chain:view:national", "supply_chain:act:city:Gurgaon"]);
    await enforce();

    const theirs = await (await request(opsAs(person("head@maneman.in")), "/api/stock")).json<Stock>();
    expect(theirs.places.map((place) => place.id)).toEqual(expect.arrayContaining(["central", IMRAN, SAMEER]));
    expect(theirs.recordable_places).toEqual([IMRAN]);
    expect((await (await request(job.ops, "/api/stock")).json<Stock>()).recordable_places).toBeNull();
  });

  it("stops at a row that fails as it is written, saying exactly what landed before it", async () => {
    // The database refuses one row, as a failure partway would.
    await env.DB.prepare(
      "CREATE TRIGGER boom BEFORE INSERT ON stock_movements WHEN NEW.note = 'boom' BEGIN SELECT RAISE(ABORT, 'boom'); END",
    ).run();
    try {
      const answer = await send([
        { kind: "delivery", consumable_code: "tape_strips", quantity: 10 },
        { kind: "delivery", consumable_code: "tape_strips", quantity: 5, note: "boom" },
        { kind: "delivery", consumable_code: "tape_strips", quantity: 1 },
      ]);
      expect(answer.status).toBe(201);
      expect(await answer.json<Recorded>()).toMatchObject({ recorded: 1, refused: { index: 1, fields: [] } });
      expect(await held("central")).toBe(10);
    } finally {
      await env.DB.prepare("DROP TRIGGER boom").run();
    }
  });

  it("tells of a kit left below its level by the rows that landed, before a failure too", async () => {
    await job.opsPost("/api/consumables", { name: "Sachets", unit: "sachet", sku_cost: 800, reorder_kit: 5 });
    await env.DB.prepare(
      "CREATE TRIGGER boom BEFORE INSERT ON stock_movements WHEN NEW.note = 'boom' BEGIN SELECT RAISE(ABORT, 'boom'); END",
    ).run();
    try {
      const answer = await send([
        { kind: "delivery", consumable_code: "sachets", quantity: 20 },
        { kind: "transfer", consumable_code: "sachets", quantity: 6, from: "central", to: IMRAN },
        { kind: "write_off", consumable_code: "sachets", place_id: IMRAN, quantity: 3, note: "Wet" },
        { kind: "delivery", consumable_code: "sachets", quantity: 1, note: "boom" },
      ]);
      expect(await answer.json<Recorded>()).toMatchObject({ recorded: 3, refused: { index: 3 } });
      expect(job.deps.alerts).toEqual([expect.stringContaining("Sachets")]);
    } finally {
      await env.DB.prepare("DROP TRIGGER boom").run();
    }
  });

  it("refuses a row carrying what only its own route takes, and writes nothing", async () => {
    const answer = await send([
      { kind: "delivery", consumable_code: "tape_strips", quantity: 10 },
      {
        kind: "write_off",
        consumable_code: "tape_strips",
        place_id: "central",
        quantity: 1,
        note: "x",
        lot_id: "lot-1",
      },
    ]);
    expect(answer.status).toBe(400);
    expect(await held("central")).toBe(0);
  });

  it("records its rows once where the stock could not be read after them and the same press is sent again", async () => {
    // Every read of the stock a file's answer makes, and none a delivery needs.
    const unread = {
      prepare: (sql: string) => {
        if (sql.includes("FROM stock_balances b WHERE b.quantity > 0")) {
          throw new Error("D1_ERROR: Network connection lost.");
        }
        return env.DB.prepare(sql);
      },
      batch: (statements: D1PreparedStatement[]) => env.DB.batch(statements),
    } as unknown as D1Database;
    const movements = [
      { kind: "delivery", consumable_code: "tape_strips", quantity: 100 },
      { kind: "write_off", consumable_code: "tape_strips", place_id: "central", quantity: 2, note: "Torn" },
    ];
    const headers = {
      "Content-Type": "application/json",
      Origin: "https://maneman.test",
      "Idempotency-Key": "press-0000001",
    };
    const pressed = async () => {
      const init = { method: "POST", headers, body: JSON.stringify({ movements }) };
      const answer = await request(job.ops, "/api/stock/movements", init, { DB: unread });
      return [answer.status, await answer.json()];
    };

    const landed = [201, { recorded: 2, refused: null }];
    expect([await pressed(), await pressed()]).toEqual([landed, landed]);
    expect(await held("central")).toBe(98);
  });

  it("takes at most fifty rows a request", async () => {
    const row = { kind: "delivery", consumable_code: "tape_strips", quantity: 1 };
    expect((await send(Array.from({ length: 51 }, () => row))).status).toBe(400);
    expect((await send(Array.from({ length: 50 }, () => row))).status).toBe(201);
    expect(await held("central")).toBe(50);
  });
});

describe("the movements of a period", () => {
  interface Period extends Pick<Stock, "movements" | "other_places"> {
    more: boolean;
  }

  const read = async (query = "", ops = job.ops) => (await request(ops, `/api/stock/movements${query}`)).json<Period>();

  /** A delivery to the warehouse or a count in a technician's kit, written at that instant: `quantity` names it. */
  const moved = (quantity: number, at: string, technicianId: string | null = null) =>
    env.DB.prepare(
      `INSERT INTO stock_movements (id, consumable_code, location, technician_id, quantity, reason, actor_kind, actor,
         created_at)
       VALUES (?1, 'tape_strips', ?2, ?3, ?4, 'counted', 'staff', 'ops@localhost', ?5)`,
    )
      .bind(crypto.randomUUID(), technicianId === null ? "central" : "kit", technicianId, quantity, at)
      .run();

  const quantities = ({ movements }: Period) => movements.map((movement) => movement.quantity);

  it("counts India's days, the first and the last included, newest first", async () => {
    // Midnight in India is 18:30 the evening before in UTC.
    await moved(1, "2026-08-31T18:29:59.999Z");
    await moved(2, "2026-08-31T18:30:00.000Z");
    await moved(3, "2026-09-02T18:29:59.999Z");
    await moved(4, "2026-09-02T18:30:00.000Z");

    expect(quantities(await read("?from=2026-09-01&to=2026-09-02"))).toEqual([3, 2]);
    expect(quantities(await read("?from=2026-09-01"))).toEqual([4, 3, 2]);
    expect(quantities(await read("?to=2026-09-02"))).toEqual([3, 2, 1]);
    expect(await read("?from=2026-10-01")).toEqual({ movements: [], more: false, other_places: [] });
  });

  it("refuses a day that is not one", async () => {
    const answer = await request(job.ops, "/api/stock/movements?from=2026-02-30");
    expect(answer.status).toBe(400);
  });

  it("keeps to the places within reach, and names the ones its rows do", async () => {
    await env.DB.prepare("UPDATE technicians SET city = CASE id WHEN ?1 THEN 'Gurgaon' ELSE 'Delhi' END")
      .bind(IMRAN)
      .run();
    await moved(1, "2026-09-01T06:00:00.000Z");
    await moved(2, "2026-09-01T07:00:00.000Z", IMRAN);
    await moved(3, "2026-09-01T08:00:00.000Z", SAMEER);
    await listStaff("head@maneman.in", ["supply_chain:view:city:Gurgaon"]);
    await listStaff("care@maneman.in", ["customer_care:view:national"]);
    await enforce();

    const theirs = await read("?from=2026-09-01", opsAs(person("head@maneman.in")));
    expect(quantities(theirs)).toEqual([2]);
    expect(theirs.other_places.map((place) => place.id)).toEqual([IMRAN]);
    expect((await request(opsAs(person("care@maneman.in")), "/api/stock/movements")).status).toBe(403);
  });

  it("says when older ones matched than it lists", async () => {
    const many = (count: number) =>
      env.DB.prepare(
        `WITH RECURSIVE each(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM each WHERE n < ?1)
         INSERT INTO stock_movements (id, consumable_code, location, quantity, reason, actor_kind, actor, created_at)
         SELECT 'many-' || ?1 || '-' || n, 'tape_strips', 'central', 1, 'received', 'staff', 'ops@localhost',
           '2026-09-01T06:00:00.000Z' FROM each`,
      )
        .bind(count)
        .run();

    await many(MOVEMENTS_SHOWN);
    const whole = await read("?from=2026-09-01&to=2026-09-01");
    expect(whole.movements).toHaveLength(MOVEMENTS_SHOWN);
    expect(whole.more).toBe(false);

    await many(1);
    const cut = await read("?from=2026-09-01&to=2026-09-01");
    expect(cut.movements).toHaveLength(MOVEMENTS_SHOWN);
    expect(cut.more).toBe(true);
  });
});
