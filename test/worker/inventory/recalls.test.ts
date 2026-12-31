// Recalls (src/domain/inventory/recalls.ts, src/routes/ops/recalls.ts; docs/decisions/0187-recalls.md). NOW is Monday
// 21 September 2026, 12 noon in India.
//
// What these hold: a lot is recalled once, with why; the recall says where its stock is and who wears its pieces, each
// worn piece made due today; the kit's pieces of it leave the job card's list; a transfer takes a recalled lot last;
// a recall is closed once; a one-city login reads every recall, in one its own places and clients alone, and why
// only where the lot is held or worn there; and a client is named only to a login that may see them.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { markDatabase, NOW, request } from "../helpers.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { IMRAN, JOB, PERSON, piecesHeld, working, type Working } from "../job-fixtures.ts";
import { enforce, type GrantCode, listStaff, opsAs, person } from "../ops/staff-fixtures.ts";
import { composeRecallNotice } from "../../../src/domain/inventory/recall-notice.ts";
import { closeRecall, raiseRecall } from "../../../src/domain/inventory/recalls.ts";
import { indiaDate } from "@maneman/web-kit/dates";

interface Detail {
  id: string;
  reason: string | null;
  closed_at: string | null;
  held: { place_id: string; quantity: number }[];
  worn: { piece_code: string; person_id: string | null; person: string | null; due_on: string | null }[];
  clients: number;
}

let job: Working;
let code: string;
let lot: string;
let worn: string;

const labelsAt = async (place: string) => (await piecesHeld(job.ops, place, code)).units;

beforeEach(async () => {
  await markDatabase();
  job = await working("first_fit");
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
  await job.opsPost("/api/stock/deliveries", {
    consumable_code: code,
    quantity: 3,
    lot_code: "BAD",
    expires_on: "2028-03-31",
  });
  await job.opsPost("/api/stock/deliveries", {
    consumable_code: code,
    quantity: 2,
    lot_code: "SOON",
    expires_on: "2027-03-31",
  });
  await job.opsPost("/api/stock/transfers", { consumable_code: code, quantity: 3, from: "central", to: IMRAN });
  lot = (await env.DB.prepare("SELECT id FROM stock_lots WHERE lot_code = 'BAD'").first<string>("id")) ?? "";
  worn = (await labelsAt("central")).find((unit) => unit.lot_code === "BAD")?.code ?? "";
  await env.DB.batch([
    env.DB.prepare("UPDATE stock_units SET state = 'fitted', place = NULL, appointment_id = ?2 WHERE code = ?1").bind(
      worn,
      JOB,
    ),
    env.DB.prepare(
      `INSERT INTO pieces (id, fsm_id, person_id, piece_code, fitted_at, replacement_due_at, appointment_id, synced_at)
       VALUES ('piece-1', 'piece-1', ?1, ?2, '2026-09-01', '2027-03-01', ?3, ?4)`,
    ).bind(PERSON, worn, JOB, NOW.toISOString()),
  ]);
});

/** The lot recalled with Imran, his kit and Rohit's address in Gurgaon; the warehouse is in no city. */
async function raisedInGurgaon() {
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO serviceable_pincodes (pincode, area, city, served, launched_at)
       VALUES ('122018', 'Sector 65', 'Gurgaon', 1, ?1) ON CONFLICT (pincode) DO NOTHING`,
    ).bind(NOW.toISOString()),
    env.DB.prepare("UPDATE technicians SET city = 'Gurgaon' WHERE id = ?1").bind(IMRAN),
  ]);
  const raised = await job.opsPost("/api/recalls", { lot_id: lot, reason: "Shedding" });
  await enforce();
  return raised.json<Detail>();
}

/** The console as someone holding those grants alone. */
async function readerWith(...grants: GrantCode[]) {
  const email = `${grants.join("-").replaceAll(/[:_]/g, "-").toLowerCase()}@maneman.in`;
  await listStaff(email, grants);
  return opsAs(person(email));
}

describe("a recall", () => {
  it("blocks a lot once, saying where its stock is and who wears it, each worn piece made due today", async () => {
    const book = await (await request(job.ops, "/api/recalls")).json<{ lots: { id: string }[] }>();
    expect(book.lots.map((each) => each.id)).toContain(lot);

    const raised = await job.opsPost("/api/recalls", { lot_id: lot, reason: "Supplier warned of shedding" });
    const detail = await raised.json<Detail>();
    expect(detail.held.map((each) => [each.place_id, each.quantity]).sort()).toEqual([
      [IMRAN, 1],
      ["central", 2],
    ]);
    expect(detail.worn).toEqual([
      { piece_id: "piece-1", piece_code: worn, person_id: PERSON, person: "Rohit Malhotra", due_on: "2026-09-21" },
    ]);
    const kept = await env.DB.prepare("SELECT due_before FROM recall_pieces").first();
    expect(kept).toEqual({ due_before: "2027-03-01" });
    expect((await job.opsPost("/api/recalls", { lot_id: lot, reason: "Again" })).status).toBe(400);

    const card = await (
      await job.get(`/api/tech/jobs/${JOB}`)
    ).json<{ kit_hair_systems: { code: string; units: { lot_code: string | null }[] }[] }>();
    const listed = card.kit_hair_systems.find((each) => each.code === code)?.units.map((unit) => unit.lot_code) ?? [];
    expect(listed).not.toContain("BAD");

    const closed = await job.opsPost(`/api/recalls/${detail.id}/close`, {});
    expect((await closed.json<Detail>()).closed_at).not.toBeNull();
    expect((await job.opsPost(`/api/recalls/${detail.id}/close`, {})).status).toBe(404);
  });

  it("tells each client who wears it, gives Care a call, and dates the order from the recall", async () => {
    const raised = await (await job.opsPost("/api/recalls", { lot_id: lot, reason: "Shedding" })).json<Detail>();
    const told = await env.DB.prepare(
      "SELECT person_id, kind, subject_kind, subject_id FROM outbound_messages WHERE kind = 'recall_notice'",
    ).all();
    expect(told.results).toEqual([
      { person_id: PERSON, kind: "recall_notice", subject_kind: "recall", subject_id: raised.id },
    ]);
    expect(await composeRecallNotice(env.DB, raised.id, PERSON)).toEqual({
      template: "recall_notice_v2",
      params: ["Rohit"],
      hindi: {},
    });

    const board = await (
      await request(job.ops, "/api/tasks")
    ).json<{ groups: { group: string; tasks: { id: string; detail: string | null; since: string }[] }[] }>();
    const tasksOf = (group: string) => board.groups.find((each) => each.group === group)?.tasks ?? [];
    expect(tasksOf("recall_call")).toEqual([expect.objectContaining({ id: PERSON, detail: worn })]);
    // Ordered from the day of the recall, not born a lead time overdue.
    expect(tasksOf("replacement_order")[0]?.since).toBe(NOW.toISOString());

    // Booked, the call and the notice are done with.
    await env.DB.prepare("UPDATE pieces SET replacement_booked = 1").run();
    expect(await composeRecallNotice(env.DB, raised.id, PERSON)).toEqual({
      skip: "the recall is closed, or its replacement is booked",
    });
  });

  const noticesTo = async () =>
    (await env.DB.prepare("SELECT person_id FROM outbound_messages WHERE kind = 'recall_notice'").all()).results;
  const wearsAnother = async (personId: string, id: string) => {
    const other = (await labelsAt("central")).find((unit) => unit.lot_code === "BAD")?.code ?? "";
    await env.DB.batch([
      env.DB.prepare("UPDATE stock_units SET state = 'fitted', place = NULL WHERE code = ?1").bind(other),
      env.DB.prepare(
        `INSERT INTO pieces (id, fsm_id, person_id, piece_code, fitted_at, synced_at)
         VALUES (?1, ?1, ?2, ?3, '2026-09-02', ?4)`,
      ).bind(id, personId, other, NOW.toISOString()),
    ]);
  };

  it("tells one who wears two of its pieces once, and nobody erased", async () => {
    await wearsAnother(PERSON, "piece-2");
    await insertPerson("gone", "+919810000077");
    await wearsAnother("gone", "piece-3");
    await env.DB.prepare("UPDATE people SET erased_at = ?1 WHERE id = 'gone'").bind(NOW.toISOString()).run();
    expect((await job.opsPost("/api/recalls", { lot_id: lot, reason: "Shedding" })).status).toBe(200);
    expect(await noticesTo()).toEqual([{ person_id: PERSON }]);
  });

  it("recalls nothing where those who wear it cannot be told, and is raised when pressed again", async () => {
    const raise = () => job.opsPost("/api/recalls", { lot_id: lot, reason: "Shedding" });
    const abort = "SELECT RAISE(ABORT, 'failing')";
    await env.DB.prepare(`CREATE TRIGGER failing BEFORE INSERT ON outbound_messages BEGIN ${abort}; END`).run();
    expect((await raise()).status).toBe(500);
    expect(await env.DB.prepare("SELECT recalled_at FROM stock_lots WHERE id = ?1").bind(lot).first()).toEqual({
      recalled_at: null,
    });
    await env.DB.prepare("DROP TRIGGER failing").run();
    expect((await raise()).status).toBe(200);
    expect(await noticesTo()).toHaveLength(1);
  });

  it("raised by two people at once is one recall, told once, the other refused by its lot", async () => {
    const raised = await Promise.all(
      ["Shedding", "Smells"].map((reason) => job.opsPost("/api/recalls", { lot_id: lot, reason })),
    );
    expect(raised.map((each) => each.status).sort()).toEqual([200, 400]);
    expect(await noticesTo()).toHaveLength(1);
  });

  it.each([
    ["worn", 1],
    ["worn by nobody", 0],
  ])("is not raised again where the lot, %s, was recalled and closed since it was looked at", async (_, told) => {
    if (told === 0) await env.DB.prepare("UPDATE pieces SET replaced_at = ?1").bind(NOW.toISOString()).run();
    const written = { actor: { kind: "staff", id: "ops@localhost" }, requestId: "overtaken", now: NOW } as const;
    const raise = (db: D1Database) =>
      raiseRecall(db, { lotId: lot, reason: "Shedding", today: indiaDate(NOW.toISOString()) }, written);
    const overtaken = {
      prepare: (sql: string) => env.DB.prepare(sql),
      batch: async (writes: D1PreparedStatement[]) => {
        const first = await raise(env.DB);
        expect(first.ok && (await closeRecall(env.DB, first.id, written))).toBe(true);
        return env.DB.batch(writes);
      },
    } as unknown as D1Database;
    expect(await raise(overtaken)).toMatchObject({ ok: false, code: "invalid_request", fields: ["lot_id"] });
    expect(await noticesTo()).toHaveLength(told);
    const count = (sql: string) => env.DB.prepare(`SELECT COUNT(*) AS n FROM ${sql}`).first<number>("n");
    expect(await count("recalls")).toBe(1);
    expect(await count("audit_log WHERE action = 'recall.raise'")).toBe(1);
  });

  it("leaves a recalled lot to go last when stock is sent on", async () => {
    await job.opsPost("/api/stock/deliveries", {
      consumable_code: code,
      quantity: 1,
      lot_code: "LATER",
      expires_on: "2029-03-31",
    });
    await job.opsPost("/api/recalls", { lot_id: lot, reason: "Supplier warned of shedding" });
    await job.opsPost("/api/stock/transfers", { consumable_code: code, quantity: 1, from: "central", to: IMRAN });
    const kit = await labelsAt(IMRAN);
    expect(kit.map((unit) => unit.lot_code).sort()).toEqual(["BAD", "LATER", "SOON", "SOON"]);
    expect((await labelsAt("central")).map((unit) => unit.lot_code)).toEqual(["BAD"]);
  });

  it("refuses a lot that is not there, and a recall that is not", async () => {
    expect((await job.opsPost("/api/recalls", { lot_id: "nothing", reason: "Shedding" })).status).toBe(400);
    expect((await request(job.ops, "/api/recalls/nothing")).status).toBe(404);
    expect((await job.opsPost("/api/recalls/nothing/close", {})).status).toBe(404);
    const book = await (await request(job.ops, "/api/recalls")).json<{ recalls: unknown[] }>();
    expect(book.recalls).toEqual([]);
  });

  it("is read in one city with that city's own places and clients alone, and neither raised nor closed there", async () => {
    const raised = await raisedInGurgaon();
    const reader = (reach: string) => readerWith(`supply_chain:manage:${reach}`, `clients_care:view:${reach}`);
    const read = async (app: Working["ops"]) => {
      const book = await (await request(app, "/api/recalls")).json<{ recalls: { id: string }[]; lots: unknown[] }>();
      const detail = await (await request(app, `/api/recalls/${raised.id}`)).json<Detail>();
      return {
        listed: book.recalls.map((each) => each.id),
        lots: book.lots.length,
        held: detail.held.map((each) => each.place_id).sort(),
        worn: detail.worn.map((each) => each.person),
      };
    };
    const gurgaon = await reader("city:Gurgaon");
    const delhi = await reader("city:Delhi");
    expect(await read(gurgaon)).toEqual({ listed: [raised.id], lots: 0, held: [IMRAN], worn: ["Rohit Malhotra"] });
    expect(await read(delhi)).toEqual({ listed: [raised.id], lots: 0, held: [], worn: [] });
    expect(await read(await reader("national"))).toEqual({
      listed: [raised.id],
      lots: 1,
      held: [IMRAN, "central"],
      worn: ["Rohit Malhotra"],
    });
    for (const path of ["/api/recalls", `/api/recalls/${raised.id}/close`]) {
      const refused = await request(gurgaon, path, {
        method: "POST",
        body: JSON.stringify({ lot_id: lot, reason: "Again" }),
      });
      expect(refused.status, path).toBe(403);
    }
  });

  it("says why only where the lot is held or worn within reach, in the list and opened", async () => {
    const { id } = await raisedInGurgaon();
    const reasons = async (app: Working["ops"]) => {
      const book = await (await request(app, "/api/recalls")).json<{ recalls: Detail[] }>();
      const opened = await (await request(app, `/api/recalls/${id}`)).json<Detail>();
      return [...book.recalls.map((each) => each.reason), opened.reason];
    };
    const told = ["Shedding", "Shedding"];
    const gurgaon = await readerWith("supply_chain:view:city:Gurgaon");
    expect(await reasons(await readerWith("supply_chain:view:national"))).toEqual(told);
    expect(await reasons(await readerWith("supply_chain:view:city:Delhi"))).toEqual([null, null]);
    expect(await reasons(gurgaon)).toEqual(told);

    // Held there and worn by nobody, then neither, then worn there and held nowhere: either is enough.
    await env.DB.prepare("UPDATE pieces SET replaced_at = ?1 WHERE id = 'piece-1'").bind(NOW.toISOString()).run();
    expect(await reasons(gurgaon)).toEqual(told);
    await env.DB.prepare("UPDATE stock_lot_balances SET quantity = 0 WHERE lot_id = ?1").bind(lot).run();
    expect(await reasons(gurgaon)).toEqual([null, null]);
    await env.DB.prepare("UPDATE pieces SET replaced_at = NULL WHERE id = 'piece-1'").run();
    expect(await reasons(gurgaon)).toEqual(told);
  });

  it("counts the clients who wear it, and names each only to a login that may see them", async () => {
    // Rohit wears a second piece of the lot: two pieces, one client.
    const second = (await labelsAt("central")).find((unit) => unit.lot_code === "BAD")?.code ?? "";
    await env.DB.batch([
      env.DB.prepare("UPDATE stock_units SET state = 'fitted', place = NULL WHERE code = ?1").bind(second),
      env.DB.prepare(
        `INSERT INTO pieces (id, fsm_id, person_id, piece_code, fitted_at, replacement_due_at, synced_at)
         VALUES ('piece-2', 'piece-2', ?1, ?2, '2026-09-01', '2027-03-01', ?3)`,
      ).bind(PERSON, second, NOW.toISOString()),
    ]);
    const raised = await raisedInGurgaon();
    const read = async (...grants: GrantCode[]) => {
      const said = await (await request(await readerWith(...grants), `/api/recalls/${raised.id}`)).text();
      const { worn: rows, clients } = JSON.parse(said) as Detail;
      return { said, clients, names: rows.map((each) => each.person), ids: rows.map((each) => each.person_id) };
    };
    for (const stock of ["supply_chain:view:national", "supply_chain:view:city:Gurgaon"] as const) {
      const seen = await read(stock, "clients_care:view:city:Gurgaon");
      expect(seen).toMatchObject({ clients: 1, names: ["Rohit Malhotra", "Rohit Malhotra"], ids: [PERSON, PERSON] });
      for (const others of [[], ["clients_care:view:city:Delhi"]] as const) {
        const kept = await read(stock, ...others);
        expect(kept, stock).toMatchObject({ clients: 1, names: [null, null], ids: [null, null] });
        expect(kept.said).not.toContain(PERSON);
        expect(kept.said).not.toContain("Rohit");
      }
    }
  });
});
