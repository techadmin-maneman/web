// A visit ops book free to make good what a client is owed (src/domain/booking/remakes.ts): a first fit left partly
// done, a piece of a recalled lot, and a piece that failed. NOW is Monday 21 September 2026, 12 noon in India. Every
// name, number and price is made up.

import { aGenericFirstFit, aPackage, aPerson } from "../fixtures/index.ts";
import { AT, writeRow } from "../fixtures/rows.ts";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { insertRow } from "../../../src/lib/sql.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { createStubPayments } from "../../../src/providers/payments/stub.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { IMRAN, NATURAL, ROHIT, WEDNESDAY, bindings, holdOf, rohit, technician, visit } from "./ops-visits-fixtures.ts";

const opsApp = () => appFor("local", fakeDependencies({ payments: createStubPayments() }), {}, "ops");

const book = (body: object) =>
  request(
    opsApp(),
    "/api/visits",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://maneman.test" },
      body: JSON.stringify(body),
    },
    bindings(),
  );

const owed = async (kind: string) => {
  const answer = await request(opsApp(), `/api/visits/availability?client=${ROHIT}&kind=${kind}`);
  return (await answer.json<{ owed: { id: string; why: string; piece_code: string | null }[] }>()).owed;
};

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aGenericFirstFit();
  await technician(IMRAN, "Imran Qureshi", "IQ");
  await aPackage({ code: NATURAL.tier, name: NATURAL.name, firstFit: NATURAL.amount, validFrom: "2026-09-01" });
});

/** Rohit's first fit, left partly done on Saturday: the piece in the kit was not theirs. */
async function partlyDoneFit(): Promise<string> {
  const id = await visit(ROHIT, "first_fit", "terminated", "2026-09-19T04:30:00.000Z", IMRAN);
  await env.DB.prepare(
    `INSERT INTO visit_outcomes (id, appointment_id, ended_at, outcome, partial_reason, updated_at)
     VALUES ('visit-row-1', ?1, '2026-09-19T06:00:00.000Z', 'partial', 'piece_not_ready', ?2)`,
  )
    .bind(id, NOW.toISOString())
    .run();
  return id;
}

/** A piece fitted to Rohit in August. */
async function piece(failedAt: string | null): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO pieces (id, fsm_id, person_id, piece_code, fitted_at, replacement_due_at, failed_at, synced_at)
     VALUES ('piece-1', 'piece-1', ?1, 'MM-ESS-0000001-B', '2026-08-01', '2027-01-28', ?2, ?3)`,
  )
    .bind(ROHIT, failedAt, NOW.toISOString())
    .run();
}

describe("a first fit left partly done", () => {
  it("is booked again free, with no late fee, and its Tasks row closes", async () => {
    await rohit("consulted");
    const fit = await partlyDoneFit();
    expect(await owed("first_fit")).toEqual([
      { id: fit, why: "partial", piece_code: null, since: expect.any(String) as string },
    ]);

    const answer = await book({
      client: ROHIT,
      kind: "first_fit",
      tier: NATURAL.tier,
      date: WEDNESDAY,
      window: "morning",
      covers: fit,
    });
    expect(answer.status).toBe(201);
    const body = await answer.json<{ hold_id: string; pays: string; price: { amount: number } }>();
    expect(body).toMatchObject({ pays: "nothing", price: { amount: 0 } });
    expect(await holdOf(body.hold_id)).toMatchObject({ amount: 0, pay_by_link: 0, no_show_charge: "nothing" });
    const fee = await env.DB.prepare("SELECT late_change_charge, late_fee_ex_gst FROM slot_holds WHERE id = ?1")
      .bind(body.hold_id)
      .first();
    expect(fee).toEqual({ late_change_charge: "nothing", late_fee_ex_gst: null });

    const closed = await env.DB.prepare("SELECT closed_by FROM task_closures WHERE subject_id = ?1").bind(fit).first();
    expect(closed).toEqual({ closed_by: "ops@localhost" });
    const audit = await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'visit.book'").first<{
      detail: string;
    }>();
    expect(JSON.parse(audit?.detail ?? "{}")).toMatchObject({ covers: fit, covers_why: "partial" });
    expect(await owed("first_fit")).toEqual([]);
  });

  it("is refused once made good, and with a code, which a free visit has no use for", async () => {
    await rohit("consulted");
    const fit = await partlyDoneFit();
    const asked = { client: ROHIT, kind: "first_fit", tier: NATURAL.tier, date: WEDNESDAY, window: "morning" };

    const withCode = await book({ ...asked, covers: fit, code: "TENPC" });
    expect(withCode.status).toBe(400);
    expect(await withCode.json()).toMatchObject({ error: { code: "invalid_request", fields: ["covers"] } });
    const asReplacement = await book({ ...asked, kind: "replacement", tier: "standard", covers: fit });
    expect(asReplacement.status).toBe(400);
  });
});

describe("a piece to replace", () => {
  it("that failed is owed a replacement, free, until one is booked", async () => {
    await rohit("fitted");
    await piece("2026-09-18T06:00:00.000Z");
    expect(await owed("replacement")).toMatchObject([{ id: "piece-1", why: "failed", piece_code: "MM-ESS-0000001-B" }]);
    expect(await owed("first_fit")).toEqual([]);

    const answer = await book({
      client: ROHIT,
      kind: "replacement",
      date: WEDNESDAY,
      window: "morning",
      covers: "piece-1",
    });
    expect(answer.status).toBe(201);
    expect(await answer.json()).toMatchObject({ pays: "nothing", price: { amount: 0 } });
    expect(await owed("replacement")).toEqual([]);
  });

  // A replacement is booked only once its hair system's month comes (docs/decisions/0253-replacement-when-due-and-change-of-hair-system.md),
  // by ops as in the app; one owed free is booked whenever it suits.
  it("still worn, and not owed, is booked by ops only from the month it falls due", async () => {
    await rohit("fitted");
    await piece(null);

    const early = await book({ client: ROHIT, kind: "replacement", date: WEDNESDAY, window: "morning" });
    expect(early.status).toBe(422);
    expect(await early.json()).toMatchObject({ error: { code: "not_bookable" } });
  });

  it("is booked by ops once while one is booked: a second is refused", async () => {
    await rohit("fitted");
    await env.DB.prepare(
      `INSERT INTO pieces (id, fsm_id, person_id, piece_code, fitted_at, replacement_due_at, synced_at)
       VALUES ('piece-due', 'piece-due', ?1, 'MM-ESS-0000002-B', '2026-03-30', '2026-09-30', ?2)`,
    )
      .bind(ROHIT, NOW.toISOString())
      .run();
    const first = await book({ client: ROHIT, kind: "replacement", date: WEDNESDAY, window: "morning" });
    expect(first.status).toBe(201);
    // Its link is open, so a second would double it.
    const second = await book({ client: ROHIT, kind: "replacement", date: WEDNESDAY, window: "evening" });
    expect(await second.json()).toMatchObject({ error: { code: "already_booked" } });
  });

  it("is refused by ops while a replacement is booked and still to happen", async () => {
    await rohit("fitted");
    await env.DB.prepare(
      `INSERT INTO pieces (id, fsm_id, person_id, piece_code, fitted_at, replacement_due_at, synced_at)
       VALUES ('piece-due', 'piece-due', ?1, 'MM-ESS-0000002-B', '2026-03-30', '2026-09-30', ?2)`,
    )
      .bind(ROHIT, NOW.toISOString())
      .run();
    await visit(ROHIT, "replacement", "scheduled", "2026-09-25T04:30:00.000Z", IMRAN);
    const second = await book({ client: ROHIT, kind: "replacement", date: WEDNESDAY, window: "evening" });
    expect(second.status).toBe(422);
    expect(await second.json()).toMatchObject({ error: { code: "not_bookable" } });
  });

  it("of a recalled lot is owed for the recall; one still worn and not recalled is owed nothing", async () => {
    await rohit("fitted");
    await piece(null);
    expect(await owed("replacement")).toEqual([]);
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO consumables (code, name, unit, unit_cost, created_at, updated_at)
         VALUES ('hs1', 'Essential 8x10 1B', 'piece', 1200000, ?1, ?1)`,
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO stock_lots (id, consumable_code, lot_code, expires_on, received_at)
         VALUES ('lot-1', 'hs1', 'MHI-E810', NULL, ?1)`,
      ).bind(NOW.toISOString()),
      env.DB.prepare(
        `INSERT INTO recalls (id, number, lot_id, reason, raised_by, raised_at)
         VALUES ('rcl-1', 1, 'lot-1', 'Shedding', 'ops@localhost', ?1)`,
      ).bind(NOW.toISOString()),
      env.DB.prepare("INSERT INTO recall_pieces (recall_id, piece_id, due_before) VALUES ('rcl-1', 'piece-1', NULL)"),
    ]);
    expect(await owed("replacement")).toMatchObject([{ id: "piece-1", why: "recall" }]);

    await env.DB.prepare("UPDATE recalls SET closed_at = ?1, closed_by = 'ops@localhost'")
      .bind(NOW.toISOString())
      .run();
    expect(await owed("replacement")).toEqual([]);
  });
});

// Each owed to Rohit and to another client; booking what makes Rohit's good takes his task alone off the board.
describe("what a free visit makes good, as its booking takes it off the board", () => {
  const SATURDAY = "2026-09-19T04:30:00.000Z";
  /** A piece fitted to the client in August, due in January unless it says, failed where it says. */
  const pieceOf = async (person: string, due: { failed_at?: string; replacement_due_at?: string }) => {
    const id = `piece-${person}`;
    const fitted = { fitted_at: "2026-08-01", replacement_due_at: "2027-01-28", ...due, synced_at: AT };
    await writeRow(
      "pieces",
      { id, fsm_id: id, person_id: person, piece_code: `MM-ESS-${person.slice(0, 7)}-B`, ...fitted },
      {},
    );
    return id;
  };
  const OWED = {
    partial_visit: async (person) => {
      const fit = await visit(person, "first_fit", "terminated", SATURDAY, IMRAN);
      const partly = { outcome: "partial", partial_reason: "piece_not_ready", ended_at: SATURDAY, updated_at: AT };
      await writeRow("visit_outcomes", { id: `row-${fit}`, appointment_id: fit, ...partly }, {});
      return { task: fit, covers: fit, kind: "first_fit", tier: NATURAL.tier };
    },
    recall_call: async (person) => {
      // A recall brings the piece's due day forward to the day it is raised.
      const piece = await pieceOf(person, { replacement_due_at: "2026-09-21" });
      const lot = { consumable_code: "hs1", lot_code: "MHI-E810", received_at: AT };
      const recall = { number: 1, lot_id: "lot-1", reason: "Shedding", raised_by: "ops@localhost", raised_at: AT };
      await env.DB.batch([
        env.DB.prepare(
          `INSERT OR IGNORE INTO consumables (code, name, unit, unit_cost, created_at, updated_at)
           VALUES ('hs1', 'Essential 8x10 1B', 'piece', 1200000, ?1, ?1)`,
        ).bind(AT),
        insertRow(env.DB, "stock_lots", { id: "lot-1", ...lot }, "ON CONFLICT DO NOTHING"),
        insertRow(env.DB, "recalls", { id: "rcl-1", ...recall }, "ON CONFLICT DO NOTHING"),
        insertRow(env.DB, "recall_pieces", { recall_id: "rcl-1", piece_id: piece, due_before: "2027-01-28" }),
      ]);
      return { task: person, covers: piece, kind: "replacement" };
    },
    made_to_order_ask: async (person) => {
      const piece = await pieceOf(person, { failed_at: "2026-09-18T06:00:00.000Z" });
      const ask = { person_id: person, kind: "replacement", tier: NATURAL.tier, requested_at: AT };
      await writeRow("made_to_order_asks", { id: `ask-${person}`, ...ask }, {});
      return { task: `ask-${person}`, covers: piece, kind: "replacement" };
    },
  } satisfies Record<
    string,
    (person: string) => Promise<{ task: string; covers: string; kind: string; tier?: string }>
  >;

  it.each(Object.entries(OWED))(
    "takes a client's %s off the board as booked, by who booked, and no one else's",
    async (group, owe) => {
      await rohit(group === "partial_visit" ? "consulted" : "fitted");
      const { task, ...asked } = await owe(ROHIT);
      const other = (await owe((await aPerson({ name: "Kabir Sood" })).id ?? "")).task;
      const board = async () =>
        (await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS)).tasks
          .filter((each) => each.group === group)
          .map((each) => each.id)
          .sort();
      expect(await board()).toEqual([task, other].sort());

      const answer = await book({ client: ROHIT, date: WEDNESDAY, window: "morning", ...asked });

      expect(answer.status).toBe(201);
      expect(await board()).toEqual([other]);
      const exits = await env.DB.prepare(
        "SELECT task_group, subject_id, person_id, how, closed_by FROM task_exits",
      ).all();
      expect(exits.results.filter((exit) => exit.task_group === group)).toEqual([
        { task_group: group, subject_id: task, person_id: ROHIT, how: "visit_booked", closed_by: "ops@localhost" },
      ]);
      expect(exits.results.filter((exit) => exit.person_id !== ROHIT)).toEqual([]);
    },
  );
});
