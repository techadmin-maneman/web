// A flow's calls, placed and read back a minute at a time (src/domain/calls/placing-calls.ts), the same on two providers.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { callsToLookAt, claimCall, newsOfCall } from "../../../src/domain/calls/calls.ts";
import { serveCalls, type Calling } from "../../../src/domain/calls/placing-calls.ts";
import { AFTER_DEMO } from "../../../src/domain/flows/after-visit.ts";
import { openRuns } from "../../../src/domain/flows/open-runs.ts";
import { goOn, type Pass, type Source } from "../../../src/domain/flows/pass.ts";
import { callStep, messageStep } from "../../../src/domain/flows/step-kinds.ts";
import { EVENING_BEFORE } from "../../../src/domain/flows/visit-day.ts";
import { readOpsInputs } from "../../../src/domain/platform/ops-settings.ts";
import { toldToStop } from "../../../src/domain/messages/stop-messages.ts";
import { erasePerson } from "../../../src/domain/privacy/erasure.ts";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { ENGINE, FlowDefinition, problemsOf } from "../../../src/policy/flows.ts";
import type { CronContext } from "../../../src/scheduled/cron.ts";
import { FLOW_JOBS } from "../../../src/scheduled/flow-jobs.ts";
import { captureLogs, countRowsRead, fakeDependencies, LOCAL_CONFIG, markDatabase } from "../basics.ts";
import { merge } from "../merging/merged.ts";
import { aTechnician, aVisit } from "../fixtures/index.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { LINES, type Line } from "./two-providers.ts";

const PERSON = "55555555-5555-4555-8555-5555555555c2";
const MOBILE = "+919810000062";
/** Half past eleven in the morning in India. */
const NOW = new Date("2026-10-05T06:00:00Z");
const after = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const FLOW = FlowDefinition.parse({
  starts: [{ event: "number_left", often: "once_a_person" }],
  only_for: [],
  leaves: [],
  falls: [{ id: "lost", happens: "demo_lost", next: "end" }],
  steps: [
    {
      id: "first",
      kind: "call",
      script: { en: "Hello from Mane Man", hi: "" },
      asks: [{ key: "bald", name: "Whether they wear a patch", type: "yes_no" }],
      tries: 2,
      hours_apart: 2,
      hours: { from: 10, to: 19 },
      longest: { days: 1 },
      if_none: "quiet",
      next: "wears",
    },
    {
      id: "wears",
      kind: "branch",
      paths: [{ when: [{ step: "first", answer: "bald", is: true }], next: "thanks" }],
      otherwise: "end",
    },
    ...(["thanks", "quiet"] as const).map((id) => ({
      id,
      kind: "message",
      template: id === "thanks" ? "first_check_in_v1" : "second_check_in_v3",
      goes: "any_time",
      late: "any",
      next: "end",
    })),
    { id: "end", kind: "end", outcome: "done" },
  ],
});
const SOURCE: Source = {
  flow: "credits",
  waits: [],
  starts: () => ({ sql: "", values: [] }),
  reads: () => ({ stands: "1 = 1", city: "NULL", moment: { name: "trigger" }, facts: {} }),
  gone: "never",
  closesBefore: () => null,
};
const passAt = (now: Date): Pass => ({
  db: env.DB,
  now,
  log: createLogger(),
  hours: 18,
  valueOf: () => null,
  kinds: { message: messageStep(env.DB, { awaiting: new Set() }), call: callStep },
});

/** One minute's work, answering the messages it wrote. */
const serve = async (now: Date, by: Omit<Calling, "budget">, sources = [SOURCE], calls = 40) => {
  const calling = { ...by, budget: createCallBudget(calls) };
  return (await serveCalls(env.DB, () => Promise.resolve(passAt(now)), sources, calling)).messages;
};

const run = (sql: string, ...values: (string | number)[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();
const theCall = () => env.DB.prepare("SELECT state, tries, result, seconds, note, answers FROM calls").first();
const theStep = () => env.DB.prepare("SELECT state, result FROM flow_steps_done WHERE step = 'first'").first();
const idOfCall = async () => (await env.DB.prepare("SELECT id FROM calls").first<string>("id")) ?? "";
const ended = async () => env.DB.prepare("SELECT outcome FROM flow_runs").first("outcome");

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
  await run(
    `INSERT INTO flow_versions (flow_id, version, live_at, engine, definition) VALUES ('credits', 3, ?1, ?2, ?3)`,
    NOW.toISOString(),
    ENGINE,
    JSON.stringify(FLOW),
  );
  await run(
    `INSERT INTO flow_runs (id, flow_id, version, on_version, person_id, subject_kind, subject_id, event, counted_from,
       moment_at, started_at) VALUES ('run-1', 'credits', 2, 3, ?1, 'person', ?1, 'number_left', ?2, ?2, ?2)`,
    PERSON,
    after(-180).toISOString(),
  );
});

describe.each(LINES)("a flow's call, placed by %s", (_name, make: () => Line) => {
  let line: Line;
  beforeEach(() => {
    line = make();
  });
  const minute = (at: number, allowlist: readonly string[] = [], sources = [SOURCE], calls = 40) =>
    serve(after(at), { provider: line.provider, settings: { allowlist }, requestId: "calls" }, sources, calls);
  const reference = async (tries = 1) => `${await idOfCall()}.${String(tries)}`;

  it("is placed once, read back, and followed by what they said", async () => {
    expect(problemsOf(FLOW)).toEqual([]);
    await minute(0);
    await minute(1);
    const asked = { reference: await reference(), mobileE164: MOBILE, language: "en", script: "Hello from Mane Man" };
    expect(line.asked).toEqual([asked]);
    line.ends(await reference(), { result: "done", seconds: 70, note: "Wears one.", answers: { bald: true, age: 40 } });
    expect(await minute(3)).toHaveLength(1);
    expect(await theCall()).toEqual({
      state: "ended",
      tries: 1,
      result: "done",
      seconds: 70,
      note: "Wears one.",
      answers: '{"bald":true}',
    });
    expect(await env.DB.prepare("SELECT kind FROM outbound_messages").first("kind")).toBe("first_check_in");
    expect(await minute(4)).toEqual([]);
    expect(await ended()).toBe("done");
  });

  it("keeps a line or two of a note that runs on", async () => {
    await minute(0);
    line.ends(await reference(), { result: "done", seconds: 70, note: "Wants a demo soon. ".repeat(60) });
    await minute(3);
    expect(await env.DB.prepare("SELECT length(note) AS n FROM calls").first("n")).toBeLessThanOrEqual(240);
  });

  it("is placed once by two jobs at one time", async () => {
    await Promise.all([minute(0), minute(0)]);
    await minute(1);
    expect(line.asked).toHaveLength(1);
  });

  it("is tried again as many hours after one nobody took as its step says, and no more than its tries", async () => {
    await minute(0);
    line.ends(await reference(), { result: "no_answer" });
    await minute(3);
    expect(await theCall()).toMatchObject({ state: "due", result: "no_answer" });
    expect(await theStep()).toMatchObject({ state: "waiting" });
    await minute(122);
    expect(line.asked).toHaveLength(1);
    await minute(123);
    expect(line.asked.map((each) => each.reference)).toEqual([await reference(1), await reference(2)]);
    line.ends(await reference(2), { result: "busy" });
    await minute(126);
    expect(await theCall()).toMatchObject({ state: "ended", tries: 2, result: "busy" });
    expect(await theStep()).toEqual({ state: "done", result: "busy" });
  });

  it("is never placed again where the answer to placing it is lost, and its news finds it", async () => {
    line.answers = "lost";
    await minute(0);
    await minute(120);
    expect(line.asked).toHaveLength(1);
    expect(await theCall()).toMatchObject({ state: "placing", tries: 1 });
    line.ends(await reference(), { result: "done", seconds: 5 });
    const news = line.provider.newsOf(line.posts(await reference()));
    expect(news).not.toBeNull();
    if (news === null) return;
    expect(await newsOfCall(env.DB, line.provider.name, news, after(121))).toBe(true);
    await minute(121);
    expect(await theCall()).toMatchObject({ state: "ended", result: "done" });
    expect(await newsOfCall(env.DB, line.provider.name, news, after(122))).toBe(false);
  });

  it("is read at once on its news, and by nothing for news of the try before or of another's call", async () => {
    await minute(0);
    line.ends(await reference(), { result: "no_answer" });
    const news = { id: line.idOf(await reference()), reference: await reference() };
    expect(await newsOfCall(env.DB, line.provider.name, news, after(1))).toBe(true);
    await minute(1);
    await minute(121);
    expect(line.asked).toHaveLength(2);
    expect(await newsOfCall(env.DB, line.provider.name, news, after(122))).toBe(false);
    expect(await newsOfCall(env.DB, line.provider.name, { id: "x", reference: "x.1" }, after(122))).toBe(false);
    expect(await newsOfCall(env.DB, "another", news, after(122))).toBe(false);
    expect(await theCall()).toMatchObject({ state: "placed", tries: 2 });
  });

  it("takes no result that is another call's", async () => {
    await minute(0);
    const other = { reference: "other.1", mobileE164: MOBILE, language: "en", script: "Hello", asks: [] } as const;
    await line.provider.place(other);
    line.ends("other.1", { result: "asked_not_to_be_called", seconds: 30 });
    await run("UPDATE calls SET provider_call_id = ?1", line.idOf("other.1"));
    await minute(3);
    expect(await theCall()).toMatchObject({ state: "placed", result: null });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM call_stops").first("n")).toBe(0);
  });

  it("goes on without a result that never comes, and one after it changes no step", async () => {
    await minute(0);
    expect(await minute(1440)).toHaveLength(1);
    expect(await theStep()).toEqual({ state: "done", result: "nothing_came" });
    line.ends(await reference(), { result: "done", seconds: 9, answers: { bald: true } });
    await minute(1500);
    expect(await minute(1561)).toEqual([]);
    expect(await theCall()).toMatchObject({ state: "ended", result: "done" });
    expect(await theStep()).toEqual({ state: "done", result: "nothing_came" });
  });

  it("is due again, then failed, where the provider refuses it", async () => {
    line.answers = "refused";
    await minute(0);
    expect(await theCall()).toMatchObject({ state: "due", tries: 1, result: "failed" });
    await minute(119);
    expect(line.asked).toHaveLength(1);
    await minute(120);
    expect(await theCall()).toMatchObject({ state: "ended", tries: 2, result: "failed" });
  });

  describe("of a script that says their first name", () => {
    const change = (step: object) =>
      run(
        "UPDATE flow_versions SET definition = ?1 WHERE flow_id = 'credits' AND version = 3",
        JSON.stringify({
          ...FLOW,
          steps: FLOW.steps.map((each) => (each.id === "first" ? { ...each, ...step } : each)),
        }),
      );
    beforeEach(() => change({ script: { en: "Hello, is this {{1}}?", hi: "" } }));

    it("says it", async () => {
      await minute(0);
      expect(line.asked).toMatchObject([{ script: "Hello, is this Karan?" }]);
    });

    it("is not placed where we have none, and has failed", async () => {
      await run("UPDATE people SET name = '' WHERE id = ?1", PERSON);
      await minute(0);
      await minute(1);
      expect(line.asked).toEqual([]);
      expect(await theCall()).toMatchObject({ state: "ended", result: "failed" });
    });

    it("is not placed where its step is off, and the flow goes on without it", async () => {
      await change({ off: true });
      expect(await minute(0)).toHaveLength(1);
      expect([line.asked, await theCall()]).toEqual([[], null]);
    });
  });

  it("waits a minute, to be placed or read, where the minute has no outside call left", async () => {
    await minute(0, [], [SOURCE], 0);
    expect(line.asked).toEqual([]);
    expect(await theCall()).toMatchObject({ state: "due", tries: 0 });
    await minute(1);
    line.ends(await reference(), { result: "done", seconds: 70 });
    await minute(4, [], [SOURCE], 0);
    expect(await theCall()).toMatchObject({ state: "placed" });
    await minute(5);
    expect(await theCall()).toMatchObject({ state: "ended", result: "done" });
  });

  it("stops the calls of the record they were merged into while it was read back", async () => {
    const kept = "55555555-5555-4555-8555-5555555555c5";
    await insertPerson(kept, "+919810000066", "Karan Bhatia");
    await minute(0);
    line.ends(await reference(), { result: "asked_not_to_be_called", seconds: 9 });
    const read = line.provider.read.bind(line.provider);
    const merged = vi.spyOn(line.provider, "read").mockImplementationOnce(async (id) => {
      expect(await merge(kept, PERSON, after(2))).toBe("merged");
      return read(id);
    });
    await minute(3);
    expect(merged).toHaveBeenCalledOnce();
    expect(await env.DB.prepare("SELECT person_id, source FROM call_stops").all()).toMatchObject({
      results: [{ person_id: kept, source: "on_call" }],
    });
  });

  it("waits for its hours", async () => {
    await minute(-120);
    expect(await theCall()).toMatchObject({ state: "due", tries: 0 });
    await minute(8 * 60);
    expect(line.asked).toEqual([]);
    await minute(-60);
    expect(line.asked).toHaveLength(1);
  });

  it("is stopped where they were erased while it was being placed", async () => {
    const stop = vi.spyOn(line.provider, "stop");
    const place = line.provider.place.bind(line.provider);
    vi.spyOn(line.provider, "place").mockImplementation(async (call) => {
      const placed = await place(call);
      await erasePerson({ env, personId: PERSON, now: NOW, log: createLogger() });
      return placed;
    });
    await minute(0);
    expect(stop.mock.calls).toEqual([[line.idOf(line.asked[0]?.reference ?? "")]]);
  });

  it("stops our calls and messages once they ask on one", async () => {
    await minute(0);
    line.ends(await reference(), { result: "asked_not_to_be_called", seconds: 12 });
    await minute(3);
    expect(await env.DB.prepare("SELECT source FROM call_stops").first("source")).toBe("on_call");
    const no = "SELECT COUNT(*) AS n FROM consents WHERE person_id = ?1 AND granted = 0 AND purpose LIKE 'whatsapp%'";
    expect(await env.DB.prepare(no).bind(PERSON).first("n")).toBe(2);
  });

  it.each([
    [
      "moves",
      { flow: "day", source: EVENING_BEFORE, status: "scheduled" },
      "window_start = '2026-10-12T06:00:00.000Z'",
    ],
    ["was not done after all", { flow: "after", source: AFTER_DEMO, status: "completed" }, "status = 'cancelled'"],
  ] as const)("is not placed once the visit it is about %s", async (_when, { flow, source, status }, change) => {
    const at = after(status === "completed" ? -180 : 600).toISOString();
    await aTechnician({ id: "t1" });
    await aVisit({
      id: "demo-1",
      person_id: PERSON,
      type: "consultation",
      status,
      window_start: at,
      technician_id: "t1",
    });
    await run(
      `INSERT INTO flow_versions (flow_id, version, live_at, engine, definition)
       SELECT ?1, 99, live_at, engine, definition FROM flow_versions WHERE flow_id = 'credits' AND version = 3`,
      flow,
    );
    await run(
      `UPDATE flow_runs SET flow_id = ?1, version = 1, on_version = 99, subject_kind = 'appointment', subject_id = 'demo-1',
         counted_from = ?2`,
      flow,
      at,
    );
    await run("DELETE FROM flow_events");
    await minute(-120, [], [source]);
    expect(await theCall()).toMatchObject({ state: "due", tries: 0 });
    await run(`UPDATE appointments SET ${change} WHERE id = 'demo-1'`);
    await run("DELETE FROM flow_events");
    await minute(0, [], [source]);
    expect(line.asked).toEqual([]);
    expect(await theCall()).toMatchObject({ state: "dropped", tries: 0 });
  });

  describe("beside another call of the same person's", () => {
    beforeEach(async () => {
      await run(
        `INSERT INTO flow_runs (id, flow_id, version, on_version, person_id, subject_kind, subject_id, event, counted_from,
           moment_at, started_at) SELECT 'run-2', flow_id, version, on_version, person_id, subject_kind, 'another', event,
           counted_from, moment_at, started_at FROM flow_runs`,
      );
    });

    it("waits until that one is over", async () => {
      await minute(0);
      await minute(1);
      expect(line.asked).toHaveLength(1);
      line.ends(line.asked[0]?.reference ?? "", { result: "done", seconds: 20 });
      await minute(3);
      expect(line.asked).toHaveLength(2);
    });

    it("waits, where they answered one and nobody can tell what they said, until Care have reached them", async () => {
      const logged = (id: string, outcome: string, at: number) =>
        run(
          `INSERT INTO lead_contacts (id, person_id, way, outcome, logged_by, at)
           VALUES (?1, ?2, 'call', ?3, 'ops@maneman.in', ?4)`,
          ...[id, PERSON, outcome, after(at).toISOString()],
        );
      await minute(0);
      line.ends(line.asked[0]?.reference ?? "", { result: "failed", seconds: 20 });
      await minute(3);
      await minute(120);
      await logged("l1", "no_answer", 130);
      await run("DELETE FROM flow_events");
      await minute(140);
      expect(line.asked).toHaveLength(1);
      await logged("l2", "spoke", 150);
      await run("DELETE FROM flow_events");
      await minute(160);
      expect(line.asked).toHaveLength(2);
    });

    it("waits an hour at most for one nobody can tell of", async () => {
      line.answers = "lost";
      await minute(0);
      await minute(59);
      expect(line.asked).toHaveLength(1);
      await minute(60);
      expect(line.asked).toHaveLength(2);
    });
  });

  describe("planned, and not placed yet", () => {
    beforeEach(async () => {
      await minute(-120);
      expect(await theCall()).toMatchObject({ state: "due", tries: 0 });
    });

    it("is not placed after a STOP", async () => {
      await env.DB.batch(toldToStop(env.DB, { personId: PERSON, requestId: "r", now: NOW, source: "on_call" }));
      await minute(0);
      expect(line.asked).toEqual([]);
      expect(await theCall()).toMatchObject({ state: "dropped", tries: 0 });
      await minute(1);
      expect(await theStep()).toEqual({ state: "done", result: "failed" });
    });

    it.each([
      ["they are erased", "UPDATE people SET erased_at = ?1"],
      ["their number is given up", "UPDATE people SET mobile_e164 = 'released:' || id WHERE ?1 <> ''"],
      [
        "they asked staff not to be contacted",
        "INSERT INTO person_attribution (person_id, lost_no_contact, updated_at) SELECT id, 1, ?1 FROM people",
      ],
      ["the run has ended", "UPDATE flow_runs SET ended_at = ?1, outcome = 'done'"],
      ["the run stands elsewhere", "UPDATE flow_runs SET on_step = 'quiet' WHERE ?1 <> ''"],
      ["its step has gone on without it", "UPDATE flow_steps_done SET state = 'done', result = 'failed', at = ?1"],
    ])("is not placed once %s, nor by a job that listed it before", async (_when, change) => {
      await run(change, NOW.toISOString());
      // Nothing told of them waits to be looked at, which alone would hold the call.
      await run("DELETE FROM flow_events");
      const by = { provider: line.provider.name, hour: 11 };
      const served = { pass: passAt(NOW), sources: [SOURCE] };
      expect(await claimCall(served, { id: await idOfCall(), tries: 0 }, by)).toBeNull();
      // Off, so that nothing but the call itself is looked at.
      await run("UPDATE flows SET is_on = 0 WHERE id = 'credits'");
      await minute(0);
      expect(await theCall()).toMatchObject({ state: "dropped", tries: 0 });
      expect(line.asked).toEqual([]);
    });

    it("is placed though its flow was switched off, for whoever is left to finish", async () => {
      await run("UPDATE flows SET is_on = 0 WHERE id = 'credits'");
      await minute(0);
      expect(line.asked).toHaveLength(1);
    });

    it("waits while something told of them is not looked at yet", async () => {
      await run(
        "INSERT INTO flow_events (id, person_id, event, at) VALUES ('e', ?1, 'visit', ?2)",
        PERSON,
        NOW.toISOString(),
      );
      await minute(1);
      expect(line.asked).toEqual([]);
      await run("DELETE FROM flow_events");
      await minute(2);
      expect(line.asked).toHaveLength(1);
    });

    it("goes to the number they have by then", async () => {
      await run("UPDATE people SET mobile_e164 = '+919810000063' WHERE id = ?1", PERSON);
      await minute(0);
      expect(line.asked).toMatchObject([{ mobileE164: "+919810000063" }]);
    });

    it("goes once, to the record they were merged into", async () => {
      const kept = "55555555-5555-4555-8555-5555555555c4";
      await insertPerson(kept, "+919810000065", "Karan Bhatia");
      expect(await merge(kept, PERSON, after(-1))).toBe("merged");
      await minute(0);
      expect(line.asked).toEqual([]);
      // The merge has been looked at.
      await run("DELETE FROM flow_events");
      await minute(1);
      await minute(2);
      expect(line.asked).toMatchObject([{ mobileE164: "+919810000065" }]);
      expect(await env.DB.prepare("SELECT person_id FROM calls").first("person_id")).toBe(kept);
    });

    it("goes to no number a list leaves out", async () => {
      await minute(0, ["+919810000069"]);
      expect(line.asked).toEqual([]);
      expect(await theCall()).toMatchObject({ state: "ended", result: "failed" });
    });
  });
});

it("makes no call while nobody places them, and the flow goes on by its longest", async () => {
  const off = { provider: null, settings: null, requestId: "calls" };
  await serve(NOW, off);
  expect(await theCall()).toBeNull();
  expect(await serve(after(1440), off)).toHaveLength(1);
  expect(await theStep()).toEqual({ state: "done", result: "nothing_came" });
});

// Each as the console says it (apps/ops/src/flows/finds.ts), for a call due at half past eleven: calls stop at seven in
// the evening and start again at ten.
describe.each([
  ["Up to 4 hours later", { hours: 4 }, 4 * 60 - 1, 4 * 60, 0],
  ["Up to a day later", { hours: 24 }, 24 * 60 - 1, 24 * 60, 1],
  ["Up to 2 days later", { hours: 48 }, 48 * 60 - 1, 48 * 60, 1],
  ["Until the end of that day", { days: 1 }, 7.5 * 60 - 1, 22.5 * 60, 0],
  ["Until the end of the next day", { days: 2 }, 31.5 * 60 - 1, 46.5 * 60, 1],
])("a call that may go: %s", (_says, longest, last, over, nextMorning) => {
  let line: Line;
  const minute = (at: number, calls?: number) => {
    const by = { provider: line.provider, settings: { allowlist: [] }, requestId: "calls" };
    return serve(after(at), by, [SOURCE], calls);
  };
  beforeEach(async () => {
    line = LINES[0][1]();
    const steps = FLOW.steps.map((step) => (step.kind === "call" ? { ...step, longest } : step));
    await run("UPDATE flow_versions SET definition = ?1 WHERE version = 3", JSON.stringify({ ...FLOW, steps }));
  });

  it("does not ring after that", async () => {
    // Due, and not placed, as the minute has no outside call left.
    await minute(0, 0);
    expect(await theCall()).toMatchObject({ state: "due", tries: 0 });
    await minute(over);
    expect([line.asked.length, await theStep()]).toEqual([0, { state: "done", result: "nothing_came" }]);
  });

  it("rings until then", async () => {
    await minute(0, 0);
    await minute(last);
    expect(line.asked).toHaveLength(1);
  });

  it("due after the day's hours, rings the next morning where it may still go", async () => {
    await minute(8 * 60);
    await minute(22.5 * 60);
    expect(line.asked).toHaveLength(nextMorning);
  });
});

it("is given to its person in words", async () => {
  const line = LINES[0][1]();
  const calling = { provider: line.provider, settings: null, requestId: "calls" };
  await serve(NOW, calling);
  const said = [
    { who: "assistant", said: "Do you wear a patch?" },
    { who: "person", said: "I do." },
  ] as const;
  line.ends(`${await idOfCall()}.1`, { result: "done", seconds: 9, said, answers: { bald: true } });
  await serve(after(3), calling);
  const { calls } = await readPersonData(env.DB, env.BACKUPS, PERSON);
  expect(calls).toMatchObject([
    { answers: "Whether they wear a patch: Yes", transcript: "Assistant: Do you wear a patch?\nYou: I do." },
  ]);
});

it.each([
  ["where its live version calls", "UPDATE flow_versions SET engine = engine", ["credits"]],
  [
    "not where only a later release's version calls",
    `UPDATE flow_versions SET engine = ${String(ENGINE + 1)} WHERE version = 3`,
    [],
  ],
  ["not where only its draft calls", "UPDATE flow_versions SET live_at = NULL WHERE version = 3", []],
  [
    "not where its version sends messages alone",
    'UPDATE flow_versions SET definition = replace(definition, \'"kind":"call"\', \'"kind":"message"\') WHERE version = 3',
    [],
  ],
])("looks at a flow each minute, %s", async (_, change, flows) => {
  await run(change);
  expect((await callsToLookAt(env.DB)).flows).toEqual(flows);
});

it("opens none of the versions without a call to look for one, however many were published", async () => {
  await run("DELETE FROM flow_versions WHERE version = 3");
  await run(
    `INSERT INTO flow_versions (flow_id, version, live_at, engine, definition)
     SELECT 'after', 100 + n.value, v.live_at, ${String(ENGINE)}, v.definition
     FROM flow_versions v, json_each('[1,2,3,4,5,6,7,8,9,10]') n WHERE v.flow_id = 'after' AND v.version = 2`,
  );
  const read = countRowsRead();
  expect((await callsToLookAt(env.DB)).flows).toEqual([]);
  expect(read()).toBeLessThan(5);
});

it("reads each minute only the runs a result may move on", async () => {
  const flow = { id: "credits", version: 3, versions: new Map([[3, FLOW]]) };
  const waits = ["quiet"];
  const read = async () => (await openRuns(passAt(NOW), SOURCE, { afterResults: waits })).map(({ id }) => id);
  expect(await read()).toEqual(["run-1"]);
  await goOn(passAt(NOW), flow, [SOURCE]);
  expect(await theStep()).toMatchObject({ state: "waiting" });
  expect(await read()).toEqual([]);
  await run("UPDATE flow_runs SET on_step = 'quiet'");
  expect(await read()).toEqual([]);
  await run("UPDATE flow_steps_done SET state = 'done', result = 'busy'");
  expect(await read()).toEqual(["run-1"]);
});

// The minute's jobs in their order: what the visit told of them is looked at before their call is placed.
describe("the minute's jobs", () => {
  // Their run is of a flow a release has, after a demo done three hours ago.
  beforeEach(async () => {
    const at = after(-180).toISOString();
    await aTechnician({ id: "t1" });
    const visit = { id: "demo-1", person_id: PERSON, type: "consultation", status: "completed" } as const;
    await aVisit({ ...visit, window_start: at, technician_id: "t1" });
    await run(
      `INSERT INTO flow_versions (flow_id, version, live_at, engine, definition)
       SELECT 'after', 99, live_at, engine, definition FROM flow_versions WHERE flow_id = 'credits' AND version = 3`,
    );
    await run(
      "UPDATE flow_runs SET flow_id = 'after', version = 1, on_version = 99, subject_kind = 'appointment', subject_id = 'demo-1'",
    );
  });

  const runJob = async (now: Date, line: Line | null, messaging = true) => {
    const sent: unknown[] = [];
    const queue = { sendBatch: (batch: Iterable<unknown>) => Promise.resolve(void sent.push(...batch)) };
    const config = {
      ...LOCAL_CONFIG,
      settings: { ...LOCAL_CONFIG.settings, messaging: { ...LOCAL_CONFIG.settings.messaging, enabled: messaging } },
    };
    const context = {
      env: { ...env, MESSAGE_QUEUE: queue },
      deps: fakeDependencies({ now: () => now, calling: line?.provider ?? null }),
      config,
      log: createLogger(),
      inputs: () => readOpsInputs(env.DB, now, createLogger()),
      budget: createCallBudget(40),
    } as unknown as CronContext;
    for (const job of FLOW_JOBS.filter(({ every }) => every === 1)) await job.run(context);
    return sent;
  };

  it("places a call, and queues what follows it", async () => {
    const line = LINES[0][1]();
    await runJob(NOW, line);
    line.ends(`${await idOfCall()}.1`, { result: "done", seconds: 70, answers: { bald: true } });
    expect(await runJob(after(3), line)).toHaveLength(1);
    expect(await ended()).toBe("done");
  });

  it("writes no message while messages are off, and writes it once they are on", async () => {
    await runJob(NOW, null, false);
    expect(await runJob(after(1440), null, false)).toEqual([]);
    expect(await theStep()).toEqual({ state: "done", result: "nothing_came" });
    expect(await ended()).toBeNull();
    expect(await runJob(after(1441), null)).toHaveLength(1);
  });
});
