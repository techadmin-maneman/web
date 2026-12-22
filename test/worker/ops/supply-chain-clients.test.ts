// Whom Supply chain's tasks about a client name them to (docs/decisions/0174-custom-orders.md): a login with Clients &
// care View where the client is, on the board and in Done, and a recall's list of who wears its hair patches. Any other
// is told what the task is about, never whose it is. A custom order's own two are in
// test/worker/purchasing/custom-orders-by-hand.test.ts. Every name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { exitStatement } from "../../../src/domain/ops/task-exits.ts";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { erasePerson } from "../../../src/domain/privacy/erasure.ts";
import { indiaDate } from "../../../src/lib/india-time.ts";
import { createLogger } from "../../../src/log.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { servedPincode } from "../app/client-profile-fixtures.ts";
import { AT, writeRow } from "../fixtures/rows.ts";
import { markDatabase, NOW, request } from "../helpers.ts";
import { JOB, PERSON, SAMEER, working } from "../job-fixtures.ts";
import { enforce, listStaff, opsAs, person, post } from "./staff-fixtures.ts";

const STOCK = "stock.gurgaon@maneman.test";
const BOTH = "ops.gurgaon@maneman.test";
const ELSEWHERE = "head@maneman.test";
const CLOSER = "stock.lead@maneman.test";
const PIECE = "MM-TST-0004417-K";
const ASK = "33333333-3333-4333-8333-3333333333a1";
const KINDS = ["replacement_order", "made_to_order_ask", "stock_at_risk", "consumables_short"] as const;
type Kind = (typeof KINDS)[number];

let client: { name: string; mobile: string };
let start: string;

/** What each goes by for a reader who may not see the client. */
const goesBy = (kind: Kind) =>
  ({
    replacement_order: { id: "piece-1", facts: { piece_code: PIECE } },
    made_to_order_ask: { id: ASK, facts: { name: "essential" } },
    stock_at_risk: { id: JOB, facts: { starts_at: start } },
    consumables_short: { id: JOB, facts: { starts_at: start } },
  })[kind];

const readBy = async (email: string, path: string) => {
  const answer = await request(opsAs(person(email)), path);
  expect(answer.status).toBe(200);
  return answer.text();
};

const boardOf = (said: string, kind: Kind) =>
  (JSON.parse(said) as { groups: { group: string; tasks: unknown[] }[] }).groups.find((each) => each.group === kind)
    ?.tasks ?? [];

const doneOf = (said: string) => (JSON.parse(said) as { tasks: unknown[] }).tasks;

const expectKept = (said: string) => {
  for (const theirs of [PERSON, client.name, client.mobile]) expect(said).not.toContain(theirs);
};

beforeEach(async () => {
  await markDatabase();
  await working("first_fit");
  await servedPincode("122018", "Gurgaon");
  await writeRow(
    "pieces",
    { id: "piece-1", fsm_id: "piece-1", person_id: PERSON, piece_code: PIECE, synced_at: AT },
    { fitted_at: "2026-04-01", replacement_due_at: "2026-10-01" },
  );
  await writeRow(
    "made_to_order_asks",
    { id: ASK, person_id: PERSON, requested_at: AT },
    { kind: "replacement", tier: "essential" },
  );
  await env.DB.prepare("UPDATE appointments SET one_visit = 'booked' WHERE id = ?1").bind(JOB).run();
  await writeRow("stock_risks", { appointment_id: JOB, city: "Gurgaon", found_at: AT }, {});
  await writeRow(
    "consumable_shortfalls",
    { appointment_id: JOB, technician_id: SAMEER, recorded_at: AT },
    { reason: "ran_out", short: "[]" },
  );
  client = (await env.DB.prepare("SELECT name, mobile_e164 AS mobile FROM people WHERE id = ?1")
    .bind(PERSON)
    .first<typeof client>()) ?? { name: "", mobile: "" };
  start =
    (await env.DB.prepare("SELECT window_start FROM appointments WHERE id = ?1")
      .bind(JOB)
      .first<string>("window_start")) ?? "";
  await listStaff(STOCK, ["supply_chain:view:national"]);
  await listStaff(BOTH, ["supply_chain:view:national", "clients_care:view:city:Gurgaon"]);
  await listStaff(ELSEWHERE, ["supply_chain:view:national", "clients_care:view:city:Mumbai"]);
  await listStaff(CLOSER, ["supply_chain:act:national"]);
  await enforce();
});

describe("Supply chain's tasks about a client", () => {
  it.each(KINDS)("name them on the board only to who may see them there: %s", async (kind) => {
    const named = { id: PERSON, name: client.name };
    expect(boardOf(await readBy(BOTH, "/api/tasks"), kind)).toMatchObject([{ ...goesBy(kind), person: named }]);
    for (const email of [STOCK, ELSEWHERE]) {
      const said = await readBy(email, "/api/tasks");
      expect(boardOf(said, kind)).toMatchObject([{ ...goesBy(kind), person: null }]);
      expectKept(said);
    }
    // Asked for by the client's ID, it is not said to be theirs.
    expect(boardOf(await readBy(BOTH, `/api/tasks?person=${PERSON}`), kind)).toHaveLength(1);
    expect(boardOf(await readBy(STOCK, `/api/tasks?person=${PERSON}`), kind)).toEqual([]);
  });

  it.each(KINDS)("name them in Done only to who may see them there: %s", async (kind) => {
    const { tasks } = await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS, { person: PERSON });
    const theirs = tasks.filter((task) => task.group === kind);
    expect(theirs).toHaveLength(1);
    await exitStatement(env.DB, theirs, { how: "other", by: null, at: NOW }).run();
    const day = indiaDate(NOW);
    const path = `/api/tasks/done?from=${day}&to=${day}&group=${kind}`;
    const { facts } = goesBy(kind);
    expect(doneOf(await readBy(BOTH, path))).toMatchObject([{ person: { id: PERSON, name: client.name }, facts }]);
    for (const email of [STOCK, ELSEWHERE]) {
      const said = await readBy(email, path);
      expect(doneOf(said)).toMatchObject([{ person: null, erased: false, facts }]);
      expectKept(said);
    }
  });

  it.each(["made_to_order_ask", "consumables_short"] as const)(
    "keep whose they were when closed by a login that may not see them: %s",
    async (kind) => {
      const reason = "Spoke to them, no longer wanted";
      const { id } = goesBy(kind);
      const closed = await post(opsAs(person(CLOSER)), `/api/tasks/${kind}/${id}/close`, { reason });
      expect(closed.status).toBe(204);
      expect(await closed.text()).toBe("");
      const exit = () =>
        env.DB.prepare("SELECT person_id, city, subject, reason FROM task_exits WHERE task_group = ?1")
          .bind(kind)
          .first();
      expect(await exit()).toEqual({ person_id: PERSON, city: "Gurgaon", subject: client.name, reason });

      const day = indiaDate(NOW);
      const path = `/api/tasks/done?from=${day}&to=${day}&group=${kind}`;
      expect(doneOf(await readBy(BOTH, path))).toMatchObject([{ person: { id: PERSON, name: client.name }, reason }]);
      // Why it was closed is staff's words about the client, so it goes with their name.
      for (const email of [STOCK, ELSEWHERE, CLOSER]) {
        const said = await readBy(email, path);
        expect(doneOf(said)).toMatchObject([{ person: null, reason: null }]);
        expectKept(said);
      }

      await erasePerson({ env, personId: PERSON, now: NOW, log: createLogger() });
      expect(await exit()).toMatchObject({ person_id: PERSON, subject: null, reason: null });
    },
  );
});

describe("a recall's list of who wears its hair patches", () => {
  it("names each only to who may see them, so a hair patch's label leads nobody else to its client", async () => {
    await writeRow(
      "consumables",
      { code: "tst", name: "Test patch", unit: "piece", unit_cost: 0 },
      { created_at: AT, updated_at: AT },
    );
    await writeRow("stock_lots", { id: "lot-1", consumable_code: "tst", lot_code: "BAD", received_at: AT }, {});
    await writeRow(
      "stock_units",
      { id: "unit-1", code: PIECE, serial: 4417, consumable_code: "tst", lot_id: "lot-1" },
      { state: "fitted", labelled_at: AT, moved_at: AT, appointment_id: JOB },
    );
    await writeRow(
      "recalls",
      { id: "recall-1", number: 1, lot_id: "lot-1", reason: "Shedding" },
      { raised_by: "ops@maneman.test", raised_at: AT },
    );
    const wornOf = (said: string) => (JSON.parse(said) as { worn: unknown[] }).worn;
    const path = "/api/recalls/recall-1";

    expect(wornOf(await readBy(BOTH, path))).toMatchObject([
      { piece_code: PIECE, person_id: PERSON, person: client.name },
    ]);
    for (const email of [STOCK, ELSEWHERE]) {
      const said = await readBy(email, path);
      expect(wornOf(said)).toMatchObject([{ piece_code: PIECE, person_id: null, person: null }]);
      expectKept(said);
    }
  });
});
