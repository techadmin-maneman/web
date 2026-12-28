// What somebody was told on a call WhatsApp will confirm, by a seeded chance: yeses on two calls, answers in time, bookings,
// moves, cancellations, ops' moves and calls that reach them, written in any order. After each, Care's board is held against
// the rule told plainly here (docs/decisions/0476-a-visit-moved-on-a-call.md). Everyone in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { answeredInTime, keepLateYes } from "../../../src/domain/calls/late-yeses.ts";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { createLogger } from "../../../src/log.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { captureLogs, markDatabase } from "../basics.ts";
import { IMRAN, technician, visit } from "../booking/client-booking-fixtures.ts";
import { aHold } from "../fixtures/index.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { chanceOf } from "./agents-by-chance.ts";
import { keptToUs } from "./kept-to-us.ts";
import { after, logged, MOBILE, PERSON, run } from "./someone-to-call.ts";

const CALLS = ["55555555-5555-4555-8555-5555555555d1", "55555555-5555-4555-8555-5555555555d2"] as const;
const STARTS = ["2026-10-09", "2026-10-10", "2026-10-11"].map((day) => `${day}T06:00:00.000Z`);
const iso = (minutes: number) => after(minutes).toISOString();

interface Yes {
  readonly call: string;
  readonly what: "demo" | "move";
  readonly start: string;
  readonly at: number;
}
interface Hold {
  readonly call: string | null;
  readonly start: string;
  readonly at: number;
  state: "held" | "booked" | "released";
}

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
  await technician(IMRAN, "Imran Qureshi", "IQ");
  for (const call of CALLS) await keptToUs(call);
});

it.each(Array.from({ length: 24 }, (_none, seed) => seed + 1))(
  "is Care's only where it is not so, seed %i",
  async (seed) => {
    const chance = chanceOf(seed);
    const pick = <Item>(of: readonly Item[]): Item => of[Math.floor(chance() * of.length)] as Item;
    const kept = new Map<string, Yes>();
    const holds: Hold[] = [];
    const visits: { id: string; start: string; isOff: boolean }[] = [];
    /** When anything else was done that ends the task: a visit called off, its start changed by ops, a call that reached them. */
    const done: number[] = [];
    const landing: { readonly yes?: Yes; readonly land: () => Promise<unknown> }[] = [];

    const says = (yes: Yes) => ({
      yes,
      land: async () => {
        const asked = { callId: yes.call, what: yes.what, startsAt: yes.start, askedAt: iso(yes.at) };
        const alertOnce = () => Promise.reject(new Error("kept at once"));
        const deps = { db: env.DB, alertOnce, log: createLogger(), known: {}, worked: Promise.resolve() };
        await keepLateYes(asked, { ...deps, tries: { at: [0], eachMs: 10_000 } });
        if ((kept.get(yes.call)?.at ?? -1) < yes.at) kept.set(yes.call, yes);
      },
    });
    const books = async (hold: Hold) => {
      const more = hold.call === null ? {} : { call_id: hold.call };
      const id = crypto.randomUUID();
      await aHold({
        id,
        person_id: PERSON,
        technician_id: IMRAN,
        starts_at: hold.start,
        confirmed_at: iso(hold.at),
        ...more,
      });
      holds.push(hold);
      return async () => {
        hold.state = chance() < 0.7 ? "booked" : "released";
        if (hold.state === "released") return run("UPDATE slot_holds SET state = 'released' WHERE id = ?1", id);
        const made = await visit(PERSON, "consultation", "scheduled", hold.start, IMRAN);
        visits.push({ id: made, start: hold.start, isOff: false });
        return run("UPDATE slot_holds SET state = 'booked', appointment_id = ?2 WHERE id = ?1", id, made);
      };
    };
    const callsOff = async (at: number) => {
      const one = visits.find(({ isOff }) => !isOff);
      if (one === undefined) return;
      await run("UPDATE appointments SET status = 'cancelled' WHERE id = ?1", one.id);
      await run(
        `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, created_at)
       VALUES ('c-' || ?1, ?1, ?2, 'cancelled', 'free', ?3, ?4)`,
        ...[one.id, PERSON, one.start, iso(at)],
      );
      one.isOff = true;
      done.push(at);
    };
    /** Ops' own move; to the start it has already it is the evening's re-plan. */
    const opsMove = async (at: number, to: string) => {
      const one = visits.find(({ isOff }) => !isOff);
      if (one === undefined) return;
      await run(
        `INSERT INTO dispatch_moves (id, appointment_id, was_technician_id, now_technician_id, was_start, now_start, reason,
         actor, created_at, updated_at, write_state, fsm_write_state) VALUES (?1, ?2, ?3, ?3, ?4, ?5, 'client_asked', 'ops', ?6, ?6, 'written', 'written')`,
        ...[crypto.randomUUID(), one.id, IMRAN, one.start, to, iso(at)],
      );
      await run("UPDATE appointments SET window_start = ?2 WHERE id = ?1", one.id, to);
      if (one.start !== to) done.push(at);
      one.start = to;
    };
    /** Asked again on the same call and answered in time, once what was said before it is written. */
    const answered = async (call: string, start: string, at: number) => {
      if (landing.some(({ yes }) => yes?.call === call)) return;
      await answeredInTime(env.DB, { callId: call, startsAt: start, askedAt: iso(at) });
      if (kept.get(call)?.start === start) kept.delete(call);
    };

    const expected = () => {
      const [last] = [...kept.values()].sort((a, b) => b.at - a.at);
      if (last === undefined) return [];
      const waits = (hold: Hold) => hold.state === "held" && hold.call === last.call;
      const hasIt =
        visits.some(({ start, isOff }) => start === last.start && !isOff) ||
        holds.some((hold) => waits(hold) && hold.start === last.start);
      const isSince =
        done.some((at) => at > last.at) ||
        holds.some((hold) => hold.at > last.at && (hold.state === "booked" || waits(hold)));
      return hasIt || isSince ? [] : [[last.what === "demo" ? "told_booked" : "told_moved", last.call]];
    };
    const holdsTrue = async () => {
      const { tasks } = await outstandingTasks(env.DB, after(30), TASK_SLA_HOURS, {});
      const told = tasks.filter(({ group }) => group === "told_booked" || group === "told_moved");
      expect(told.map(({ group, id }) => [group, id])).toEqual(expected());
    };

    for (let at = 1; at <= 10; at += 1) {
      const [does, call, start] = [chance(), pick(CALLS), pick(STARTS)];
      if (does < 0.45) landing.push(says({ call, start, at, what: pick(["demo", "move"]) }));
      else if (does < 0.68) landing.push({ land: await books({ call: pick([call, null]), start, at, state: "held" }) });
      else if (does < 0.78) await answered(call, start, at);
      else if (does < 0.86) await callsOff(at);
      else if (does < 0.95) await opsMove(at, start);
      else {
        await logged(`l-${String(at)}`, "spoke", at);
        done.push(at);
      }
      await holdsTrue();
      if (chance() < 0.6 && landing.length > 0) {
        await landing.splice(Math.floor(chance() * landing.length), 1)[0]?.land();
        await holdsTrue();
      }
    }
    while (landing.length > 0) {
      await landing.splice(Math.floor(chance() * landing.length), 1)[0]?.land();
      await holdsTrue();
    }
  },
);
