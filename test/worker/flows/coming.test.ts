// Who a flow's page counts before the engine has entered them (src/domain/flows/coming.ts): from what starts the flow,
// at the wait they will be entered at, and the same once they are. NOW is Monday 21 September 2026, 12 noon in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { createLogger } from "../../../src/log.ts";
import { flowInFull, listFlows } from "../../../src/domain/flows/flows.ts";
import { ENGINE, FlowDefinition } from "../../../src/policy/flows.ts";
import { markDatabase, NOW } from "../basics.ts";
import { aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { opsPublish } from "./edits.ts";
import { followUp, remindOfCredits, remindOfTomorrow } from "./timed-pass.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const EVENING = new Date("2026-09-21T12:30:00.000Z");
/** This morning, half past ten. */
const MORNING = "2026-09-21T05:00:00.000Z";
const NEXT_WEEK = "2026-09-28T05:00:00.000Z";

const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();
const done = (type: string, start: string, person = PERSON) =>
  aVisit({ person_id: person, type, status: "completed", window_start: start, technician_id: "t1" });
const booked = (type: string, start: string, person = PERSON) =>
  aVisit({ person_id: person, type, window_start: start });

const give = (person: string, sourceId: string, expiresAt: string) =>
  grantCredits(env.DB, {
    personId: person,
    visits: 1,
    source: "ops",
    sourceId,
    now: new Date("2026-01-05T06:30:00Z"),
    expiresAt: new Date(expiresAt),
  }).run();

/** Who is in a flow and at which steps; the list is held to the same number. */
async function counted(id: string, now = NOW) {
  const [flow, listed] = await Promise.all([
    flowInFull(env.DB, id, { now, log: createLogger() }),
    listFlows(env.DB, now, createLogger()),
  ]);
  expect(listed.find((each) => each.id === id)?.in_it).toBe(flow?.in_it);
  return [flow?.in_it, flow?.waiting];
}

beforeEach(async () => {
  await markDatabase();
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON, mobile_e164: "+919810000091" });
  await aPerson({ id: OTHER, mobile_e164: "+919810000092" });
  await aConsent(PERSON);
});

describe("who has started a flow", () => {
  it("is in it from a demo done, before its first wait is up, and stays one client once entered", async () => {
    await done("consultation", MORNING);
    expect(await counted("after")).toEqual([1, { few_hours: 1 }]);
    await followUp(EVENING, { first: 2, second: 21 }, 18);
    expect(await counted("after", EVENING)).toEqual([1, { two_days: 1 }]);
  });

  it("is in it from a visit booked, each client once, at the wait still to come", async () => {
    await booked("service", NEXT_WEEK);
    await booked("consultation", "2026-09-29T05:00:00.000Z");
    // The evening before has gone by for a demo booked today for five o'clock.
    await booked("consultation", "2026-09-21T11:30:00.000Z", OTHER);
    expect(await counted("day")).toEqual([2, { evening_before: 1, two_hours_before: 1 }]);
  });

  it("is counted where the visit now stands, once it is moved", async () => {
    const { id } = await booked("consultation", "2026-09-22T05:00:00.000Z");
    await remindOfTomorrow(EVENING);
    expect(await counted("day", EVENING)).toEqual([1, { two_hours_before: 1 }]);
    await run("UPDATE appointments SET window_start = ?2 WHERE id = ?1", id, NEXT_WEEK);
    expect(await counted("day", EVENING)).toEqual([1, { evening_before: 1 }]);
  });

  it("is on an older version until its visit is moved, which starts it again on the one in force", async () => {
    const older = async () => (await flowInFull(env.DB, "day", { now: EVENING, log: createLogger() }))?.on_older;
    const { id } = await booked("consultation", "2026-09-22T05:00:00.000Z");
    await remindOfTomorrow(EVENING);
    expect(await older()).toBe(0);
    await opsPublish("day", (flow) => ({
      ...flow,
      steps: flow.steps.map((step) =>
        step.id === "soon" && step.kind === "message" ? { ...step, off: true as const } : step,
      ),
    }));
    expect(await older()).toBe(1);
    await run("UPDATE appointments SET window_start = ?2 WHERE id = ?1", id, NEXT_WEEK);
    expect(await older()).toBe(0);
  });

  it("is in it from the day free visits begin to run out, not from the day they are given", async () => {
    await give(PERSON, "o1", "2026-10-21T18:29:59.999Z");
    await give(OTHER, "o2", "2026-10-22T18:29:59.999Z");
    expect(await counted("credits")).toEqual([1, { first_days: 1 }]);
  });

  it.each([
    ["days", { days: 40 }, "2026-10-31T06:00:00.000Z", "2026-11-01T18:29:59.999Z"],
    ["hours", { hours: 240 }, "2026-10-01T06:29:00.000Z", "2026-10-01T06:31:00.000Z"],
  ])("is in it from the first wait as ops set it, in %s", async (_, by, come, toCome) => {
    await opsPublish("credits", (flow) => ({
      ...flow,
      steps: flow.steps.map((step) =>
        step.id === "first_days" && step.kind === "wait"
          ? { ...step, until: { ...step.until, by } as typeof step.until }
          : step,
      ),
    }));
    await give(PERSON, "o1", come);
    await give(OTHER, "o2", toCome);
    expect(await counted("credits")).toEqual([1, { first_days: 1 }]);
  });

  it.each([
    ["the hours ops set were over as it fell due", 1110, [1, { few_days: 1 }]],
    ["they were not, as its day has passed", 1260, [0, {}]],
  ])("waits for the morning's promotions only where %s", async (_which, closes, who) => {
    await run(
      "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('promotion_hours', ?1, 'neha@example.com', ?2)",
      ...[JSON.stringify({ opens: 540, closes }), "2026-09-01T06:30:00.000Z"],
    );
    await opsPublish("own", (flow) => ({
      ...flow,
      steps: flow.steps.map((step) =>
        step.id === "few_days" && step.kind === "wait"
          ? { ...step, until: { ...step.until, by: { days: 2 }, at: "19:00" } as typeof step.until }
          : step,
      ),
    }));
    // Welcomed on the 18th, so the nudge fell due last evening at seven.
    await run(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
       VALUES ('w1', ?1, ?2, 'own_patch_welcome', 'person', ?2, 'sent', ?1)`,
      ...["2026-09-18T06:30:00.000Z", PERSON],
    );
    expect(await counted("own", new Date("2026-09-21T02:30:00.000Z"))).toEqual(who);
  });

  it("is in it as a longer first wait is published, who would have come later by the one before", async () => {
    // The flow began yesterday: by 45 days a visit that ends in 40 began to run out before that.
    await run("UPDATE flows SET begins_at = '2026-09-20T06:30:00.000Z'");
    await give(PERSON, "o1", "2026-10-31T06:00:00.000Z");
    // One already past the first reminder before the flow began was told by the release before.
    await give(OTHER, "o2", "2026-10-11T06:00:00.000Z");
    const first = (step: FlowDefinition["steps"][number]) =>
      step.id === "first_days" && step.kind === "wait"
        ? { ...step, until: { ...step.until, by: { days: 45 } } as typeof step.until }
        : step;
    await opsPublish("credits", (flow) => ({ ...flow, steps: flow.steps.map(first) }));
    expect((await counted("credits"))[0]).toBe(1);
    expect([await remindOfCredits(EVENING), await remindOfCredits(EVENING)].map((sent) => sent.length)).toEqual([1, 0]);
  });

  it("is in it from the first day a service due may be reminded of, until one is booked", async () => {
    // Done on 29 August: due 30 days on, on 28 September, and reminded of from seven days before, the 21st.
    const start = "2026-08-29T04:30:00.000Z";
    const visit = { type: "service", status: "completed", window_start: start, synced_at: start };
    await aVisit({ person_id: PERSON, technician_id: "t1", ...visit });
    expect(await counted("next", new Date("2026-09-20T18:29:00.000Z"))).toEqual([0, {}]);
    expect(await counted("next")).toEqual([1, { before_due: 1 }]);
    await booked("service", NEXT_WEEK);
    expect(await counted("next")).toEqual([0, {}]);
  });

  it("is in it where the wait to come leads to a call, which may go however late", async () => {
    const newest = "FROM flow_versions WHERE flow_id = 'next' AND live_at IS NOT NULL ORDER BY version DESC LIMIT 1";
    const text = await env.DB.prepare(`SELECT definition ${newest}`).first<string>("definition");
    const flow = FlowDefinition.parse(JSON.parse(text ?? ""));
    const wait = flow.steps.find((step) => step.id === "before_due");
    if (wait?.kind !== "wait") throw new Error("Next service has no wait before it is due");
    const call = { id: "call", kind: "call", script: { en: "Hello", hi: "" }, asks: [], tries: 1, hours_apart: 1 };
    const goesOn = { hours: { from: 10, to: 19 }, longest: { days: 1 }, if_none: wait.next, next: wait.next };
    const steps = flow.steps.map((step) => (step === wait ? { ...wait, next: "call" } : step));
    await run(
      `INSERT INTO flow_versions (flow_id, version, live_at, engine, definition) VALUES ('next', 90, ?1, ?2, ?3)`,
      ...[MORNING, ENGINE, JSON.stringify({ ...flow, steps: [...steps, { ...call, ...goesOn }] })],
    );
    const start = "2026-08-29T04:30:00.000Z";
    await done("service", start);
    await run("UPDATE appointments SET synced_at = ?1", start);
    expect(await counted("next")).toEqual([1, { before_due: 1 }]);
  });

  it("is not entered as a version is published, where the service is not to be reminded of yet", async () => {
    const start = "2026-08-29T04:30:00.000Z";
    const visit = { type: "service", status: "completed", window_start: start, synced_at: start };
    await aVisit({ person_id: PERSON, technician_id: "t1", ...visit });
    const reminded = (days: number) => (flow: FlowDefinition) => ({
      ...flow,
      steps: flow.steps.map((step) =>
        step.id === "before_due" && step.kind === "wait"
          ? { ...step, until: { before: "service_due" as const, by: { days } } }
          : step,
      ),
    });
    const entered = () => env.DB.prepare("SELECT COUNT(*) AS n FROM flow_runs").first("n");
    await opsPublish("next", reminded(6), new Date("2026-09-20T18:29:00.000Z"));
    expect(await entered()).toBe(0);
    await opsPublish("next", reminded(5), new Date("2026-09-22T06:30:00.000Z"));
    expect(await entered()).toBe(1);
  });

  it("is in it from the welcome sent to one who wears their own patch, until they are erased", async () => {
    await run(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
       VALUES ('w1', ?2, ?1, 'own_patch_welcome', 'person', ?1, 'sent', ?2)`,
      PERSON,
      MORNING,
    );
    expect(await counted("own")).toEqual([1, { few_days: 1 }]);
    await run("UPDATE people SET erased_at = ?2 WHERE id = ?1", PERSON, MORNING);
    expect(await counted("own")).toEqual([0, {}]);
  });
});

describe("who a flow does not count", () => {
  it.each([
    ["one whose demo is too old for anything of it to go", "2026-08-31T05:00:00.000Z", "SELECT 1"],
    ["one whose demo was recorded before the flow began", MORNING, "UPDATE flows SET begins_at = '2026-09-22'"],
    ["anyone, while the flow is off", MORNING, "UPDATE flows SET is_on = 0"],
  ])("leaves out %s", async (_, start, change) => {
    await done("consultation", start);
    await run(change);
    expect(await counted("after")).toEqual([0, {}]);
  });
});

describe("a flow whose messages go however late", () => {
  const howeverLate = async (id: string) => {
    const { definition } = (await flowInFull(env.DB, id, { now: NOW, log: createLogger() }))?.versions.at(0) ?? {};
    const steps = definition?.steps.map((step) => (step.kind === "message" ? { ...step, late: "any" } : step));
    const late = JSON.stringify({ ...definition, steps });
    await run("UPDATE flow_versions SET definition = ?2 WHERE flow_id = ?1", id, late);
  };

  it.each([
    ["counts a service long due", "2026-07-01T04:30:00.000Z", [1, { before_due: 1 }]],
    ["leaves out one due before any run is kept for", "2026-01-05T04:30:00.000Z", [0, {}]],
  ])("%s", async (_, start, expected) => {
    await howeverLate("next");
    const visit = { type: "service", status: "completed", window_start: start, synced_at: start };
    await aVisit({ person_id: PERSON, technician_id: "t1", ...visit });
    await run("UPDATE flows SET begins_at = '2026-01-01T00:00:00.000Z' WHERE id = 'next'");
    expect(await counted("next")).toEqual(expected);
  });

  it("leaves out a visit gone by that still stands as booked", async () => {
    await howeverLate("day");
    await booked("consultation", "2026-09-20T05:00:00.000Z");
    await booked("consultation", NEXT_WEEK, OTHER);
    expect(await counted("day")).toEqual([1, { evening_before: 1 }]);
  });
});
