// A visit moved on a call while something else happens to it (docs/decisions/0476-a-visit-moved-on-a-call.md): the app, another
// call, ops, a check-in, a merge, an erasure; then all of them by a seeded chance, landing in any order. NOW is Monday
// 5 October 2026. Everyone in it is made up.

import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { confirmBooking } from "../../../src/domain/booking/bookings.ts";
import { mergeClients } from "../../../src/domain/merging/merge.ts";
import { createLogger } from "../../../src/log.ts";
import { createStubPayments } from "../../../src/providers/payments/stub.ts";
import { IMRAN, SANDEEP, technician, visit } from "../booking/client-booking-fixtures.ts";
import { racedBy } from "../booking/raced-db.ts";
import { aHold, aPerson } from "../fixtures/index.ts";
import { savedAddress } from "../helpers.ts";
import { chanceOf } from "./agents-by-chance.ts";
import { type Answer, asksWith, CARE, erase, SERVED, setUp } from "./asked-on-a-call.ts";
import { lineToUs } from "./line-to-us.ts";
import { approve } from "./made-up-agents.ts";
import { heldAt } from "./slow-database.ts";
import { MOBILE, NOW, PERSON, run } from "./someone-to-call.ts";

const FRIDAY_AT = "2026-10-09T06:00:00.000Z";
const SATURDAY = { day: "2026-10-10", time: "15:00" };
const MONDAY = { day: "2026-10-12", time: "11:30" };
type Time = typeof SATURDAY;

const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
const startOf = ({ day, time }: Time) => new Date(`${day}T${time}:00+05:30`).toISOString();
const count = async (from: string) =>
  (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${from}`).first<number>("n")) ?? 0;
const stands = () =>
  env.DB.prepare("SELECT window_start AS start, status, person_id FROM appointments WHERE id = ?1")
    .bind(theirs)
    .first<{ start: string; status: string; person_id: string }>();

let theirs = "";
beforeEach(async () => {
  await setUp();
  await technician(SANDEEP, "Sandeep Rawat", "SR");
  await approve("calls_to_us", { books: "move" });
  await run(
    "UPDATE call_agents SET kind_version = (SELECT MAX(version) FROM call_kind_versions WHERE kind_id = 'calls_to_us')",
  );
  await savedAddress(PERSON, SERVED);
  theirs = await visit(PERSON, "service", "scheduled", FRIDAY_AT, IMRAN);
});

/** Somebody calls us from their number; what the provider hands back on that call. */
async function rings(id: string): Promise<string> {
  await lineToUs().rings(id, MOBILE);
  const row = env.DB.prepare("SELECT id FROM calls_to_us WHERE provider_call_id = ?1").bind(id);
  return `${(await row.first<string>("id")) ?? ""}.0`;
}
const moves = async (reference: string, to: Time, saidAt: number, db?: D1Database): Promise<Answer> =>
  (await asksWith("move", JSON.stringify({ reference, ...to }), { now: at(saidAt), ...(db && { db }) })).body;

/** A move of it pressed in the app at `saidAt`, which waits to be booked until it lands. */
async function pressed(to: Time, saidAt: number): Promise<() => Promise<unknown>> {
  const id = crypto.randomUUID();
  const said = at(saidAt).toISOString();
  await aHold({
    ...{ id, person_id: PERSON, technician_id: SANDEEP, tier: "standard", minutes: 90, date: to.day },
    ...{
      starts_at: startOf(to),
      confirmed_at: said,
      created_at: said,
      moves_appointment_id: theirs,
      move_kind: "move",
    },
  });
  const deps = { db: env.DB, payments: createStubPayments(), now: at(saidAt), log: createLogger() };
  return () => confirmBooking(deps, id);
}
const opsMove = (to: Time, saidAt: number) =>
  env.DB.batch([
    env.DB.prepare(
      `INSERT INTO dispatch_moves (id, appointment_id, was_technician_id, now_technician_id, was_start, now_start, reason, actor,
         fsm_write_state, write_state, created_at, updated_at)
       SELECT ?1, id, technician_id, technician_id, window_start, ?2, 'client_asked', 'ops@maneman.test', 'written', 'written', ?3, ?3
         FROM appointments WHERE id = ?4`,
    ).bind(crypto.randomUUID(), startOf(to), at(saidAt).toISOString(), theirs),
    env.DB.prepare("UPDATE appointments SET window_start = ?1 WHERE id = ?2").bind(startOf(to), theirs),
  ]);
const becomes = (status: string) => run("UPDATE appointments SET status = ?1 WHERE id = ?2", status, theirs);

async function merges(): Promise<void> {
  const kept = String((await aPerson({ name: "Karan B" })).id);
  const actor = { kind: "staff", id: "ops@maneman.test" } as const;
  expect(await mergeClients(env.DB, { kept, merged: PERSON, actor, requestId: "r", now: NOW })).toBe("merged");
}
const appMoves = async () => (await pressed(MONDAY, 2))();
const anotherCallMoves = async () => {
  expect((await moves(await rings("their other phone"), MONDAY, 2)).answer).toBe("moved");
};

const ON_MONDAY = { answer: "has_visit", visit: { day: MONDAY.day } };
const NONE = { answer: "no_visit" };

describe("a visit changed as a call moves it", () => {
  it.each([
    ["the technician begins it", () => becomes("in_progress"), CARE],
    ["ops cancel it", () => becomes("cancelled"), NONE],
    ["ops move it", () => opsMove(MONDAY, 2), ON_MONDAY],
    ["the app moves it", appMoves, ON_MONDAY],
    ["another call moves it", anotherCallMoves, ON_MONDAY],
    ["their record goes into another", merges, CARE],
    ["they are erased", erase, CARE],
  ])("is not moved by it where, just before the time is held, %s", async (_what, change, answer) => {
    const reference = await rings("theirs");
    let changed: Awaited<ReturnType<typeof stands>> = null;
    const db = racedBy(async () => {
      await change();
      changed = await stands();
    }, "INSERT INTO slot_holds");
    expect(await moves(reference, SATURDAY, 1, db)).toMatchObject(answer);
    expect(changed).not.toBeNull();
    expect(await stands()).toEqual(changed);
    expect(await count("slot_holds WHERE state = 'held'")).toBe(0);
  });

  it.each([
    ["the technician begins it", () => becomes("in_progress"), CARE],
    ["ops cancel it", () => becomes("cancelled"), NONE],
    ["the app moves it", appMoves, ON_MONDAY],
  ])("is not moved by it where, with the time held, %s", async (_what, change, answer) => {
    const reference = await rings("theirs");
    const db = racedBy(change, "INSERT INTO visit_changes");
    expect(await moves(reference, SATURDAY, 1, db)).toMatchObject(answer);
    expect((await stands())?.start).not.toBe(startOf(SATURDAY));
    expect(await count("audit_log WHERE action = 'visit.move'")).toBe(0);
  });
});

describe("moves by chance", () => {
  // Nothing here waits for the clock, so no answer is cut short by a slow machine.
  beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout"] }));
  afterEach(() => vi.useRealTimers());

  const TIMES = ["10", "12", "13", "14"].flatMap((day) =>
    ["09:00", "11:30", "15:00"].map((time) => ({ day: `2026-10-${day}`, time })),
  );

  it.each(Array.from({ length: 24 }, (_none, seed) => seed + 1))("stand as they were said, seed %i", async (seed) => {
    const chance = chanceOf(seed);
    const pick = <Item>(of: readonly Item[]): Item => of[Math.floor(chance() * of.length)] as Item;
    const phones = [await rings("one"), await rings("two")];
    const landing: (() => Promise<unknown>)[] = [];
    const lands = () => landing.splice(Math.floor(chance() * landing.length), 1)[0]?.();
    const isWaiting = () => count("slot_holds WHERE state = 'held'");

    /** What a call was told is true as it is told. */
    const isSo = async (answer: Answer, to: Time) => {
      const now = await stands();
      const waits = await count(`slot_holds WHERE state = 'held' AND starts_at = '${startOf(to)}'`);
      expect(answer.answer).not.toBe("not_yet");
      if (answer.answer === "moved") expect(now?.start === startOf(to) || waits > 0).toBe(true);
      if (answer.answer === "has_visit") expect(startOf(answer.visit as Time)).toBe(now?.start);
      if (answer.answer === "no_visit") expect(now?.status).toBe("cancelled");
    };

    for (let said = 1; said <= 8; said += 1) {
      const [to, does] = [pick(TIMES), chance()];
      if (does < 0.3) await isSo(await moves(pick(phones), to, said), to);
      else if (does < 0.55) {
        const slow = heldAt("FROM serviceable_pincodes p");
        const asked = moves(pick(phones), to, said, slow.db);
        landing.push(async () => {
          slow.letGo(undefined);
          await isSo(await asked, to);
        });
      } else if (does < 0.75) landing.push(await pressed(to, said));
      else if (does < 0.88) {
        if ((await isWaiting()) === 0) await opsMove(to, said);
      } else if (said > 5) await becomes(pick(["in_progress", "cancelled"]));
      if (chance() < 0.5) await lands();
    }
    const over = (await stands())?.status !== "scheduled" ? (await stands())?.start : null;
    while (landing.length > 0) await lands();

    const last = await env.DB.prepare(
      `SELECT start FROM (SELECT starts_at AS start, confirmed_at AS said FROM slot_holds WHERE state = 'booked'
         UNION ALL SELECT now_start, created_at FROM dispatch_moves) ORDER BY said DESC LIMIT 1`,
    ).first<string>("start");
    expect((await stands())?.start).toBe(over ?? last ?? FRIDAY_AT);
    const made = await count("slot_holds WHERE state = 'booked'");
    expect(await count("visit_changes")).toBe(made);
    expect(await count("outbound_messages WHERE kind = 'reschedule_confirmation'")).toBe(made);
    expect(await count("audit_log WHERE action = 'visit.move'")).toBe(
      await count("slot_holds WHERE state = 'booked' AND call_id IS NOT NULL"),
    );
    expect(await isWaiting()).toBe(0);
  });
});
