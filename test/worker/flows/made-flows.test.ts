// The flows ops made (src/domain/flows/made-flows.ts): who starts one, once however often it is looked at, and nobody
// from before its first publish. Everyone is made up. NOW is Monday 21 September 2026, 6 pm in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { startsFrom } from "../../../src/domain/flows/event-starts.ts";
import { flowInFull, listFlows, readsNow } from "../../../src/domain/flows/flows.ts";
import { madeSources, serveMadeFlows } from "../../../src/domain/flows/made-flows.ts";
import { writePass } from "../../../src/domain/flows/runs.ts";
import { stillGoes } from "../../../src/domain/flows/still-goes.ts";
import { enterIfAble } from "../../../src/domain/flows/switching.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import { meterDatabase } from "../../../src/lib/d1-meter.ts";
import { createLogger } from "../../../src/log.ts";
import { START_EVENTS } from "../../../src/policy/flow-starts.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import { markDatabase } from "../basics.ts";
import { aConsent, aLead, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { merge } from "../merging/merged.ts";
import { FIGURES, minute } from "./timed-pass.ts";

const ONE = "11111111-1111-4111-8111-111111111111";
const TWO = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-09-21T12:30:00.000Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();
const looks = async (now = NOW, db = env.DB) => {
  const pass = passOf({ db, now, log: createLogger(), hours: 18, figures: FIGURES });
  return serveMadeFlows(db, () => Promise.resolve(pass), await madeSources(db));
};

/** A message at once, one a day later, and the end; a STOP or a yes is asked as each goes. */
const STEPS = [
  { id: "hello", kind: "message", template: "own_patch_care_v1", goes: "any_time", late: "any", next: "day" },
  { id: "day", kind: "wait", until: { after: "trigger", by: { days: 1 } }, next: "again" },
  { id: "again", kind: "message", template: "first_check_in_v1", goes: "any_time", late: "any", next: "end" },
  { id: "end", kind: "end", outcome: "done" },
];
const LEAD_STARTS = [
  { event: "number_left", often: "once_a_person" },
  { event: "messaged_us", often: "once_a_person" },
];

async function aFlow(
  id = "new-lead",
  starts: object[] = LEAD_STARTS,
  publishedAt = later(-10),
  steps: object[] = STEPS,
): Promise<void> {
  const at = publishedAt.toISOString();
  await run(
    `INSERT INTO flows (id, name, position, is_on, locked, step_locks, begins_at, made_at)
     VALUES (?1, ?1, 90, 1, 0, '{}', ?2, ?2)`,
    id,
    at,
  );
  await run(
    "INSERT INTO flow_versions (flow_id, version, live_at, published_at, engine, definition) VALUES (?1, 1, ?2, ?2, ?3, ?4)",
    id,
    at,
    ENGINE,
    JSON.stringify({ starts, only_for: [], leaves: [], steps, falls: [] }),
  );
}

const leadAt = (person: string, at: Date, source: "form" | "whatsapp" | "instagram" = "form") =>
  aLead(person, { source, created_at: at.toISOString() });
const runs = async () =>
  (
    await env.DB.prepare(
      "SELECT person_id AS who, event, COALESCE(on_step, step) AS step FROM flow_runs ORDER BY started_at, person_id",
    ).all()
  ).results;
const kinds = async () =>
  (await env.DB.prepare("SELECT kind FROM outbound_messages ORDER BY created_at").all<{ kind: string }>()).results.map(
    ({ kind }) => kind,
  );

/** The database, but that entering anyone into a flow fails where it is told to. */
const entersNobody = (fails: (flow: unknown) => boolean): D1Database =>
  new Proxy(env.DB, {
    get(db, name) {
      const found: unknown = Reflect.get(db, name, db);
      if (typeof found !== "function") return found;
      if (name !== "prepare") return found.bind(db) as unknown;
      return (sql: string) => {
        const statement = db.prepare(sql);
        if (!sql.includes("INSERT INTO flow_runs")) return statement;
        return {
          bind: (...values: unknown[]) => {
            if (fails(values[0])) throw new Error("not written");
            return statement.bind(...values);
          },
        };
      };
    },
  });

beforeEach(async () => {
  await markDatabase();
  for (const id of [ONE, TWO]) {
    await aPerson({ id });
    await aConsent(id);
  }
});

describe("a flow ops made", () => {
  it("takes who leaves a number and who messages us, within the minute, and nobody by another way", async () => {
    await aFlow();
    await leadAt(ONE, later(-1));
    await leadAt(TWO, later(-1), "whatsapp");
    await aPerson({ id: "33333333-3333-4333-8333-333333333333" });
    await leadAt("33333333-3333-4333-8333-333333333333", later(-1), "instagram");
    expect((await looks()).messages).toHaveLength(2);
    expect(await runs()).toEqual([
      { who: ONE, event: "number_left", step: "day" },
      { who: TWO, event: "messaged_us", step: "day" },
    ]);
  });

  it.each([
    ["not by one that is once a person, after the other", "once_a_person", -3, -2, ["number_left"]],
    ["not by one that is once a person, with the other", "once_a_person", -2, -2, ["number_left"]],
    ["by both, where once a person came first", "once_a_person", -2, -3, ["messaged_us", "number_left"]],
    ["by both, where each is every time", "every_time", -3, -2, ["messaged_us", "number_left"]],
  ])("takes someone who came by two starts since the last look %s", async (_, often, number, message, took) => {
    await aFlow("new-lead", [
      { event: "number_left", often: "every_time" },
      { event: "messaged_us", often },
    ]);
    await leadAt(ONE, later(number));
    await leadAt(ONE, later(message), "whatsapp");
    await looks();
    expect((await runs()).map(({ event }) => event).toSorted()).toEqual(took);
  });

  it("goes on by its waits, each message once however often and by however many it is looked at", async () => {
    await aFlow();
    await leadAt(ONE, later(-1));
    await Promise.all([looks(), looks()]);
    await looks(later(1));
    expect(await kinds()).toEqual(["own_patch_care"]);
    const tomorrow = later(24 * 60);
    await Promise.all([looks(tomorrow), looks(tomorrow)]);
    await looks(later(24 * 60 + 1));
    expect(await kinds()).toEqual(["own_patch_care", "first_check_in"]);
    expect(await env.DB.prepare("SELECT outcome FROM flow_runs").first("outcome")).toBe("done");
  });

  it("holds nobody at a wait from a message they never had: it counts from when they came to it", async () => {
    const day = (id: string, after: unknown, next: string) => ({
      ...{ id, kind: "wait", until: { after, by: { days: 1 }, at: "18:00" }, next },
    });
    const [hello, , again, end] = STEPS;
    await aFlow("new-lead", LEAD_STARTS, later(-10), [
      { id: "own", kind: "branch", paths: [{ when: [{ fact: "own_patch" }], next: "hello" }], otherwise: "rest" },
      ...[{ ...hello, next: "day" }, day("rest", "trigger", "day"), day("day", { step: "hello" }, "again"), again, end],
    ] as object[]);
    await leadAt(ONE, later(-1));
    const DAY = 24 * 60;
    for (const at of [0, DAY, DAY + 1, 2 * DAY - 1]) await looks(later(at));
    expect(await runs()).toMatchObject([{ who: ONE, step: "day" }]);
    expect(await kinds()).toEqual([]);
    await looks(later(2 * DAY));
    expect(await kinds()).toEqual(["first_check_in"]);
    expect(await env.DB.prepare("SELECT outcome FROM flow_runs").first("outcome")).toBe("done");
    const message = await env.DB.prepare("SELECT id, flow_run_id AS run FROM outbound_messages").first<{
      run: string;
    }>();
    const written = {
      flow: "new-lead",
      runId: message?.run ?? "",
      step: "again",
      writtenAt: later(2 * DAY).toISOString(),
    };
    expect(await stillGoes(env.DB, written, later(2 * DAY + 1))).toEqual({ untrue: {} });
  });

  it("is served though another of ops' flows fails, which is told", async () => {
    await aFlow("a-broken");
    await aFlow("b-well");
    await leadAt(ONE, later(-1));
    const { messages, failed } = await looks(
      NOW,
      entersNobody((flow) => flow === "a-broken"),
    );
    expect(messages).toHaveLength(1);
    expect(failed).toEqual([{ flow: "a-broken", error: new Error("not written") }]);
    expect(await env.DB.prepare("SELECT flow_id FROM flow_runs").all()).toMatchObject({
      results: [{ flow_id: "b-well" }],
    });
  });

  it("enters whoever has come as it goes off, though the first try fails", async () => {
    await aFlow();
    await leadAt(ONE, later(-1));
    let tries = 0;
    const db = entersNobody(() => (tries += 1) === 1);
    await enterIfAble({ ...(await readsNow(env.DB, NOW, createLogger())), db }, "new-lead");
    expect(await runs()).toMatchObject([{ who: ONE, event: "number_left" }]);
  });

  it("takes nobody from before its first publish, though they come again after it", async () => {
    await aFlow();
    await leadAt(ONE, later(-11));
    await looks();
    expect(await runs()).toEqual([]);
    await leadAt(ONE, later(-2), "whatsapp");
    await looks();
    expect(await runs()).toEqual([{ who: ONE, event: "messaged_us", step: "day" }]);
  });

  it("goes on taking people by the version this release can run, under one of a later release", async () => {
    await aFlow();
    await run(
      `INSERT INTO flow_versions (flow_id, version, live_at, published_at, engine, definition)
       SELECT flow_id, 2, ?1, ?1, ?2, definition FROM flow_versions WHERE flow_id = 'new-lead'`,
      later(-5).toISOString(),
      ENGINE + 1,
    );
    await leadAt(ONE, later(-2));
    await looks();
    expect(await runs()).toEqual([{ who: ONE, event: "number_left", step: "day" }]);
  });

  it("takes a person once, by whichever of its starts and however many at once", async () => {
    await aFlow();
    await leadAt(ONE, later(-3), "whatsapp");
    await leadAt(ONE, later(-2));
    await looks();
    // Past the minute's look back, so the first of them is no longer read.
    await leadAt(ONE, later(180));
    await looks(later(181));
    expect(await runs()).toEqual([{ who: ONE, event: "messaged_us", step: "day" }]);
  });

  it.each([
    ["every_time", 2],
    ["anew", 1],
    ["once_a_subject", 1],
  ])("told of one thing again, %s leaves %i in it", async (often, open) => {
    await aFlow("again", [{ event: "number_left", often }]);
    await leadAt(ONE, later(-3));
    await looks();
    await run("UPDATE leads SET created_at = ?1", later(-2).toISOString());
    await looks();
    const { results } = await env.DB.prepare("SELECT outcome FROM flow_runs").all<{ outcome: string | null }>();
    expect(results.filter(({ outcome }) => outcome === null)).toHaveLength(open);
    expect(results).toHaveLength(often === "once_a_subject" ? 1 : 2);
  });

  it.each([
    ["half an hour apart", 30],
    ["a minute apart", 1],
    ["in one minute", 0.5],
  ])("starts one anew for good where their visit is moved twice, %s", async (_, apart) => {
    await aFlow("moved", [{ event: "visit_moved", often: "anew" }], later(-10), [
      { id: "hour", kind: "wait", until: { after: "trigger", by: { hours: 1 } }, next: "told" },
      { id: "told", kind: "message", template: "first_check_in_v1", goes: "any_time", late: "any", next: "end" },
      { id: "end", kind: "end", outcome: "done" },
    ]);
    await aTechnician({ id: "t1" });
    await aVisit({ id: "v", person_id: ONE, technician_id: "t1", window_start: "2026-10-05T04:30:00.000Z" });
    const moved = (id: string, at: Date) =>
      run(
        `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, now_start, created_at)
         VALUES (?1, 'v', ?2, 'moved', 'free', '2026-10-05T04:30:00.000Z', '2026-10-06T04:30:00.000Z', ?3)`,
        ...[id, ONE, at.toISOString()],
      );
    // Every minute for two hours, past the longer look at minute 17.
    const swaps: string[] = [];
    for (let at = 0; at <= 120; at += 1) {
      if (at === 1) await moved("first", later(0.2));
      if (at === Math.ceil(apart + 0.2)) await moved("second", later(apart + 0.2));
      await looks(later(at));
      const open = await env.DB.prepare("SELECT counted_from FROM flow_runs WHERE ended_at IS NULL").first(
        "counted_from",
      );
      if (typeof open === "string" && open !== swaps.at(-1)) swaps.push(open);
    }
    const second = later(apart + 0.2).toISOString();
    expect(swaps).toEqual(apart < 1 ? [second] : [later(0.2).toISOString(), second]);
    expect(await kinds()).toEqual(["first_check_in"]);
  });

  it("ends by a start told of late only what began before it", async () => {
    await aFlow("both", [
      { event: "visit_cancelled", often: "anew" },
      { event: "visit_moved", often: "every_time" },
    ]);
    await aTechnician({ id: "t1" });
    await aVisit({ id: "v", person_id: ONE, technician_id: "t1", window_start: "2026-10-05T04:30:00.000Z" });
    const change = (kind: "moved" | "cancelled", at: Date) =>
      run(
        `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, now_start, created_at)
         VALUES (?1, 'v', ?2, ?1, 'free', '2026-10-05T04:30:00.000Z', ?3, ?4)`,
        ...[kind, ONE, kind === "moved" ? "2026-10-06T04:30:00.000Z" : null, at.toISOString()],
      );
    await change("moved", later(-1));
    await looks();
    await change("cancelled", later(-2));
    await looks(later(1));
    const { results } = await env.DB.prepare("SELECT event, outcome FROM flow_runs ORDER BY event").all();
    expect(results).toEqual([
      { event: "visit_cancelled", outcome: null },
      { event: "visit_moved", outcome: null },
    ]);
  });

  it("takes a person each time where it says so", async () => {
    await aFlow("each-time", [{ event: "number_left", often: "every_time" }]);
    await leadAt(ONE, later(-3));
    await leadAt(ONE, later(-2));
    await looks();
    expect(await runs()).toHaveLength(2);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM flow_runs WHERE ended_at IS NULL").first("n")).toBe(2);
  });

  it("takes one whose record was written late, at the hour's longer look", async () => {
    await aFlow("new-lead", LEAD_STARTS, later(-600));
    await leadAt(ONE, later(-300));
    await looks();
    expect(await runs()).toEqual([]);
    await looks(later(47));
    expect(await runs()).toHaveLength(1);
  });

  it("sends nothing to one who sent STOP between the start and its first step, nor to one erased", async () => {
    await aFlow();
    await leadAt(ONE, later(-2));
    await leadAt(TWO, later(-1));
    await aConsent(ONE, { granted: 0, created_at: later(-1).toISOString() });
    await run("UPDATE people SET erased_at = ?2 WHERE id = ?1", TWO, NOW.toISOString());
    expect((await looks()).messages).toHaveLength(1);
    // The row alone, which the consumer skips: nothing of the flow counts as sent.
    expect(await env.DB.prepare("SELECT result FROM flow_steps_done").first("result")).toBe("not_sent");
    expect((await runs()).map(({ who }) => who)).toEqual([ONE]);
  });

  it("takes whose visit was cancelled, once a visit, and nobody whose visit was moved", async () => {
    await aFlow("rebook", [{ event: "visit_cancelled", often: "once_a_subject" }]);
    await aTechnician({ id: "t1" });
    const change = async (person: string, kind: "cancelled" | "moved", start: string) => {
      const { id = "" } = await aVisit({ person_id: person, technician_id: "t1", window_start: start });
      await run(
        `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, now_start, created_at)
         VALUES (?1, ?1, ?2, ?3, 'free', ?4, ?5, ?6)`,
        id,
        person,
        kind,
        start,
        kind === "moved" ? "2026-10-06T04:30:00.000Z" : null,
        later(-1).toISOString(),
      );
    };
    await change(ONE, "cancelled", "2026-10-05T04:30:00.000Z");
    await change(TWO, "moved", "2026-10-05T08:30:00.000Z");
    await looks();
    await looks(later(1));
    expect(await runs()).toEqual([{ who: ONE, event: "visit_cancelled", step: "day" }]);
  });

  it("finds each record that starts one by its time", async () => {
    const pass = passOf({ db: env.DB, now: NOW, log: createLogger(), hours: 18, figures: FIGURES });
    const scanned: Record<string, string[]> = {};
    for (const event of START_EVENTS) {
      const read = await startsFrom({ starts: [{ event, often: "every_time" }], only_for: [] }, pass, {
        from: later(-60),
        hourly: true,
      });
      const { results } = await env.DB.prepare(`EXPLAIN QUERY PLAN ${read?.sql ?? ""}`)
        .bind("rebook", null, null, null, ...(read?.values ?? []))
        .all<{ detail: string }>();
      const lines = results.map(({ detail }) => detail);
      expect(
        lines.some((line) => line.includes(">?")),
        event,
      ).toBe(true);
      // The steps of one version, read from its JSON and walked in memory, are no table (`followsMove`).
      const whole = lines.filter((line) =>
        /^SCAN (?!r\b|n\b|s\b|ahead\b|led\b|\(|CONSTANT|json_each|\w+ VIRTUAL TABLE)/.test(line),
      );
      if (whole.length > 0) scanned[event] = whole;
    }
    expect(scanned).toEqual({});
  });

  it("takes two records made one once", async () => {
    await aFlow();
    await leadAt(ONE, later(-2));
    await leadAt(TWO, later(-1));
    await merge(ONE, TWO);
    await looks();
    expect(await runs()).toHaveLength(1);
  });

  it("is looked at with the others when something is told of who is in it", async () => {
    await aFlow();
    await leadAt(ONE, later(-1));
    await looks();
    await run(
      "INSERT INTO flow_events (id, person_id, event, at) VALUES ('e', ?1, 'wrote', ?2)",
      ONE,
      NOW.toISOString(),
    );
    expect(await minute(later(1))).toBe(1);
    expect(await runs()).toEqual([{ who: ONE, event: "number_left", step: "day" }]);
  });

  it.each([
    ["later the same day", 1, "second_check_in"],
    ["three days on", 72, undefined],
  ])("takes one booked for %s by the way for a wait gone by", async (_, hours, sent) => {
    const steps = [
      { id: "eve", kind: "wait", until: { before: "visit", by: { days: 1 }, if_past: "late" }, next: "hello" },
      ...STEPS.filter(({ id }) => id === "hello").map((step) => ({ ...step, next: "end" })),
      { ...STEPS[0], id: "late", template: "second_check_in_v3", next: "end" },
      { id: "end", kind: "end", outcome: "done" },
    ];
    await aFlow("booked", [{ event: "visit_booked", often: "every_time" }], later(-10), steps);
    const start = later(60 * hours).toISOString();
    await aVisit({
      person_id: ONE,
      type: "service",
      status: "scheduled",
      window_start: start,
      first_seen_at: later(-1).toISOString(),
    });
    await looks();
    expect((await kinds())[0]).toBe(sent);
  });

  it("reads next to nothing in a minute with nothing to do, however many people there are", async () => {
    const rowsRead = async (now: Date) => {
      const meter = meterDatabase(env.DB);
      await looks(now, meter.db);
      return meter.usage().rowsRead;
    };
    const without = await rowsRead(NOW);
    await aFlow("new-lead", LEAD_STARTS, later(-60 * 24 * 30));
    const quiet = await rowsRead(NOW);
    for (let n = 0; n < 60; n += 1) {
      const id = `44444444-4444-4444-8444-4444444444${String(n).padStart(2, "0")}`;
      await aPerson({ id });
      await leadAt(id, later(-60 * 24 * 5));
    }
    expect(await rowsRead(NOW)).toBeLessThanOrEqual(quiet + 5);
    // One for each index looked in: of the flows ops made, of what ops published, and of the flows of that.
    expect(without).toBeLessThanOrEqual(3);
  });
});

/** One promotional message, at once, however late. */
const PROMOTES = [
  { id: "offer", kind: "message", template: "own_patch_nudge_v1", goes: "any_time", late: "any", next: "end" },
  { id: "end", kind: "end", outcome: "done" },
];
const promoted = async () =>
  (
    await env.DB.prepare(
      `SELECT r.flow_id AS flow, m.created_at AS at FROM outbound_messages m JOIN flow_runs r ON r.id = m.flow_run_id
       WHERE m.person_id = ?1 ORDER BY m.created_at`,
    )
      .bind(ONE)
      .all<{ flow: string; at: string }>()
  ).results;

describe("promotional messages of the flows", () => {
  beforeEach(async () => {
    await aConsent(ONE, { purpose: "whatsapp_launches" });
    for (const id of ["offer-a", "offer-b"]) await aFlow(id, LEAD_STARTS, later(-10), PROMOTES);
    await leadAt(ONE, later(-1));
  });

  /** Of each flow, how its run ended and what became of its message. */
  const became = async () =>
    (
      await env.DB.prepare(
        `SELECT r.outcome, d.result FROM flow_runs r LEFT JOIN flow_steps_done d ON d.run_id = r.id ORDER BY d.result`,
      ).all()
    ).results;

  it("reach a person once a day, whichever flow they are of, and the second is dropped at once", async () => {
    await looks();
    expect(await promoted()).toHaveLength(1);
    expect(await became()).toEqual([
      { outcome: "done", result: "not_sent" },
      { outcome: "done", result: "sent" },
    ]);
    await looks(later(24 * 60));
    expect(await promoted()).toHaveLength(1);
  });

  it("drop the second alone: what follows it goes on that minute", async () => {
    const next = { ...PROMOTES[0], id: "visit", template: "own_patch_care_v1" };
    await run("DELETE FROM flow_versions WHERE flow_id = 'offer-b'");
    await run("DELETE FROM flows WHERE id = 'offer-b'");
    await aFlow("offer-b", LEAD_STARTS, later(-10), [{ ...PROMOTES[0], next: "visit" }, next, ...PROMOTES.slice(1)]);
    await looks();
    await looks(later(1));
    expect((await kinds()).toSorted()).toEqual(["own_patch_care", "own_patch_nudge"]);
  });

  /** A look with the times ops set, `closes` in minutes past midnight. */
  const looksWith = async (closes: number, now: Date) => {
    const figures = { ...FIGURES, promotionTimes: { opens: 540, closes } };
    const pass = passOf({ db: env.DB, now, log: createLogger(), hours: 18, figures });
    return serveMadeFlows(env.DB, () => Promise.resolve(pass), await madeSources(env.DB));
  };

  it("wait outside their hours, and go as those next open, where one about their visits goes at once", async () => {
    await run("DELETE FROM flow_versions WHERE flow_id = 'offer-b'");
    await run("DELETE FROM flows WHERE id = 'offer-b'");
    await aFlow("new-lead", LEAD_STARTS, later(-10), [{ ...STEPS[0], next: "end" }, ...STEPS.slice(3)]);
    // 9 pm; the lead came a minute before.
    await run("UPDATE leads SET created_at = ?1", later(179).toISOString());
    await looks(later(180));
    expect(await kinds()).toEqual(["own_patch_care"]);
    const held = await flowInFull(env.DB, "offer-a", { now: later(180), log: createLogger() });
    expect(held).toMatchObject({ waiting: { offer: 1 }, promotion_hours: { now: false } });
    // 8.59 am, and 9 am.
    await looks(later(899));
    expect(await promoted()).toHaveLength(1);
    await looks(later(900));
    expect(await promoted()).toMatchObject([{ flow: "new-lead" }, { flow: "offer-a", at: later(900).toISOString() }]);
  });

  it("are let go outside their hours where one about their visits is due right behind them", async () => {
    const visit = { ...PROMOTES[0], id: "visit", template: "own_patch_care_v1" };
    await run("DELETE FROM flow_versions");
    await aFlow("both", LEAD_STARTS, later(-10), [{ ...PROMOTES[0], next: "visit" }, visit, ...PROMOTES.slice(1)]);
    // 9 pm; the lead came a minute before.
    await run("UPDATE leads SET created_at = ?1", later(179).toISOString());
    for (const at of [180, 181, 900, 901]) await looks(later(at));
    expect(await kinds()).toEqual(["own_patch_care"]);
  });

  it("go up to the hour ops set, and not from it", async () => {
    await looksWith(1080, NOW);
    expect(await promoted()).toHaveLength(0);
    await looksWith(1081, NOW);
    expect(await promoted()).toHaveLength(1);
  });

  it.each(["any", "same_day"])(
    "whose evening comes after the hours go as those next open, late by %s",
    async (late) => {
      const steps = JSON.stringify([
        { id: "at_once", kind: "wait", until: { after: "trigger", by: { days: 0 } }, next: "offer" },
        { ...PROMOTES[0], goes: "from_reminder_hour", late },
        ...PROMOTES.slice(1),
      ]);
      await run("UPDATE flow_versions SET definition = json_set(definition, '$.steps', json(?1))", steps);
      const closes = 1020;
      await looksWith(closes, NOW);
      await looksWith(closes, later(899));
      expect(await promoted()).toHaveLength(0);
      await looksWith(closes, later(900));
      expect(await promoted()).toHaveLength(1);
    },
  );

  // 8.55 pm, and 9 the next morning.
  it.each([
    [175, 0],
    [900, 1],
  ])("count by the date in India: one sent at 8.50 pm, %i minutes after six leaves room for %i", async (at, room) => {
    await run(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
       VALUES ('late', ?2, ?1, 'own_patch_welcome', 'person', ?1, 'sent', ?2)`,
      ...[ONE, later(170).toISOString()],
    );
    await run("UPDATE leads SET created_at = ?1", later(at - 1).toISOString());
    await looks(later(at));
    expect(await promoted()).toHaveLength(room);
  });

  it("reach them once where two passes chose before either wrote, and the other is dropped at the next look", async () => {
    // Read before their hour had come, so both are in their flow and neither was sent anything.
    await run("UPDATE flow_versions SET definition = replace(definition, 'any_time', 'from_reminder_hour')");
    const pass = passOf({ db: env.DB, now: NOW, log: createLogger(), hours: 23, figures: FIGURES });
    await serveMadeFlows(env.DB, () => Promise.resolve(pass), await madeSources(env.DB));
    const { results } = await env.DB.prepare("SELECT id FROM flow_runs").all<{ id: string }>();
    expect(results).toHaveLength(2);
    const choices = results.map(({ id: runId }) => {
      const about = { subject: { kind: "person", id: ONE }, promotes: true };
      const message = { id: `m-${runId}`, kind: "own_patch_nudge", ...about } as const;
      const settled = [{ runId, step: "offer", kind: "message", result: "sent", message } as const];
      return { settled, ended: [{ runId, outcome: "done", once: ["offer"] } as const] };
    });
    const written = await Promise.all(choices.map((choice) => writePass(env.DB, choice, NOW)));
    expect(written.flatMap(({ messages }) => messages)).toHaveLength(1);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM flow_runs WHERE ended_at IS NULL").first("n")).toBe(1);
    await looks(later(1));
    expect(await promoted()).toHaveLength(1);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM flow_runs WHERE ended_at IS NULL").first("n")).toBe(0);
  });

  it("count one a release's flow sent, and not one that never went", async () => {
    const sent = (state: string) =>
      run(
        `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
         VALUES (?1, ?2, ?3, 'review_request', 'person', ?3, ?1, ?2)`,
        state,
        later(-60).toISOString(),
        ONE,
      );
    await sent("skipped");
    await looks();
    expect(await promoted()).toHaveLength(1);
    await run("DELETE FROM outbound_messages");
    await sent("sent");
    await aFlow("offer-c", LEAD_STARTS, later(-10), PROMOTES);
    await looks(later(1));
    expect(await promoted()).toHaveLength(0);
  });

  it("hold back no message about their visits", async () => {
    await aFlow();
    await looks();
    expect((await kinds()).toSorted()).toEqual(["own_patch_care", "own_patch_nudge"]);
  });

  it("are as many as is set", async () => {
    const figures = { ...FIGURES, personLimits: { talks: 1, unanswered: 3, promotions: 2 } };
    const pass = passOf({ db: env.DB, now: NOW, log: createLogger(), hours: 18, figures });
    await serveMadeFlows(env.DB, () => Promise.resolve(pass), await madeSources(env.DB));
    expect(await promoted()).toHaveLength(2);
  });
});

describe("a flow ops made, on its page", () => {
  it("says nobody has come to it yet only until somebody has, though they have left it since", async () => {
    await aFlow();
    const page = async (id: string, now = NOW) => {
      const flow = await flowInFull(env.DB, id, { now, log: createLogger() });
      return [flow?.in_it, flow?.nobody_yet];
    };
    expect(await page("new-lead")).toEqual([0, true]);
    // One a release brought was gone through before anything of who was in it was kept.
    expect(await page("after")).toEqual([0, false]);
    await leadAt(ONE, later(-1));
    await looks();
    expect(await page("new-lead")).toEqual([1, false]);
    const tomorrow = later(24 * 60 + 1);
    await looks(tomorrow);
    expect(await page("new-lead", tomorrow)).toEqual([0, false]);
  });

  it("counts who is in it, and nobody where nobody is", async () => {
    await aFlow();
    const page = async () => {
      const [flow, listed] = await Promise.all([
        flowInFull(env.DB, "new-lead", { now: NOW, log: createLogger() }),
        listFlows(env.DB, NOW, createLogger()),
      ]);
      expect(listed.find(({ id }) => id === "new-lead")?.in_it).toBe(flow?.in_it);
      return [flow?.in_it, flow?.waiting];
    };
    expect(await page()).toEqual([0, {}]);
    await leadAt(ONE, later(-1));
    await looks();
    expect(await page()).toEqual([1, { day: 1 }]);
  });
});

describe("a lead dated back, as an earlier call of theirs is read only later", () => {
  const datedBack = () => run("UPDATE leads SET created_at = ?1", later(-8).toISOString());

  it.each(["every_time", "anew", "once_a_person"])(
    "starts a flow it is in already no second time, %s",
    async (often) => {
      await aFlow("new-lead", [{ event: "number_left", often }]);
      await leadAt(ONE, later(-2));
      await looks();
      await datedBack();
      await looks(later(1));
      expect(await runs()).toHaveLength(1);
      await leadAt(ONE, later(1));
      await looks(later(2));
      expect(await runs()).toHaveLength(often === "once_a_person" ? 1 : 2);
    },
  );

  it("starts none that took over from the flow it is in", async () => {
    const starts = [{ event: "number_left", often: "every_time" }];
    await aFlow("had-them", starts);
    await leadAt(ONE, later(-2));
    await looks();
    await run("UPDATE flows SET is_on = 0");
    await aFlow("took-over", starts);
    const had = [
      { flow: "had-them", event: "number_left", alike: 1, from: later(-10).toISOString(), to: NOW.toISOString() },
    ];
    await run("UPDATE flows SET had_by = ?1 WHERE id = 'took-over'", JSON.stringify(had));
    await datedBack();
    await looks(later(1));
    expect(await runs()).toHaveLength(1);
  });
});
