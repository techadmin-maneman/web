// Transfers in transit (src/domain/inventory/stock-transit.ts; docs/decisions/0158-transfers-in-transit.md). NOW is Monday
// 21 September 2026, 12 noon in India.
//
// What these hold: stock sent to a stockroom leaves its place at once and arrives when received, of the same lots, in
// full or short; one sent back returns where it left; a transfer is settled once, however many settle it at once; a
// kit is handed stock at once, as before; receiving keeps to the caller's cities at the place it went to; a city's
// staff are told the name of a place out of their reach that one comes from; one sent from the list of what to send meets
// a need once, whoever sent it and from however many screens, of stock still good on the day; and one that went is never
// answered as failed.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { markDatabase, request } from "../helpers.ts";
import { IMRAN, working, type Working } from "../job-fixtures.ts";
import { enforce, listStaff, opsAs, person, post } from "../ops/staff-fixtures.ts";

let job: Working;
let room: string;

interface Book {
  holdings: {
    consumable_code: string;
    place_id: string;
    quantity: number;
    lots: { lot_code: string; quantity: number }[];
  }[];
  in_transit: { id: string; consumable_code: string; quantity: number; from: string; to: string }[];
}

const book = async (): Promise<Book> => (await request(job.ops, "/api/stock")).json<Book>();
const heldAt = async (place: string) =>
  (await book()).holdings.find((each) => each.consumable_code === "solvent" && each.place_id === place);

const send = async (quantity: number, from: string, to: string): Promise<string> => {
  const answer = await job.opsPost("/api/stock/transfers", { consumable_code: "solvent", quantity, from, to });
  expect(answer.status).toBe(200);
  return (await answer.json<Book>()).in_transit.at(-1)?.id ?? "";
};

const errorOf = async (res: Response) => (await res.json<{ error: { code: string; fields?: string[] } }>()).error;

beforeEach(async () => {
  await markDatabase();
  job = await working();
  await job.opsPost("/api/consumables", { name: "Solvent", unit: "ml", sku_cost: 50 });
  await job.opsPost("/api/stock/deliveries", {
    consumable_code: "solvent",
    quantity: 500,
    lot_code: "SV-1",
    expires_on: "2027-01-31",
  });
  const added = await job.opsPost("/api/stock/places", {
    kind: "stockroom",
    name: "Gurgaon stockroom",
    parent_id: "central",
    city: "Gurgaon",
  });
  room =
    (await added.json<{ places: { id: string; name: string }[] }>()).places.find(
      (place) => place.name === "Gurgaon stockroom",
    )?.id ?? "";
});

describe("a transfer to a stockroom", () => {
  it("leaves at once, is in transit, and arrives of the same lots when received", async () => {
    const id = await send(200, "central", room);
    expect(await heldAt("central")).toMatchObject({ quantity: 300 });
    expect((await heldAt(room))?.quantity ?? 0).toBe(0);
    expect((await book()).in_transit).toEqual([
      {
        id,
        consumable_code: "solvent",
        quantity: 200,
        from: "central",
        to: room,
        sent_at: expect.any(String) as string,
        sent_by: "ops@localhost",
      },
    ]);

    expect((await job.opsPost(`/api/stock/transfers/${id}/receive`, {})).status).toBe(200);
    expect(await heldAt(room)).toMatchObject({ quantity: 200, lots: [{ lot_code: "SV-1", quantity: 200 }] });
    expect((await book()).in_transit).toEqual([]);
  });

  it("is received short, what was lost on the way recorded with ops' words", async () => {
    const id = await send(200, "central", room);
    await job.opsPost(`/api/stock/transfers/${id}/receive`, { received: 180, note: "One carton crushed" });
    expect(await heldAt(room)).toMatchObject({ quantity: 180, lots: [{ lot_code: "SV-1", quantity: 180 }] });
    const row = await env.DB.prepare("SELECT state, received_quantity, note FROM stock_transfers WHERE id = ?1")
      .bind(id)
      .first();
    expect(row).toEqual({ state: "received", received_quantity: 180, note: "One carton crushed" });

    const more = await job.opsPost(`/api/stock/transfers/${await send(10, "central", room)}/receive`, { received: 11 });
    expect((await errorOf(more)).fields).toEqual(["received"]);
  });

  it("returns where it left when sent back, and is settled once however many settle it at once", async () => {
    const id = await send(200, "central", room);
    const answers = await Promise.all([
      job.opsPost(`/api/stock/transfers/${id}/send-back`),
      job.opsPost(`/api/stock/transfers/${id}/receive`, {}),
    ]);
    const codes = await Promise.all(
      answers.map(async (answer) => (answer.status === 200 ? "ok" : (await errorOf(answer)).code)),
    );
    expect(codes.sort()).toEqual(["ok", "transfer_settled"]);
    const total = ((await heldAt("central"))?.quantity ?? 0) + ((await heldAt(room))?.quantity ?? 0);
    expect(total).toBe(500);
  });

  it("names the warehouse it left to a city's staff, who have no column for it", async () => {
    await send(200, "central", room);
    await listStaff("head@maneman.in", ["supply_chain:view:city:Gurgaon"]);
    await enforce();
    const answer = await request(opsAs(person("head@maneman.in")), "/api/stock");
    const theirs = await answer.json<Book & Record<"places" | "other_places", { id: string }[]>>();
    expect(theirs.in_transit).toMatchObject([{ from: "central", to: room }]);
    expect(theirs.places.map((place) => place.id)).not.toContain("central");
    expect(theirs.other_places).toEqual([
      expect.objectContaining({ id: "central", kind: "warehouse", delivery_address: null }),
    ]);
  });

  it("hands stock to a kit at once, as before", async () => {
    await send(50, "central", IMRAN);
    expect(await heldAt(IMRAN)).toMatchObject({ quantity: 50 });
    expect((await book()).in_transit).toEqual([]);
  });
});

describe("sent from the list of what to send", () => {
  const LISTED = "2026-09-21T06:00:00.000Z";
  const sendAs = (app: Working["ops"], change: object = {}) =>
    post(app, "/api/stock/transfers", {
      consumable_code: "solvent",
      quantity: 50,
      from: "central",
      to: room,
      ...change,
    });

  it("is refused once somebody else has sent the place the item since, whoever presses first", async () => {
    await listStaff("asha@maneman.in", ["supply_chain:act:national"]);
    await listStaff("neha@maneman.in", ["supply_chain:act:national"]);
    await enforce();
    const [asha, neha] = [opsAs(person("asha@maneman.in")), opsAs(person("neha@maneman.in"))];
    const both = await Promise.all([asha, neha].map((app) => sendAs(app, { listed_at: LISTED })));
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    const lost = both.find(({ status }) => status === 409);
    expect(lost === undefined ? null : (await errorOf(lost)).code).toBe("already_sent");
    const first = both[0]?.status === 200 ? asha : neha;
    // The press that sent it may send the rest; one who lists nothing, or read the list since, is not held back.
    expect((await sendAs(first, { listed_at: LISTED, sent_with: 1 })).status).toBe(200);
    const second = first === asha ? neha : asha;
    expect((await sendAs(second)).status).toBe(200);
    expect((await sendAs(second, { listed_at: "2026-09-21T06:30:00.001Z" })).status).toBe(200);
    // A place that has run out says so, not that somebody sent it.
    const short = await sendAs(second, { listed_at: "2026-09-21T06:30:00.001Z", quantity: 5000 });
    expect(await errorOf(short)).toMatchObject({ code: "invalid_request", fields: ["quantity.held"] });
  });

  it("goes once from one person's two screens", async () => {
    expect((await sendAs(job.ops, { listed_at: LISTED })).status).toBe(200);
    expect((await errorOf(await sendAs(job.ops, { listed_at: LISTED }))).code).toBe("already_sent");
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM stock_transfers").first("n")).toBe(1);
  });

  it("is of a lot still good on the last day it is needed, by default the last the list looks ahead to", async () => {
    const soon = { consumable_code: "solvent", quantity: 60, lot_code: "SV-0", expires_on: "2026-09-30" };
    await job.opsPost("/api/stock/deliveries", soon);
    const lotsOut = async () =>
      (
        await env.DB.prepare(
          `SELECT l.lot_code, -m.quantity AS sent FROM stock_lot_moves m JOIN stock_lots l ON l.id = m.lot_id
           WHERE m.quantity < 0 ORDER BY m.rowid`,
        ).all()
      ).results;
    await sendAs(job.ops, { listed_at: LISTED });
    expect(await lotsOut()).toEqual([{ lot_code: "SV-1", sent: 50 }]);
    await sendAs(job.ops, { listed_at: LISTED, sent_with: 1, good_on: "2026-09-30" });
    expect((await lotsOut())[1]).toEqual({ lot_code: "SV-0", sent: 50 });
    // Of all it holds, only so much is good that day.
    const more = await sendAs(job.ops, { listed_at: LISTED, sent_with: 2, good_on: "2026-10-01", quantity: 455 });
    expect(await errorOf(more)).toMatchObject({ code: "invalid_request", fields: ["quantity.held"] });
  });

  it("goes to a kit only for its scan, never handed over at once past all it is held to", async () => {
    const atOnce = await sendAs(job.ops, { to: IMRAN, listed_at: LISTED });
    expect(await errorOf(atOnce)).toMatchObject({ code: "invalid_request", fields: ["wait_for_scan"] });
    expect((await sendAs(job.ops, { to: IMRAN, listed_at: LISTED, wait_for_scan: true })).status).toBe(200);
    expect((await sendAs(job.ops, { to: IMRAN })).status).toBe(200);
  });
});

describe("a transfer from Record a movement", () => {
  it("goes to no place closed", async () => {
    await env.DB.prepare("UPDATE stock_places SET active = 0 WHERE id = ?1").bind(room).run();
    const refused = await job.opsPost("/api/stock/transfers", {
      ...{ consumable_code: "solvent", quantity: 50, from: "central", to: room },
    });
    expect(await errorOf(refused)).toMatchObject({ code: "invalid_request", fields: ["place_id"] });
    await env.DB.prepare("UPDATE technicians SET active = 0 WHERE id = ?1").bind(IMRAN).run();
    const handed = await job.opsPost("/api/stock/transfers", {
      ...{ consumable_code: "solvent", quantity: 50, from: "central", to: IMRAN },
    });
    expect(await errorOf(handed)).toMatchObject({ code: "invalid_request", fields: ["place_id"] });
    expect((await heldAt("central"))?.quantity).toBe(500);
  });
});

describe("stock that has moved, where a read after it fails", () => {
  /** The database, but for one read, which fails. */
  const failingOn = (words: string) =>
    ({
      prepare: (sql: string) => {
        if (sql.includes(words)) throw new Error("D1_ERROR: Network connection lost.");
        return env.DB.prepare(sql);
      },
      batch: (statements: D1PreparedStatement[]) => env.DB.batch(statements),
    }) as unknown as D1Database;
  const pressed = (path: string, body: object, words: string, key?: string) =>
    request(
      job.ops,
      path,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://maneman.test",
          ...(key === undefined ? {} : { "Idempotency-Key": key }),
        },
        body: JSON.stringify(body),
      },
      { DB: failingOn(words) },
    );
  const moved = { consumable_code: "solvent", quantity: 50, from: "central" };
  const STOCK_READ = "FROM stock_balances b WHERE b.quantity > 0";

  it("is answered as done, never as failed", async () => {
    const sent = await pressed("/api/stock/transfers", { ...moved, to: room }, STOCK_READ);
    expect([sent.status, await sent.text()]).toEqual([204, ""]);
    const id = (await book()).in_transit[0]?.id ?? "";
    expect((await pressed(`/api/stock/transfers/${id}/receive`, { received: 50 }, STOCK_READ)).status).toBe(204);
    expect((await heldAt(room))?.quantity).toBe(50);
  });

  it("moves once where that answer is lost and the same press is sent again", async () => {
    const handed = () => pressed("/api/stock/transfers", { ...moved, to: IMRAN }, STOCK_READ, "press-0000001");
    expect([(await handed()).status, (await handed()).status]).toEqual([204, 204]);
    expect((await heldAt(IMRAN))?.quantity).toBe(50);
    expect((await heldAt("central"))?.quantity).toBe(450);
  });

  it("is answered with the stock where only the alert could not be told", async () => {
    const sent = await pressed("/api/stock/transfers", { ...moved, to: room }, "SELECT key FROM alerts");
    expect(sent.status).toBe(200);
    expect((await sent.json<Book>()).in_transit).toHaveLength(1);
  });
});
