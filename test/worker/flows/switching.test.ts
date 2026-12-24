// A flow switched off and on from the console (src/domain/flows/switching.ts): who is in it is stopped only where ops say
// so, whoever started it before or meanwhile is in it once it is on again, and no one switches a locked flow.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { AFTER_DEMO, AFTER_FIT, FIT_NUDGES, INVITE } from "../../../src/domain/flows/after-visit.ts";
import { CREDITS_ENDING } from "../../../src/domain/flows/credits-ending.ts";
import { NEXT_SERVICE } from "../../../src/domain/flows/next-service.ts";
import { OWN_PATCH_NUDGE } from "../../../src/domain/flows/own-patch.ts";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import type { App } from "../../../src/http/context.ts";
import { aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW } from "../helpers.ts";
import { post } from "../ops/staff-fixtures.ts";
import { opsPublish } from "./edits.ts";
import { FIGURES, passOf, remindOfTomorrow } from "./timed-pass.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
const HOUR = 3_600_000;
let ops: App;

const run = (sql: string) => env.DB.prepare(sql).run();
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

const START = "2026-08-29T04:30:00.000Z";
const visitDone =
  (type: string, start = NOW.toISOString()) =>
  () =>
    aVisit({
      person_id: PERSON,
      technician_id: "t1",
      type,
      status: "completed",
      window_start: start,
      synced_at: start,
    });
const creditsGiven = () =>
  grantCredits(env.DB, {
    personId: PERSON,
    visits: 1,
    source: "ops",
    sourceId: "o1",
    now: new Date("2026-01-05T06:30:00Z"),
    expiresAt: new Date("2026-10-21T18:29:59.999Z"),
  }).run();
const secondService = async () => {
  await visitDone("service", START)();
  await visitDone("service")();
};
/** The welcome is written as a client is marked as wearing a patch of their own. */
const ownMarked = () =>
  env.DB.prepare(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
     VALUES ('welcome', ?1, ?2, 'own_patch_welcome', 'person', ?2, 'sent', ?1)`,
  )
    .bind(NOW.toISOString(), PERSON)
    .run();

it.each([
  ["fit", visitDone("first_fit"), AFTER_FIT],
  ["service", secondService, INVITE],
  ["credits", creditsGiven, CREDITS_ENDING],
  ["next", visitDone("service", START), NEXT_SERVICE],
  ["own", ownMarked, OWN_PATCH_NUDGE],
] as const)("keeps whoever has started %s and has no run yet, off, and off and on again", async (id, start, source) => {
  await start();
  await switched(false, false, id);
  const open = async () =>
    (await env.DB.prepare("SELECT outcome FROM flow_runs WHERE flow_id = ?1").bind(id).all()).results;
  expect(await open()).toEqual([{ outcome: null }]);
  await switched(true, false, id);
  await passOf([source], evening());
  expect(await open()).toHaveLength(1);
});

it("takes nobody while it is off, though ops' figures come to say they started before it was", async () => {
  await run("UPDATE flows SET begins_at = '2026-01-01T00:00:00.000Z'");
  await run("UPDATE people SET service_every_days = 30");
  const days = (count: number) => new Date(NOW.getTime() + count * 24 * HOUR);
  await grantCredits(env.DB, {
    ...{ personId: PERSON, visits: 1, source: "ops", sourceId: "grant", now: days(-9), expiresAt: days(34) },
  }).run();
  const done = days(-18).toISOString();
  await aVisit({ person_id: PERSON, status: "completed", window_start: done, synced_at: done });
  expect([await switched(false, false, "credits"), await switched(false, false, "next")]).toEqual([200, 200]);
  const nextVisitDays = { ...FIGURES.nextVisitDays, reminder_before_due: 14 };
  const figures = { creditReminderDays: { ...FIGURES.creditReminderDays, first: 40 }, nextVisitDays };
  expect(await passOf([CREDITS_ENDING, NEXT_SERVICE], evening(), { figures })).toEqual([]);
  expect(await runs()).toEqual([]);
});

it("goes off though whoever started it cannot be entered", async () => {
  await demoAt(NOW.getTime() - HOUR);
  await env.DB.prepare(
    "CREATE TRIGGER no_entry BEFORE INSERT ON flow_runs BEGIN SELECT RAISE(ABORT, 'no entry'); END",
  ).run();
  try {
    expect(await switched(false)).toBe(200);
  } finally {
    await env.DB.prepare("DROP TRIGGER no_entry").run();
  }
  expect(await env.DB.prepare("SELECT is_on FROM flows WHERE id = 'after'").first("is_on")).toBe(0);
});

it("takes whoever started while it was off once it is on, for what is still to come", async () => {
  await switched(false);
  await demoAt(NOW.getTime());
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

/** Free visits that end on 31 October: 40 days on, so they began to run out by a first wait of 45 days, not by 30. */
const givenLater = () =>
  grantCredits(env.DB, {
    personId: PERSON,
    visits: 1,
    source: "ops",
    sourceId: "o1",
    now: new Date("2026-01-05T06:30:00Z"),
    expiresAt: new Date("2026-10-31T06:00:00.000Z"),
  }).run();
const firstOf = (days: number, at: Date) =>
  opsPublish(
    "credits",
    (flow) => ({
      ...flow,
      steps: flow.steps.map((step) =>
        step.id === "first_days" && step.kind === "wait"
          ? { ...step, until: { ...step.until, by: { days } } as typeof step.until }
          : step,
      ),
    }),
    at,
  );

it("takes whom a longer first wait published while it was off makes start before the flow began", async () => {
  await env.DB.prepare("UPDATE flows SET begins_at = '2026-09-20T06:30:00.000Z'").run();
  // The migrations bring their versions at the real clock's time, not the test's.
  await env.DB.prepare("UPDATE flow_versions SET live_at = '2026-09-20T06:30:00.000Z'").run();
  await givenLater();
  await switched(false, false, "credits");
  // Twice, so the version it went off with is not the one before the last.
  await firstOf(44, new Date(NOW.getTime() + 60_000));
  await firstOf(45, new Date(NOW.getTime() + 120_000));
  expect(await runs()).toEqual([]);
  await switched(true, false, "credits");
  expect(await runs()).toEqual([null]);
  expect(await passOf([CREDITS_ENDING], evening())).toHaveLength(1);
  expect(await passOf([CREDITS_ENDING], evening())).toHaveLength(0);
});

it("takes nobody a message set to go however late would go to months late", async () => {
  await env.DB.prepare("UPDATE flows SET begins_at = '2026-01-01T00:00:00.000Z'").run();
  await opsPublish("after", (flow) => ({
    ...flow,
    steps: flow.steps.map((step) => (step.id === "follow_up" ? { ...step, late: "any" } : step)),
  }));
  await switched(false);
  await demoAt(NOW.getTime() - 90 * 24 * HOUR);
  await switched(true);
  expect(await passOf([AFTER_DEMO], evening())).toHaveLength(0);
  expect(await runs()).toEqual([]);
  await demoAt(NOW.getTime() - 10 * 24 * HOUR);
  expect(await passOf([AFTER_DEMO], evening())).toHaveLength(1);
});

it("is switched once, never where it is locked, and each is in the activity log", async () => {
  expect([await switched(false), await switched(false), await switched(true)]).toEqual([200, 409, 200]);
  expect([await switched(false, false, "payments"), await switched(false, false, "nothing")]).toEqual([409, 404]);
  const { results } = await env.DB.prepare(
    "SELECT action FROM audit_log WHERE subject_kind = 'flow' ORDER BY rowid",
  ).all<{ action: string }>();
  expect(results.map(({ action }) => action)).toEqual(["flow.off", "flow.on"]);
});
