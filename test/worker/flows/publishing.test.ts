// A flow ops made put in force beside the others, and one never published deleted (src/domain/flows/publishing.ts,
// src/domain/flows/sharing.ts). Everyone is made up. NOW is Monday 21 September 2026, 6 pm in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { AFTER_DEMO } from "../../../src/domain/flows/after-visit.ts";
import { listFlows } from "../../../src/domain/flows/flows.ts";
import { madeSources, serveMadeFlows } from "../../../src/domain/flows/made-flows.ts";
import { deleteFlow, putInForce } from "../../../src/domain/flows/publishing.ts";
import type { Others } from "../../../src/domain/flows/sharing.ts";
import { switchFlow } from "../../../src/domain/flows/switching.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import { EVENING_BEFORE } from "../../../src/domain/flows/visit-day.ts";
import { createLogger } from "../../../src/log.ts";
import { FlowDefinition } from "../../../src/policy/flows.ts";
import { markDatabase } from "../basics.ts";
import { aConsent, aLead, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { request } from "../helpers.ts";
import { aboutTheirVisit, added, passAll } from "../messages/own-message-fixtures.ts";
import { enforce, listStaff, opsAs, person } from "../ops/staff-fixtures.ts";
import { FIGURES, passOf as serve } from "./timed-pass.ts";

const ONE = "11111111-1111-4111-8111-111111111111";
const TWO = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-09-21T12:30:00.000Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const by = (now = NOW) => ({
  actor: { kind: "staff" as const, id: "growth@maneman.in" },
  requestId: "publishing",
  now,
});

const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();
/** Nothing to count, and nobody to enter first. */
const PLAIN = { changes: null, before: () => Promise.resolve([]) };
const looks = async (now = NOW) => {
  const pass = passOf({ db: env.DB, now, log: createLogger(), hours: 18, figures: FIGURES });
  return serveMadeFlows(env.DB, () => Promise.resolve(pass), await madeSources(env.DB));
};

const defined = (events: readonly string[], onlyFor: readonly string[] = []): FlowDefinition =>
  FlowDefinition.parse({
    starts: events.map((event) => ({ event, often: "every_time" })),
    only_for: onlyFor,
    leaves: [],
    steps: [
      { id: "day", kind: "wait", until: { after: "trigger", by: { days: 1 } }, next: "end" },
      { id: "end", kind: "end", outcome: "done" },
    ],
    falls: [],
  });

/** A draft of a flow ops made, the flow with it where it is new. */
async function drafted(id: string, definition: FlowDefinition, version = 1) {
  await run(
    `INSERT INTO flows (id, name, position, is_on, locked, step_locks, made_at) VALUES (?1, ?1, 90, 0, 0, '{}', ?2)
     ON CONFLICT DO NOTHING`,
    id,
    later(-600).toISOString(),
  );
  const text = JSON.stringify(definition);
  await run("INSERT INTO flow_versions (flow_id, version, definition) VALUES (?1, ?2, ?3)", id, version, text);
  return { version, text, definition };
}

/** A flow drafted and put in force for the first time. */
async function published(id: string, definition: FlowDefinition, now = NOW, others: Others = {}) {
  const draft = await drafted(id, definition);
  return putInForce(env.DB, { ...by(now), id, draft, live: null, others, ...PLAIN });
}

/** The same, where the test is about what comes after. */
async function up(...given: Parameters<typeof published>): Promise<void> {
  expect(await published(...given)).toEqual({ kind: "done" });
}

const leadAt = (who: string, at: Date) => aLead(who, { source: "form", created_at: at.toISOString() });
const rows = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const runs = () => rows("SELECT flow_id AS flow, person_id AS who FROM flow_runs ORDER BY flow_id, person_id");
const on = () => rows("SELECT id, is_on FROM flows WHERE made_at IS NOT NULL ORDER BY id");
const audited = () =>
  rows("SELECT action, subject_id AS flow FROM audit_log WHERE subject_kind = 'flow' ORDER BY rowid");

beforeEach(async () => {
  await markDatabase();
  for (const id of [ONE, TWO]) {
    await aPerson({ id });
    await aConsent(id);
  }
});

describe("a flow never published", () => {
  it("takes nobody, tells ops of nothing wrong and shows no version in force", async () => {
    await drafted("one", defined(["number_left"]));
    await leadAt(ONE, later(-1));
    expect(await looks()).toEqual({ messages: [], flows: [], failed: [] });
    expect(await runs()).toEqual([]);
    const shown = (await listFlows(env.DB, NOW, createLogger())).find(({ id }) => id === "one");
    expect(shown).toMatchObject({ on: false, in_force: null, draft: { version: 1 } });
  });

  it("takes who comes about from its first publish on, and nobody from before", async () => {
    await leadAt(ONE, later(-1));
    expect(await published("one", defined(["number_left"]))).toEqual({ kind: "done" });
    await leadAt(TWO, NOW);
    await looks(later(1));
    expect(await runs()).toEqual([{ flow: "one", who: TWO }]);
    expect(await audited()).toEqual([{ action: "flow.publish", flow: "one" }]);
  });

  it("is not put in force by words that changed since, nor twice", async () => {
    const draft = await drafted("one", defined(["number_left"]));
    const given = { ...by(), id: "one", live: null, others: {}, ...PLAIN };
    expect(await putInForce(env.DB, { ...given, draft: { ...draft, text: "{}" } })).toEqual({ kind: "moved" });
    expect(await on()).toEqual([{ id: "one", is_on: 0 }]);
    expect(await audited()).toEqual([]);
    expect(await putInForce(env.DB, { ...given, draft })).toEqual({ kind: "done" });
    expect(await putInForce(env.DB, { ...given, draft, now: later(5) })).toEqual({ kind: "moved" });
    expect(await env.DB.prepare("SELECT begins_at FROM flows WHERE id = 'one'").first("begins_at")).toBe(
      NOW.toISOString(),
    );
    expect(await audited()).toHaveLength(1);
  });
});

describe("two flows with one start", () => {
  const LEFT = defined(["number_left"]);

  it("asks of the first as the second is published, and publishes nothing till it is answered", async () => {
    await up("one", LEFT, later(-60));
    await up("other", defined(["no_show_ruled"]), later(-60));
    expect(await published("two", LEFT)).toEqual({ kind: "unchosen", flows: ["one"] });
    expect(await on()).toContainEqual({ id: "two", is_on: 0 });
  });

  it("asks nothing where nobody can be who both are for, nor of one that is off or locked", async () => {
    await up("off", LEFT, later(-60));
    await run("UPDATE flows SET is_on = 0 WHERE id = 'off'");
    await up("locked", LEFT, later(-60));
    await run("UPDATE flows SET locked = 1 WHERE id = 'locked'");
    await up("one", defined(["number_left"], ["active"]), later(-60));
    expect(await published("two", defined(["number_left"], ["lead"]))).toEqual({ kind: "done" });
  });

  it("has them in both where the first is kept on", async () => {
    await up("one", LEFT, later(-60));
    expect(await published("two", LEFT, NOW, { one: "on" })).toEqual({ kind: "done" });
    await leadAt(ONE, later(1));
    await looks(later(2));
    expect(await runs()).toEqual([
      { flow: "one", who: ONE },
      { flow: "two", who: ONE },
    ]);
  });

  it("has each of them in one alone where the first is switched off, whoever came just before it among them", async () => {
    await up("one", LEFT, later(-60));
    await leadAt(ONE, new Date(NOW.getTime() - 1));
    expect(await published("two", LEFT, NOW, { one: "off" })).toEqual({ kind: "done" });
    await leadAt(TWO, NOW);
    await looks(later(1));
    expect(await runs()).toEqual([
      { flow: "one", who: ONE },
      { flow: "two", who: TWO },
    ]);
    expect(await on()).toEqual([
      { id: "one", is_on: 0 },
      { id: "two", is_on: 1 },
    ]);
    expect((await audited()).slice(1)).toEqual([
      { action: "flow.publish", flow: "two" },
      { action: "flow.off", flow: "one" },
    ]);
  });

  it("lets whoever is in the first finish it once it is off", async () => {
    await up("one", LEFT, later(-60));
    await leadAt(ONE, later(-2));
    await looks(later(-1));
    await up("two", LEFT, NOW, { one: "off" });
    await looks(later(24 * 60 + 1));
    expect(await rows("SELECT flow_id AS flow, outcome FROM flow_runs")).toEqual([{ flow: "one", outcome: "done" }]);
  });

  it("has a visit moved since start the one that is on alone, and whoever the other holds finish there", async () => {
    const both = defined(["visit_booked", "visit_moved"]);
    const anew = { ...both, starts: both.starts.map(({ event }) => ({ event, often: "anew" as const })) };
    await aTechnician({ id: "t1" });
    const release = { booking: "on", day: "on", moves: "on" } as const;
    await up("one", anew, later(-60), release);
    const [was_start, now_start] = [later(5 * 24 * 60).toISOString(), later(6 * 24 * 60).toISOString()];
    const visit = { id: "v", person_id: ONE, technician_id: "t1", window_start: was_start };
    await aVisit({ ...visit, first_seen_at: later(-5).toISOString() });
    await looks(later(-4));
    await up("two", anew, NOW, { ...release, one: "off" });
    const moved = { kind: "moved", notice: "free", was_start, now_start, created_at: later(1).toISOString() } as const;
    await writeRow("visit_changes", { id: "c", appointment_id: "v", person_id: ONE, ...moved }, {});
    await looks(later(2));
    expect(await rows("SELECT flow_id AS flow, event, outcome FROM flow_runs ORDER BY flow_id")).toEqual([
      { flow: "one", event: "visit_booked", outcome: null },
      { flow: "two", event: "visit_moved", outcome: null },
    ]);
  });

  it.each([
    ["the one in its place alone, where that has it", [] as string[], ["visit_booked", "visit_moved"], 2, ["two"]],
    ["the one in its place, though the job comes before that has looked", [], ["visit_booked", "visit_moved"], 0, []],
    [
      "the flow a release brought, where the other is not for them",
      ["fitted"],
      ["visit_booked", "visit_moved"],
      2,
      ["day"],
    ],
    ["the flow a release brought, where the other starts by no move", [], ["visit_booked"], 2, ["day"]],
  ])(
    "has a visit moved since, of one still in the flow a release brought, start %s",
    async (_, onlyFor, events, looked, took) => {
      await run("UPDATE flows SET begins_at = ?1", later(-600).toISOString());
      await aTechnician({ id: "t1" });
      const [was_start, now_start] = [later(18 * 60).toISOString(), later(19 * 60).toISOString()];
      const visit = { id: "v", person_id: ONE, technician_id: "t1", type: "consultation", window_start: was_start };
      await aVisit({ ...visit, first_seen_at: later(-300).toISOString() });
      await serve([EVENING_BEFORE], later(-1), { hours: 17 });
      expect(await runs()).toEqual([{ flow: "day", who: ONE }]);
      const others = { booking: "on", moves: "on", day: "off" } as const;
      const chosen = Object.fromEntries(Object.entries(others).filter(([id]) => id !== "moves" || events.length > 1));
      await up("two", defined(events, onlyFor), NOW, chosen);
      const moved = {
        kind: "moved",
        notice: "free",
        was_start,
        now_start,
        created_at: later(1).toISOString(),
      } as const;
      await writeRow("visit_changes", { id: "c", appointment_id: "v", person_id: ONE, ...moved }, {});
      await run("UPDATE appointments SET window_start = ?1 WHERE id = 'v'", now_start);
      if (looked > 0) await looks(later(looked));
      await serve([EVENING_BEFORE], later(looked === 0 ? 1.5 : 30));
      expect(
        await rows(`SELECT flow_id AS flow FROM flow_runs WHERE moment_at >= '${NOW.toISOString()}'
      AND moment_at <> '${was_start}'`),
      ).toEqual(took.map((flow) => ({ flow })));
    },
  );

  it("is refused where a pass enters someone into the one going off after it was asked for, and stands asked again", async () => {
    await published("one", defined(["number_left"]), later(-10));
    await aLead(ONE, { source: "form", created_at: later(0.2).toISOString() });
    await looks(later(0.3));
    const [draft, off] = [await drafted("two", defined(["number_left"])), { one: "off" } as const];
    const ask = (now: Date) => putInForce(env.DB, { ...by(now), id: "two", draft, live: null, others: off, ...PLAIN });
    expect(await ask(NOW)).toEqual({ kind: "moved" });
    expect(await ask(later(1))).toEqual({ kind: "done" });
    await looks(later(2));
    expect(await runs()).toEqual([{ flow: "one", who: ONE }]);
  });

  describe("a visit moved twice, by whoever took its first move", () => {
    const starts = (often: "every_time" | "once_a_subject") =>
      FlowDefinition.parse({
        ...defined(["visit_moved"]),
        starts: [{ event: "visit_moved", often }],
        steps: [
          { id: "eve", kind: "wait", until: { before: "visit", by: { days: 1 }, at: "20:00" }, next: "tell" },
          {
            ...{ id: "tell", kind: "message", template: "visit_reminder_v1", next: "end" },
            ...{ goes: "any_time", late: "any" },
          },
          { id: "end", kind: "end", outcome: "done" },
        ],
      });
    const START = later(18 * 60).toISOString();
    const moveTo = async (hours: number, minute: number) => {
      const now_start = later(hours * 60).toISOString();
      const at = later(minute).toISOString();
      const moved = { kind: "moved", notice: "free", was_start: START, now_start, created_at: at } as const;
      await writeRow("visit_changes", { id: `c-${String(minute)}`, appointment_id: "v", person_id: ONE, ...moved }, {});
      await run("UPDATE appointments SET window_start = ?1 WHERE id = 'v'", now_start);
      await looks(later(minute + 1));
    };
    const switched = (
      id: string,
      on: boolean,
      minute: number,
      others: Record<string, "on" | "off"> = {},
      stop_them = false,
    ) =>
      switchFlow(
        env.DB,
        {
          ...{ id, on, stop_them, others, now: later(minute) },
          ...{ actor: { kind: "staff", id: "ravi" }, requestId: `switch-${String(minute)}` },
        },
        createLogger(),
      );

    beforeEach(async () => {
      await run("UPDATE flows SET begins_at = ?1", later(-600).toISOString());
      await aTechnician({ id: "t1" });
      const visit = {
        id: "v",
        person_id: ONE,
        technician_id: "t1",
        type: "consultation",
        window_start: START,
      } as const;
      await aVisit({ ...visit, first_seen_at: later(-300).toISOString() });
    });

    it.each([
      ["which takes each visit once", "once_a_subject", false],
      ["which is off by the second, its people left to finish", "every_time", true],
    ] as const)("is left to a flow ops made, %s, by the Visit day it took over from", async (_, often, goesOff) => {
      await serve([EVENING_BEFORE], later(-1), { hours: 17 });
      expect(await published("two", starts(often), NOW, { moves: "on", day: "off" })).toEqual({ kind: "done" });
      await moveTo(19, 1);
      if (goesOff) expect(await switched("two", false, 5)).toEqual({ kind: "done" });
      await moveTo(20, 10);
      await serve([EVENING_BEFORE], later(30));
      const open = "SELECT DISTINCT flow_id AS flow FROM flow_runs WHERE event = 'visit_moved'";
      expect(await rows(open)).toEqual([{ flow: "two" }]);
    });

    it.each([
      ["by the one that went off, where that looks first", "off", ["two", "day"], ["two"]],
      ["by the one in its place, where that does", "off", ["day", "two"], ["day"]],
      ["by each, where ops keep both on", "on", ["two", "day"], ["day", "two"]],
    ] as const)("is reminded of once an evening, %s", async (_, stays, order, reminds) => {
      const own = await added(aboutTheirVisit());
      await passAll(own);
      const definition = FlowDefinition.parse({
        ...defined(["visit_booked"]),
        steps: [
          { id: "eve", kind: "wait", until: { before: "visit", by: { days: 1 } }, next: "tell" },
          {
            ...{ id: "tell", kind: "message", template: own, next: "end" },
            ...{ goes: "from_reminder_hour", late: "any" },
          },
          { id: "end", kind: "end", outcome: "done" },
        ],
      });
      const others = { booking: "on", day: "off" } as const;
      expect(await published("two", definition, later(-400), others)).toEqual({ kind: "done" });
      await looks(later(-299));
      expect(await switched("day", true, -200, { two: stays })).toEqual({ kind: "done" });
      await moveTo(19, -100);
      for (const [turn, flow] of order.entries()) {
        await (flow === "two" ? looks(later(17 + turn)) : serve([EVENING_BEFORE], later(17 + turn)));
      }
      const told = `SELECT DISTINCT r.flow_id AS flow FROM outbound_messages m JOIN flow_runs r ON r.id = m.flow_run_id`;
      expect(await rows(`${told} ORDER BY flow`)).toEqual(reminds.map((flow) => ({ flow })));
    });

    // Every other end of a message, and of the visit, is in ./two-flows-told.test.ts.
    it("is reminded of though another flow's message of today, for the move it started by, never went", async () => {
      const definition = FlowDefinition.parse({
        ...defined(["visit_booked"]),
        steps: [
          { id: "ahead", kind: "wait", until: { before: "visit", by: { days: 1 } }, next: "tell" },
          {
            ...{ id: "tell", kind: "message", template: "visit_reminder_v1", next: "end" },
            ...{ goes: "from_reminder_hour", late: "any" },
          },
          { id: "end", kind: "end", outcome: "done" },
        ],
      });
      expect(await published("two", definition, later(-400), { booking: "on", day: "off" })).toEqual({ kind: "done" });
      await looks(later(-299));
      expect(await switched("day", true, -200, { two: "off" })).toEqual({ kind: "done" });
      await moveTo(19, -100);
      await looks(later(17));
      const told = "SELECT r.flow_id AS flow FROM outbound_messages m JOIN flow_runs r ON r.id = m.flow_run_id";
      expect(await rows(told)).toEqual([{ flow: "two" }]);
      await run("UPDATE outbound_messages SET state = 'failed'");
      await serve([EVENING_BEFORE], later(18));
      expect(await rows(`${told} ORDER BY flow`)).toEqual([{ flow: "day" }, { flow: "two" }]);
    });

    it("is reminded of by the Visit day once whoever another flow held is stopped", async () => {
      const others = { booking: "on", moves: "on", day: "off" } as const;
      const both = defined(["visit_booked", "visit_moved"]);
      expect(await published("two", both, later(-400), others)).toEqual({ kind: "done" });
      await looks(later(-299));
      expect(await switched("day", true, -200, { two: "on" })).toEqual({ kind: "done" });
      await moveTo(19, -100);
      expect(await switched("two", false, -50, {}, true)).toEqual({ kind: "done" });
      await serve([EVENING_BEFORE], later(17));
      expect(await rows("SELECT flow_id AS flow FROM flow_runs WHERE outcome IS NOT 'left'")).toContainEqual({
        flow: "day",
      });
    });

    it("is left to one ops made by another on again since", async () => {
      expect(await published("one", starts("every_time"), later(-60), { moves: "on", day: "off" })).toEqual({
        kind: "done",
      });
      const others = { moves: "on", one: "off" } as const;
      expect(await published("two", starts("once_a_subject"), NOW, others)).toEqual({ kind: "done" });
      await moveTo(19, 1);
      await moveTo(20, 10);
      expect(await switched("one", true, 15, { moves: "on", two: "off" })).toEqual({ kind: "done" });
      await looks(later(16));
      expect(await rows("SELECT flow_id AS flow FROM flow_runs")).toEqual([{ flow: "two" }]);
    });
  });

  it("does so for a flow a release brought, which takes them hours later", async () => {
    await aTechnician({ id: "t1" });
    const demo = (who: string, at: Date) =>
      aVisit({
        ...{ person_id: who, type: "consultation", status: "completed", technician_id: "t1" },
        ...{ window_start: later(-300).toISOString(), synced_at: at.toISOString() },
      });
    await run("UPDATE flows SET begins_at = ?1", later(-600).toISOString());
    await demo(ONE, later(-200));
    expect(await published("two", defined(["demo_done"]), later(-190), { after: "off" })).toEqual({ kind: "done" });
    await demo(TWO, later(-180));
    await looks(later(-179));
    await serve([AFTER_DEMO], later(24 * 60));
    expect(await runs()).toEqual([
      { flow: "after", who: ONE },
      { flow: "two", who: TWO },
    ]);
  });

  it("puts one of two in force where both are published at once, as neither was asked of the other", async () => {
    const drafts = [await drafted("one", LEFT), await drafted("two", LEFT)];
    const done = await Promise.all(
      ["one", "two"].map((id, at) =>
        putInForce(env.DB, { ...by(), id, draft: drafts[at] ?? expect.fail(), live: null, others: {}, ...PLAIN }),
      ),
    );
    expect(done.map(({ kind }) => kind).toSorted()).not.toEqual(["done", "done"]);
    expect((await on()).filter((flow) => flow.is_on === 1)).toHaveLength(1);
  });

  it("is not done on a choice about a flow that shares nothing any more", async () => {
    await up("one", LEFT, later(-60));
    await run("UPDATE flows SET is_on = 0 WHERE id = 'one'");
    expect(await published("two", LEFT, NOW, { one: "on" })).toEqual({ kind: "moved" });
  });
});

describe("a start added to a flow in force", () => {
  const WAS = defined(["no_show_ruled"]);
  const live = { version: 1, definition: WAS };
  const change = async (now: Date, others: Others, definition = defined(["no_show_ruled", "number_left"])) =>
    putInForce(env.DB, { ...by(now), id: "two", draft: await drafted("two", definition, 2), live, others, ...PLAIN });

  it("is asked of the flow that has it, and takes nobody from before the change", async () => {
    await up("one", defined(["number_left"]), later(-60));
    await up("two", WAS, later(-50));
    expect(await change(NOW, {})).toEqual({ kind: "unchosen", flows: ["one"] });
    await run("DELETE FROM flow_versions WHERE flow_id = 'two' AND version = 2");
    await leadAt(ONE, later(-1));
    expect(await change(NOW, { one: "off" })).toEqual({ kind: "done" });
    await leadAt(TWO, NOW);
    await looks(later(1));
    expect(await runs()).toEqual([
      { flow: "one", who: ONE },
      { flow: "two", who: TWO },
    ]);
  });

  it("has whoever came before the change in by the version then in force", async () => {
    await up("two", defined(["number_left"]), later(-50));
    await leadAt(ONE, later(-1));
    const now = defined(["no_show_ruled"]);
    const was = { version: 1, definition: defined(["number_left"]) };
    const draft = await drafted("two", now, 2);
    expect(await putInForce(env.DB, { ...by(), id: "two", draft, live: was, others: {}, ...PLAIN })).toEqual({
      kind: "done",
    });
    await looks(later(1));
    expect(await rows("SELECT person_id AS who, version FROM flow_runs")).toEqual([{ who: ONE, version: 1 }]);
  });

  it("asks nothing again of a flow both were kept on with, nor for one that is off", async () => {
    await up("one", defined(["no_show_ruled"]), later(-60));
    await up("two", WAS, later(-50), { one: "on" });
    expect(await change(NOW, {})).toEqual({ kind: "done" });
    await run("UPDATE flows SET is_on = 0 WHERE id = 'two'");
    const draft = await drafted("two", defined(["no_show_ruled", "messaged_us"]), 3);
    await up("three", defined(["messaged_us"]), later(1));
    const was = { version: 2, definition: defined(["no_show_ruled", "number_left"]) };
    const off = { ...by(later(2)), id: "two", draft, live: was, others: {}, ...PLAIN };
    expect(await putInForce(env.DB, off)).toEqual({ kind: "done" });
    expect(await on()).toContainEqual({ id: "two", is_on: 0 });
  });
});

describe("deleting a flow", () => {
  const remove = (id: string) => deleteFlow(env.DB, { ...by(), id });

  it("takes one never published away whole, once, and keeps its name in the log", async () => {
    await drafted("one", defined(["number_left"]));
    await run(
      `INSERT INTO call_wordings (id, flow_id, step, version, words, revision, set_by, set_at)
       VALUES ('said', 'one', 'ring', 1, '{}', 'r1', 'asha@maneman.test', ?1)`,
      NOW.toISOString(),
    );
    expect((await Promise.all([remove("one"), remove("one")])).toSorted()).toEqual(["deleted", "gone"]);
    expect(await on()).toEqual([]);
    expect(await rows("SELECT 1 FROM call_wordings")).toEqual([]);
    expect(await rows("SELECT 1 FROM flow_versions WHERE flow_id = 'one'")).toEqual([]);
    expect(await rows("SELECT action, detail FROM audit_log WHERE subject_kind = 'flow'")).toEqual([
      { action: "flow.delete", detail: '{"name":"one"}' },
    ]);
  });

  it("leaves one published, though off since, and one a release brought", async () => {
    await up("one", defined(["number_left"]));
    await run("UPDATE flows SET is_on = 0 WHERE id = 'one'");
    await run("UPDATE flows SET begins_at = NULL WHERE id = 'after'");
    expect([await remove("one"), await remove("after"), await remove("none")]).toEqual([
      "published",
      "published",
      "gone",
    ]);
    expect(await rows("SELECT id FROM flows WHERE id IN ('one', 'after') ORDER BY id")).toHaveLength(2);
    expect(await rows("SELECT 1 FROM flow_versions WHERE flow_id = 'after'")).not.toEqual([]);
  });

  it("is Growth's to do, at Manage", async () => {
    await enforce();
    await listStaff("asha@maneman.test", ["growth:manage:national"]);
    await listStaff("ravi@maneman.test", ["growth:view:national"]);
    await drafted("one", defined(["number_left"]));
    const how = { method: "DELETE", headers: { Origin: "https://maneman.test" } };
    const asked = async (who: string, id: string) =>
      (await request(opsAs(person(`${who}@maneman.test`)), `/api/flows/${id}`, how)).status;
    expect(await asked("ravi", "one")).toBe(403);
    expect(await asked("asha", "one")).toBe(204);
    expect(await asked("asha", "one")).toBe(404);
    expect(await asked("asha", "after")).toBe(409);
  });
});
