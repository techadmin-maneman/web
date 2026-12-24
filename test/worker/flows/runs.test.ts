// The writes of a flow's runs (src/domain/flows/runs.ts): entered once, superseded by a move and opened again by one
// back, a step and its message once however many passes settle it, and a waiting step's result taken once.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  enterRuns,
  letGoPastLongest,
  recordResult,
  writePass,
  type PassWrites,
  type Starts,
} from "../../../src/domain/flows/runs.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import { aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { markDatabase, NOW } from "../basics.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
const DAY = { id: "day", version: 1 };
const FIRST = "2026-09-23T06:00:00.000Z";
const SECOND = "2026-09-25T06:00:00.000Z";
let visitId = "";

/** Every visit of theirs, as the visit day's flow starts from it. */
const STARTS: Starts = {
  sql: `SELECT a.person_id, 'appointment' AS subject_kind, a.id AS subject_id, 'visit_booked' AS event,
    a.window_start AS counted_from, a.window_start AS moment_at, a.synced_at AS came_at FROM appointments a WHERE a.person_id = ?5`,
  values: [PERSON],
};
const enter = () => enterRuns(env.DB, DAY, STARTS, NOW);
const move = (start: string) =>
  env.DB.prepare("UPDATE appointments SET window_start = ?2 WHERE id = ?1").bind(visitId, start).run();

interface RunRow {
  id: string;
  counted_from: string;
  step: string | null;
  outcome: string | null;
}
const runs = async () =>
  (await env.DB.prepare("SELECT id, counted_from, step, outcome FROM flow_runs ORDER BY counted_from").all<RunRow>())
    .results;
const theRun = async (): Promise<string> => (await runs())[0]?.id ?? "";
const messages = async () =>
  (
    await env.DB.prepare(
      "SELECT id, person_id, kind, subject_id, state, flow_run_id, flow_step FROM outbound_messages",
    ).all()
  ).results;

const reminder = (runId: string, id: string): PassWrites => ({
  settled: [
    {
      runId,
      step: "reminder",
      kind: "message",
      result: "sent",
      message: { id, kind: "visit_reminder", subject: { kind: "appointment", id: visitId } },
    },
  ],
});

beforeEach(async () => {
  await markDatabase();
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON });
  const visit = await aVisit({
    person_id: PERSON,
    type: "service",
    status: "scheduled",
    window_start: FIRST,
    technician_id: "t1",
  });
  visitId = visit.id ?? "";
});

describe("entering runs", () => {
  it("enters a start once, however often it is asked, and once more by two passes at once", async () => {
    expect((await Promise.all([enter(), enter()])).reduce((sum, each) => sum + each)).toBe(1);
    expect(await enter()).toBe(0);
    expect(await runs()).toMatchObject([{ counted_from: FIRST, outcome: null }]);
  });

  it("supersedes the run a move leaves behind, and opens it again with its steps where the visit moves back", async () => {
    await enter();
    const first = await theRun();
    await writePass(env.DB, reminder(first, "m1"), NOW);
    await move(SECOND);
    expect(await enter()).toBe(1);
    expect(await runs()).toMatchObject([
      { id: first, outcome: "superseded" },
      { counted_from: SECOND, outcome: null },
    ]);
    await move(FIRST);
    expect(await enter()).toBe(1);
    expect(await runs()).toMatchObject([
      { id: first, outcome: null },
      { counted_from: SECOND, outcome: "superseded" },
    ]);
    expect((await writePass(env.DB, reminder(first, "m2"), NOW)).messages).toEqual([]);
  });

  it("leaves a move to ops' flow that is on by the version this release can run, under one of a later release", async () => {
    await enter();
    await move(SECOND);
    const run = (sql: string, ...values: unknown[]) =>
      env.DB.prepare(sql)
        .bind(...values)
        .run();
    const at = "2026-09-01T06:00:00.000Z";
    await run("UPDATE flows SET is_on = 0 WHERE id = 'day'");
    await run(
      `INSERT INTO flows (id, name, position, is_on, locked, step_locks, begins_at, made_at)
       VALUES ('ours', 'Ours', 90, 1, 0, '{}', ?1, ?1)`,
      at,
    );
    for (const [version, engine, event] of [
      [1, ENGINE, "visit_booked"],
      [2, ENGINE + 1, "number_left"],
    ] as const) {
      await run(
        "INSERT INTO flow_versions (flow_id, version, live_at, engine, definition) VALUES ('ours', ?1, ?2, ?3, ?4)",
        ...[version, at, engine],
        JSON.stringify({ starts: [{ event, often: "every_time" }] }),
      );
    }
    const justNow = { ...STARTS, sql: STARTS.sql.replace("a.synced_at", `'${NOW.toISOString()}'`) };
    expect(await enterRuns(env.DB, DAY, justNow, NOW)).toBe(0);
  });

  it("enters what one pass had no room for at the next", async () => {
    const many: Starts = {
      sql: `WITH RECURSIVE each (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM each WHERE n < 501)
        SELECT ?5 AS person_id, 'appointment' AS subject_kind, 'v' || n AS subject_id, 'visit_booked' AS event,
          '${FIRST}' AS counted_from, '${FIRST}' AS moment_at, '${FIRST}' AS came_at FROM each`,
      values: [PERSON],
    };
    expect(await enterRuns(env.DB, DAY, many, NOW)).toBe(500);
    expect(await enterRuns(env.DB, DAY, many, NOW)).toBe(1);
    expect(await runs()).toHaveLength(501);
  });

  it("leaves a run that ended ended", async () => {
    await enter();
    await writePass(env.DB, { settled: [], ended: [{ runId: await theRun(), outcome: "done" }] }, NOW);
    expect(await enter()).toBe(0);
    expect(await runs()).toMatchObject([{ outcome: "done" }]);
  });
});

describe("writing a pass", () => {
  it("writes a step's message once, by whichever pass settles it first", async () => {
    await enter();
    const run = await theRun();
    const both = await Promise.all([
      writePass(env.DB, reminder(run, "m1"), NOW),
      writePass(env.DB, reminder(run, "m2"), NOW),
    ]);
    expect(both.flatMap(({ messages: ids }) => ids)).toHaveLength(1);
    expect(await messages()).toEqual([
      {
        id: both.flatMap(({ messages: ids }) => ids)[0],
        person_id: PERSON,
        kind: "visit_reminder",
        subject_id: visitId,
        state: "queued",
        flow_run_id: run,
        flow_step: "reminder",
      },
    ]);
  });

  it("settles a step whose message went outside the run, and writes none", async () => {
    await enter();
    const [step] = reminder(await theRun(), "m1").settled;
    if (step === undefined) throw new Error("no step");
    expect((await writePass(env.DB, { settled: [{ ...step, message: null }] }, NOW)).messages).toEqual([]);
    expect((await writePass(env.DB, reminder(await theRun(), "m2"), NOW)).messages).toEqual([]);
    expect(await messages()).toEqual([]);
  });

  it("writes nothing for a run that has ended", async () => {
    await enter();
    const run = await theRun();
    await writePass(env.DB, { settled: [], standing: [{ runId: run, step: "evening_before" }] }, NOW);
    expect(await runs()).toMatchObject([{ step: "evening_before" }]);
    await writePass(env.DB, { settled: [], ended: [{ runId: run, outcome: "left" }] }, NOW);
    expect((await writePass(env.DB, reminder(run, "m1"), NOW)).messages).toEqual([]);
    expect(await runs()).toMatchObject([{ step: null, outcome: "left" }]);
  });
});

describe("a step that waits, of a kind no release has", () => {
  it("takes one result, and none before it is begun or after it is done", async () => {
    await enter();
    const of = { runId: await theRun(), step: "ask" };
    expect(await recordResult(env.DB, of, "yes", NOW)).toBe(false);
    const begun = [{ ...of, kind: "pigeon", madeId: null, dueAt: SECOND }];
    await writePass(env.DB, { settled: [], begun }, NOW);
    expect(await recordResult(env.DB, of, "yes", NOW)).toBe(true);
    expect(await recordResult(env.DB, of, "no", NOW)).toBe(false);
    await writePass(env.DB, { settled: [], begun }, NOW);
    const kept = await env.DB.prepare("SELECT kind, state, result FROM flow_steps_done").all();
    expect(kept.results).toEqual([{ kind: "pigeon", state: "done", result: "yes" }]);
  });

  it("goes on without a result once its longest has passed, as of then, and takes none after", async () => {
    await enter();
    const run = await theRun();
    const begun = ["ask", "ask_again"].map((step, index) => {
      return { runId: run, step, kind: "pigeon", madeId: null, dueAt: index === 0 ? FIRST : SECOND };
    });
    await writePass(env.DB, { settled: [], begun }, NOW);
    expect(await letGoPastLongest(env.DB, new Date(Date.parse(FIRST) - 1))).toEqual([]);
    const later = new Date("2026-09-24T06:00:00.000Z");
    expect(await letGoPastLongest(env.DB, later)).toEqual([run]);
    expect(await letGoPastLongest(env.DB, later)).toEqual([]);
    expect(await recordResult(env.DB, { runId: run, step: "ask" }, "yes", later)).toBe(false);
    const kept = await env.DB.prepare("SELECT step, state, result, at FROM flow_steps_done ORDER BY step").all();
    expect(kept.results).toEqual([
      { step: "ask", state: "done", result: "nothing_came", at: FIRST },
      { step: "ask_again", state: "waiting", result: null, at: NOW.toISOString() },
    ]);
  });
});
