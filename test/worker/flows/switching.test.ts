// A flow switched off and on from the console (src/domain/flows/switching.ts): who is in it is stopped only where ops say
// so, what came about while it was off stays unsent once it is on again, and no one switches a locked flow.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { AFTER_DEMO } from "../../../src/domain/flows/after-visit.ts";
import type { App } from "../../../src/http/context.ts";
import { aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW } from "../helpers.ts";
import { post } from "../ops/staff-fixtures.ts";
import { passOf } from "./timed-pass.ts";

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

it("takes nobody whose start came about while it was off", async () => {
  await switched(false);
  await demoAt(NOW.getTime() - 6 * HOUR);
  await passOf([AFTER_DEMO], evening());
  await switched(true);
  await passOf([AFTER_DEMO], evening());
  expect(await runs()).toEqual([]);
  await demoAt(NOW.getTime() + 1 * HOUR);
  await passOf([AFTER_DEMO], evening(1));
  expect(await runs()).toEqual([null]);
});

it("is switched once, never where it is locked, and each is in the activity log", async () => {
  expect([await switched(false), await switched(false), await switched(true)]).toEqual([200, 409, 200]);
  expect([await switched(false, false, "payments"), await switched(false, false, "nothing")]).toEqual([409, 404]);
  const { results } = await env.DB.prepare(
    "SELECT action FROM audit_log WHERE subject_kind = 'flow' ORDER BY rowid",
  ).all<{ action: string }>();
  expect(results.map(({ action }) => action)).toEqual(["flow.off", "flow.on"]);
});
