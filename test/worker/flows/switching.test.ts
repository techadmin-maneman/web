// A flow switched off and on from the console (src/domain/flows/switching.ts): who is in it is stopped only where ops say
// so, what came about while it was off stays unsent once it is on again, and no one switches a locked flow.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { AFTER_DEMO, FIT_NUDGES } from "../../../src/domain/flows/after-visit.ts";
import type { App } from "../../../src/http/context.ts";
import { aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW } from "../helpers.ts";
import { post } from "../ops/staff-fixtures.ts";
import { passOf, remindOfTomorrow } from "./timed-pass.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
const HOUR = 3_600_000;
let ops: App;

const switched = async (on: boolean, stop_them = false, id = "after") =>
  (await post(ops, `/api/flows/${id}/switch`, { on, stop_them })).status;
const runs = async () =>
  (await env.DB.prepare("SELECT outcome FROM flow_runs").all<{ outcome: string | null }>()).results.map(
    ({ outcome }) => outcome,
  );
const demoAt = (at: number) =>
  aVisit({
    person_id: PERSON,
    type: "consultation",
    status: "completed",
    window_start: new Date(at).toISOString(),
    synced_at: new Date(at + HOUR).toISOString(),
    technician_id: "t1",
  });
const evening = (days = 0) => new Date(Date.parse("2026-09-21T12:30:00Z") + days * 24 * HOUR);

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  ops = appFor("local", fakeDependencies(), {}, "ops");
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON });
  await aConsent(PERSON);
});

it("keeps whoever is in it where ops let them finish, and stops them where they say so", async () => {
  await demoAt(NOW.getTime() - 6 * HOUR);
  await passOf([AFTER_DEMO], evening());
  expect(await switched(false)).toBe(200);
  expect(await runs()).toEqual([null]);
  expect(await switched(true)).toBe(200);
  expect(await switched(false, true)).toBe(200);
  expect(await runs()).toEqual(["left"]);
  // On again, nobody stopped starts over.
  expect(await switched(true)).toBe(200);
  await passOf([AFTER_DEMO], evening());
  expect(await runs()).toEqual(["left"]);
});

it("stops nobody where it was switched off first by another, who let them finish", async () => {
  await demoAt(NOW.getTime() - 6 * HOUR);
  await passOf([AFTER_DEMO], evening());
  expect([await switched(false), await switched(false, true)]).toEqual([200, 409]);
  expect(await runs()).toEqual([null]);
});

it("sends whoever finishes what is left of it, and those stopped nothing", async () => {
  const sent = async (stop: boolean) => {
    await env.DB.prepare("DELETE FROM outbound_messages").run();
    await demoAt(NOW.getTime() - 6 * HOUR);
    await passOf([AFTER_DEMO], evening());
    await switched(false, stop);
    const nudged = await passOf([FIT_NUDGES], evening(2), { held: { awaiting: new Set(), reviewLink: null } });
    await switched(true);
    return nudged.length;
  };
  await aConsent(PERSON, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1", granted: 1 });
  expect([await sent(false), await sent(true)]).toEqual([1, 0]);
});

it("still reminds of a visit moved while it was off, and of none booked then", async () => {
  const visit = (day: number) => new Date(Date.parse("2026-09-21T06:30:00Z") + day * 24 * HOUR).toISOString();
  const demo = { person_id: PERSON, technician_id: "t1", type: "consultation" } as const;
  const { id } = await aVisit({ ...demo, window_start: visit(1) });
  await remindOfTomorrow(evening());
  await switched(false, false, "day");
  await env.DB.prepare("UPDATE appointments SET window_start = ?2 WHERE id = ?1").bind(id, visit(2)).run();
  await aVisit({ ...demo, window_start: visit(2.1) });
  expect(await remindOfTomorrow(evening(1))).toHaveLength(1);
  expect(await runs()).toEqual(["superseded", null]);
  // Those stopped are the ones still in it, and a visit of theirs moved then starts nothing.
  await switched(true, false, "day");
  await switched(false, true, "day");
  // The one booked while it was off is in it since it was on.
  expect(await runs()).toEqual(["superseded", "left", "left"]);
  await env.DB.prepare("UPDATE appointments SET window_start = ?2 WHERE id = ?1").bind(id, visit(4)).run();
  expect(await remindOfTomorrow(evening(3))).toHaveLength(0);
  expect(await runs()).toEqual(["superseded", "left", "left"]);
});

it.each([
  ["lets them finish", [[false]], 1],
  ["stops them too", [[false, true]], 0],
  ["is on again, those it stopped stopped", [[false, true], [true]], 0],
  ["is on again, those it let finish in it", [[false], [true]], 1],
] as const)("counts those with their first wait still to come as in it: it %s", async (_, turns, reminded) => {
  // Booked three days ahead, so in no run before the evening before.
  await aVisit({
    person_id: PERSON,
    technician_id: "t1",
    type: "consultation",
    window_start: new Date(Date.parse("2026-09-24T06:30:00Z")).toISOString(),
  });
  for (const [on, stop] of turns) expect(await switched(on, stop, "day")).toBe(200);
  expect(await remindOfTomorrow(evening(2))).toHaveLength(reminded);
});

it("takes whoever started while it was off once it is on, for what is still to come", async () => {
  await switched(false);
  await demoAt(NOW.getTime() - 6 * HOUR);
  await passOf([AFTER_DEMO], evening());
  expect(await runs()).toEqual([]);
  await switched(true);
  expect(await passOf([AFTER_DEMO], evening())).toHaveLength(1);
  expect(await runs()).toEqual([null]);
  // One long done is past anything the flow would send it.
  for (const table of ["outbound_messages", "flow_steps_done", "flow_runs"])
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  expect(await passOf([AFTER_DEMO, FIT_NUDGES], evening(20))).toHaveLength(0);
});

it("is switched once, never where it is locked, and each is in the activity log", async () => {
  expect([await switched(false), await switched(false), await switched(true)]).toEqual([200, 409, 200]);
  expect([await switched(false, false, "payments"), await switched(false, false, "nothing")]).toEqual([409, 404]);
  const { results } = await env.DB.prepare(
    "SELECT action FROM audit_log WHERE subject_kind = 'flow' ORDER BY rowid",
  ).all<{ action: string }>();
  expect(results.map(({ action }) => action)).toEqual(["flow.off", "flow.on"]);
});
