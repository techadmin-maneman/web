// A flow ops made, edited, published and switched over the console's API (src/routes/ops/flows.ts): what starts it and whom
// it is for are theirs to change, and one that shares a start with another is chosen for. Everyone is made up. NOW is
// Monday 21 September 2026, noon in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { AFTER_DEMO } from "../../../src/domain/flows/after-visit.ts";
import { CREDITS_ENDING } from "../../../src/domain/flows/credits-ending.ts";
import { madeSources, serveMadeFlows } from "../../../src/domain/flows/made-flows.ts";
import { OWN_PATCH_NUDGE } from "../../../src/domain/flows/own-patch.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import type { App } from "../../../src/http/context.ts";
import { createLogger } from "../../../src/log.ts";
import { CREDIT_REMINDER_DAYS } from "../../../src/policy/credit-reminders.ts";
import { ENGINE, type FlowDefinition } from "../../../src/policy/flows.ts";
import { aConsent, aLead, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { post } from "../ops/staff-fixtures.ts";
import { FIGURES, passOf as serve } from "./timed-pass.ts";

const ONE = "11111111-1111-4111-8111-111111111111";
const TWO = "22222222-2222-4222-8222-222222222222";
let ops: App;
let now = NOW;
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();
const rows = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const runs = () => rows("SELECT flow_id AS flow, person_id AS who FROM flow_runs ORDER BY flow_id, person_id");
const flows = () => rows("SELECT id, is_on FROM flows WHERE made_at IS NOT NULL ORDER BY id");
const looks = async (at: Date, hours = 18, figures = FIGURES) => {
  const pass = passOf({ db: env.DB, now: at, log: createLogger(), hours, figures });
  return serveMadeFlows(env.DB, () => Promise.resolve(pass), await madeSources(env.DB));
};
const leadAt = (who: string, at: Date) => aLead(who, { source: "form", created_at: at.toISOString() });

const DAY = { id: "day", kind: "wait", until: { after: "trigger", by: { days: 1 } }, next: "quiet" } as const;
/** A flow is published with something to send; one switched off is asked for no approval, and its words name no time. */
const QUIET = {
  ...{ id: "quiet", kind: "message", template: "fit_nudge_v1", off: true },
  ...{ goes: "from_reminder_hour", late: "any", next: "end" },
} as const;
const END = { id: "end", kind: "end", outcome: "done" } as const;
const defined = (event: string, more: object = {}) => ({
  ...{ starts: [{ event, often: "every_time" }], only_for: [], leaves: [], steps: [DAY, QUIET, END], falls: [] },
  ...more,
});

/** A flow ops made, as it is before its first publish. */
async function made(id: string, definition: object = defined("number_left")): Promise<void> {
  await run(
    `INSERT INTO flows (id, name, position, is_on, locked, step_locks, made_at) VALUES (?1, ?1, 90, 0, 0, '{}', ?2)`,
    id,
    later(-600).toISOString(),
  );
  await run(
    "INSERT INTO flow_versions (flow_id, version, definition) VALUES (?1, 1, ?2)",
    id,
    JSON.stringify(definition),
  );
}

interface Shown {
  readonly on: boolean;
  readonly version: number | null;
  readonly mark: string;
  readonly versions: readonly { readonly definition: FlowDefinition }[];
}
const read = async (id: string) => (await (await request(ops, `/api/flows/${id}`)).json<{ flow: Shown }>()).flow;
const answered = async (answer: Response): Promise<unknown[]> => {
  const { error } = await answer.json<{ error?: { code: string; fields?: string[] } }>();
  return error === undefined ? [answer.status] : [answer.status, error.code, ...(error.fields ?? [])];
};
const write = async (id: string, what: "draft" | "discard" | "publish", more: object = {}) =>
  answered(await post(ops, `/api/flows/${id}/${what}`, { based_on: (await read(id)).mark, ...more }));
const turn = async (id: string, on: boolean, more: object = {}) =>
  answered(await post(ops, `/api/flows/${id}/switch`, { on, stop_them: false, ...more }));

beforeEach(async () => {
  captureLogs();
  now = NOW;
  await markDatabase();
  ops = appFor("local", { ...fakeDependencies(), now: () => now }, {}, "ops");
  for (const id of [ONE, TWO]) {
    await aPerson({ id });
    await aConsent(id);
  }
});

describe("the draft of a flow never published", () => {
  it("takes another start and whom it is for, and is put in force with them", async () => {
    await made("one");
    const definition = defined("no_show_ruled", { only_for: ["fitted", "a_service", { came_by: "summer" }] });
    expect(await write("one", "draft", { definition })).toEqual([200]);
    expect(await read("one")).toMatchObject({ on: false, version: null, versions: [{ definition }] });
    expect(await write("one", "publish")).toEqual([200]);
    expect(await read("one")).toMatchObject({ on: true, version: 1 });
    expect(await rows("SELECT engine, live_at, published_by FROM flow_versions WHERE flow_id = 'one'")).toEqual([
      { engine: ENGINE, live_at: NOW.toISOString(), published_by: expect.any(String) as string },
    ]);
    expect(
      await rows(
        "SELECT action, detail FROM audit_log WHERE subject_kind = 'flow' AND subject_id = 'one' ORDER BY rowid",
      ),
    ).toEqual([
      { action: "flow.draft", detail: '{"version":1}' },
      { action: "flow.publish", detail: '{"version":1}' },
    ]);
  });

  it("is not taken back, as there is nothing under it", async () => {
    await made("one");
    expect(await write("one", "discard")).toEqual([409, "not_changeable"]);
    expect((await read("one")).versions).toHaveLength(1);
  });

  const asks = (condition: object) => ({
    steps: [
      { id: "asks", kind: "branch", paths: [{ when: [condition], next: "end" }], otherwise: "day" },
      DAY,
      QUIET,
      END,
    ],
  });
  it.each([
    ["starts from a sign-in code", defined("code_asked"), "code_asked starts no flow"],
    ["is for what nothing tells of", defined("number_left", { only_for: ["pays_in_app"] }), "pays_in_app"],
    ["ends by what nothing tells of", defined("number_left", { leaves: ["pays_in_app"] }), "pays_in_app"],
    ["asks what nothing tells of", defined("number_left", asks({ fact: "pays_in_app" })), "pays_in_app"],
    [
      "goes round for ever",
      defined("number_left", { steps: [{ ...DAY, next: "day" }, END] }),
      "day leads back to itself",
    ],
    [
      "waits into the night",
      defined("number_left", { steps: [{ ...DAY, until: { ...DAY.until, at: "22:30" } }, QUIET, END] }),
      "day ends outside 09:00 to 21:00",
    ],
  ])("is refused where it %s", async (_, definition, why) => {
    await made("one");
    const [status, code, ...fields] = await write("one", "draft", { definition });
    expect([status, code]).toEqual([400, "invalid_request"]);
    expect(fields).toContainEqual(expect.stringContaining(why));
    expect((await read("one")).versions).toMatchObject([{ definition: defined("number_left") }]);
  });

  it("may ask and watch for what is told of everyone in a flow ops made", async () => {
    await made("one");
    const falls = [{ id: "booked", happens: "next_visit_booked", next: "end" }];
    const definition = defined("number_left", { ...asks({ not: "questions_left" }), falls, leaves: ["person_lost"] });
    expect(await write("one", "draft", { definition })).toEqual([200]);
  });
});

it("refuses a wait into the night in a flow a release brought too", async () => {
  const { versions } = await read("after");
  const was = versions[0]?.definition ?? expect.fail();
  const steps = was.steps.map((step) =>
    step.id === "two_days" && step.kind === "wait" ? { ...step, until: { ...step.until, at: "06:00" } } : step,
  );
  expect(await write("after", "draft", { definition: { ...was, steps } })).toEqual([
    400,
    "invalid_request",
    "two_days ends outside 09:00 to 21:00",
  ]);
});

describe("a flow ops made, once it is in force", () => {
  it("has a start changed alone kept as a draft, asked of the flow that has it, and put in force", async () => {
    await made("one");
    await made("two", defined("no_show_ruled"));
    expect([await write("one", "publish"), await write("two", "publish")]).toEqual([[200], [200]]);
    const starts = ["no_show_ruled", "number_left"].map((event) => ({ event, often: "every_time" }));
    expect(await write("two", "draft", { definition: defined("no_show_ruled", { starts }) })).toEqual([200]);
    expect((await read("two")).versions).toHaveLength(2);
    expect(await write("two", "publish")).toEqual([409, "shares_start", "one"]);
    now = later(5);
    expect(await write("two", "publish", { others: { one: "off" } })).toEqual([200]);
    expect(await read("two")).toMatchObject({ on: true, version: 2 });
    expect(await flows()).toEqual([
      { id: "one", is_on: 0 },
      { id: "two", is_on: 1 },
    ]);
  });
});

describe("a flow switched on", () => {
  beforeEach(async () => {
    await made("one");
    expect(await write("one", "publish")).toEqual([200]);
    await made("two");
    now = later(10);
    expect(await write("two", "publish", { others: { one: "off" } })).toEqual([200]);
  });

  it("is asked of the flow that shares its start, and one write turns the one on and the other off", async () => {
    await leadAt(ONE, later(15));
    now = later(20);
    expect(await turn("one", true)).toEqual([409, "shares_start", "two"]);
    expect(await flows()).toContainEqual({ id: "one", is_on: 0 });
    expect(await turn("one", true, { others: { two: "off" } })).toEqual([200]);
    expect(await flows()).toEqual([
      { id: "one", is_on: 1 },
      { id: "two", is_on: 0 },
    ]);
    await leadAt(TWO, later(21));
    await looks(later(22));
    expect(await runs()).toEqual([
      { flow: "one", who: TWO },
      { flow: "two", who: ONE },
    ]);
    expect(await rows("SELECT action, subject_id AS flow FROM audit_log WHERE subject_kind = 'flow'")).toHaveLength(5);
  });

  it.each([false, true])(
    "takes nobody the other took meanwhile, though that is off by now (stopped: %s), and whoever neither took",
    async (stop_them) => {
      await leadAt(ONE, later(15));
      now = later(20);
      expect(await turn("two", false, { stop_them })).toEqual([200]);
      await leadAt(TWO, later(21));
      now = later(22);
      expect(await turn("one", true)).toEqual([200]);
      await looks(later(23));
      expect(await runs()).toEqual([
        { flow: "one", who: TWO },
        { flow: "two", who: ONE },
      ]);
    },
  );

  it("takes whoever came meanwhile by a start the other does not have", async () => {
    const BOTH = ["number_left", "messaged_us"].map((event) => ({ event, often: "every_time" }));
    now = later(20);
    await made("three", defined("number_left", { starts: BOTH }));
    expect(await write("three", "publish", { others: { two: "on" } })).toEqual([200]);
    now = later(30);
    expect(await turn("three", false)).toEqual([200]);
    await leadAt(ONE, later(31));
    await aLead(TWO, { source: "whatsapp", created_at: later(32).toISOString() });
    now = later(40);
    expect(await turn("three", true, { others: { two: "on" } })).toEqual([200]);
    await looks(later(41));
    expect(await runs()).toEqual([
      { flow: "three", who: TWO },
      { flow: "two", who: ONE },
    ]);
  });

  it("takes whoever came before the other was first published", async () => {
    now = later(20);
    expect(await turn("two", false)).toEqual([200]);
    await leadAt(ONE, later(21));
    now = later(30);
    await made("three");
    expect(await write("three", "publish")).toEqual([200]);
    await leadAt(TWO, later(31));
    now = later(40);
    expect(await turn("one", true, { others: { three: "on" } })).toEqual([200]);
    await looks(later(41));
    expect(await runs()).toEqual([
      { flow: "one", who: ONE },
      { flow: "three", who: TWO },
    ]);
  });

  it("takes nobody the other took by a version before the one it has now", async () => {
    await leadAt(ONE, later(15));
    now = later(20);
    expect(await write("two", "draft", { definition: defined("no_show_ruled") })).toEqual([200]);
    expect(await write("two", "publish")).toEqual([200]);
    await leadAt(TWO, later(21));
    now = later(30);
    expect(await turn("one", true)).toEqual([200]);
    await looks(later(31));
    expect(await runs()).toEqual([
      { flow: "one", who: TWO },
      { flow: "two", who: ONE },
    ]);
  });

  it("takes nobody the other took by a start this one has in it no more", async () => {
    await leadAt(ONE, later(15));
    now = later(20);
    expect(await write("one", "draft", { definition: defined("no_show_ruled") })).toEqual([200]);
    expect(await write("one", "publish")).toEqual([200]);
    now = later(30);
    expect(await turn("one", true)).toEqual([200]);
    await looks(later(31));
    expect(await runs()).toEqual([{ flow: "two", who: ONE }]);
  });

  it("takes whoever the other was not for", async () => {
    now = later(20);
    await made("three", defined("number_left", { only_for: ["fitted"] }));
    expect(await write("three", "publish", { others: { two: "off" } })).toEqual([200]);
    await leadAt(ONE, later(21));
    now = later(30);
    expect(await turn("one", true, { others: { three: "on" } })).toEqual([200]);
    await looks(later(31));
    expect(await runs()).toEqual([{ flow: "one", who: ONE }]);
  });

  it("leaves whoever is told of late to the flow that was on as they came", async () => {
    now = later(20);
    expect(await turn("one", true, { others: { two: "on" } })).toEqual([200]);
    await leadAt(ONE, later(15));
    await looks(later(21));
    expect(await runs()).toEqual([{ flow: "two", who: ONE }]);
  });

  it("goes on though whoever started the other cannot be entered", async () => {
    await leadAt(ONE, later(15));
    now = later(20);
    await run(
      "CREATE TRIGGER no_entry BEFORE INSERT ON flow_runs WHEN NEW.flow_id = 'two' BEGIN SELECT RAISE(ABORT, 'no entry'); END",
    );
    try {
      expect(await turn("one", true, { others: { two: "off" } })).toEqual([200]);
    } finally {
      await run("DROP TRIGGER no_entry");
    }
    expect(await flows()).toEqual([
      { id: "one", is_on: 1 },
      { id: "two", is_on: 0 },
    ]);
  });

  it("is not done on a choice about a flow that is off by now", async () => {
    now = later(20);
    await turn("two", false);
    expect(await turn("one", true, { others: { two: "off" } })).toEqual([409, "superseded"]);
    expect(await flows()).toContainEqual({ id: "one", is_on: 0 });
  });
});

describe("a flow switched off", () => {
  it("has whoever started it just before in it, or stopped with the rest", async () => {
    await made("one");
    await made("two", defined("messaged_us"));
    await write("one", "publish");
    await write("two", "publish");
    await leadAt(ONE, later(1));
    await aLead(TWO, { source: "whatsapp", created_at: later(1).toISOString() });
    now = later(2);
    expect([await turn("one", false), await turn("two", false, { stop_them: true })]).toEqual([[200], [200]]);
    now = later(3);
    expect(await turn("two", true)).toEqual([200]);
    await looks(later(4));
    expect(await rows("SELECT flow_id AS flow, outcome FROM flow_runs ORDER BY flow_id")).toEqual([
      { flow: "one", outcome: null },
      { flow: "two", outcome: "left" },
    ]);
  });

  it("is not switched before its first publish", async () => {
    await made("one");
    expect(await turn("one", true)).toEqual([409, "not_changeable"]);
    expect(await flows()).toEqual([{ id: "one", is_on: 0 }]);
  });

  it("still counts whoever started it before another took its start, though they are entered later", async () => {
    await aTechnician({ id: "t1" });
    await run("UPDATE flows SET begins_at = ?1 WHERE id = 'after'", later(-600).toISOString());
    const demo = (who: string, at: Date) =>
      aVisit({
        ...{ person_id: who, type: "consultation", status: "completed", technician_id: "t1" },
        ...{ window_start: later(-120).toISOString(), synced_at: at.toISOString() },
      });
    await demo(ONE, later(-30));
    await made("two", defined("demo_done"));
    expect(await write("two", "publish", { others: { after: "off" } })).toEqual([200]);
    await demo(TWO, later(5));
    now = later(10);
    const shown = await (await request(ops, "/api/flows/after")).json<{ flow: { in_it: number } }>();
    expect(shown.flow.in_it).toBe(1);
    await serve([AFTER_DEMO], later(8 * 60));
    expect(await rows("SELECT person_id AS who FROM flow_runs WHERE flow_id = 'after'")).toEqual([{ who: ONE }]);
  });

  it("keeps whoever it took as it went on again, though it had lost that start by then", async () => {
    await made("one");
    await made("two");
    expect(await write("one", "publish")).toEqual([200]);
    now = later(1);
    expect(await write("two", "publish", { others: { one: "off" } })).toEqual([200]);
    now = later(5);
    expect(await turn("two", false)).toEqual([200]);
    await leadAt(ONE, later(10));
    now = later(20);
    expect(await write("two", "draft", { definition: defined("messaged_us") })).toEqual([200]);
    expect(await write("two", "publish")).toEqual([200]);
    now = later(30);
    expect(await turn("two", true)).toEqual([200]);
    await looks(later(31));
    now = later(40);
    expect(await turn("one", true)).toEqual([200]);
    await looks(later(41));
    expect(await runs()).toEqual([{ flow: "two", who: ONE }]);
  });

  it("took nothing after it, so a visit it once held, moved since, is taken by one on again", async () => {
    await run("UPDATE flows SET begins_at = ?1", later(-600).toISOString());
    await aTechnician({ id: "t1" });
    const [was_start, now_start] = [later(30 * 60).toISOString(), later(31 * 60).toISOString()];
    const visit = { id: "v", person_id: ONE, technician_id: "t1", window_start: was_start };
    await aVisit({ ...visit, first_seen_at: later(-300).toISOString() });
    await made("one", defined("visit_moved"));
    expect(await write("one", "publish", { others: { moves: "on", day: "on" } })).toEqual([200]);
    now = later(5);
    expect(await turn("one", false)).toEqual([200]);
    now = later(10);
    expect(await turn("day", false, { stop_them: true })).toEqual([200]);
    const moved = { kind: "moved", notice: "free", was_start, now_start, created_at: later(15).toISOString() } as const;
    await writeRow("visit_changes", { id: "c", appointment_id: "v", person_id: ONE, ...moved }, {});
    await run("UPDATE appointments SET window_start = ?1 WHERE id = 'v'", now_start);
    now = later(20);
    expect(await turn("one", true, { others: { moves: "on" } })).toEqual([200]);
    await looks(later(21));
    expect(await rows("SELECT flow_id AS flow, outcome FROM flow_runs ORDER BY flow_id")).toEqual([
      { flow: "day", outcome: "left" },
      { flow: "one", outcome: null },
    ]);
  });

  it.each([
    ["as they are", 0],
    ["brought forward since", 5],
  ])("keeps whoever's free visits it had ending, their reminder's days %s", async (_, sooner) => {
    await run("UPDATE flows SET begins_at = ?1", later(-90 * 24 * 60).toISOString());
    const ending = (who: string, days: number) =>
      grantCredits(env.DB, {
        ...{ personId: who, visits: 1, source: "ops", sourceId: who, now: later(-60 * 24 * 60) },
        expiresAt: new Date(NOW.getTime() + (CREDIT_REMINDER_DAYS.first + days) * 86_400_000),
      }).run();
    const before = "33333333-3333-4333-8333-333333333333";
    await aPerson({ id: before });
    // Their day began before the switch, though a flow ops made counts it from the reminder's hour, after it.
    await ending(before, 0);
    await ending(ONE, 1);
    await ending(TWO, 2);
    await made("two", defined("credits_ending"));
    expect(await write("two", "publish", { others: { credits: "off" } })).toEqual([200]);
    await looks(new Date("2026-09-21T13:17:00.000Z"));
    await looks(new Date("2026-09-22T13:17:00.000Z"));
    now = new Date("2026-09-22T14:00:00.000Z");
    expect(await turn("credits", true, { others: { two: "off" } })).toEqual([200]);
    const creditReminderDays = { ...CREDIT_REMINDER_DAYS, first: CREDIT_REMINDER_DAYS.first + sooner };
    await serve([CREDITS_ENDING], new Date("2026-09-23T13:00:00.000Z"), { figures: { creditReminderDays } });
    const taken = await rows(
      "SELECT DISTINCT flow_id AS flow, person_id AS who FROM flow_runs ORDER BY flow_id, person_id",
    );
    expect(taken).toEqual([
      { flow: "credits", who: TWO },
      { flow: "credits", who: before },
      { flow: "two", who: ONE },
    ]);
  });

  it("keeps whoever's free visits it had ending, where it went off before the other was published", async () => {
    await run("UPDATE flows SET begins_at = ?1", later(-90 * 24 * 60).toISOString());
    const expiresAt = new Date(NOW.getTime() + CREDIT_REMINDER_DAYS.first * 86_400_000);
    const granted = { visits: 1, source: "ops", sourceId: "today", now: later(-60 * 24 * 60), expiresAt } as const;
    await grantCredits(env.DB, { personId: ONE, ...granted }).run();
    expect(await turn("credits", false)).toEqual([200]);
    now = later(30);
    await made("two", defined("credits_ending"));
    expect(await write("two", "publish", { others: {} })).toEqual([200]);
    // The day's hour comes after the publish, by which a flow ops made counts it.
    await looks(new Date("2026-09-21T13:17:00.000Z"));
    expect(await rows("SELECT flow_id AS flow, person_id AS who FROM flow_runs")).toEqual([
      { flow: "credits", who: ONE },
    ]);
  });

  describe("by a day that is worked out", () => {
    const endingToday = () =>
      grantCredits(env.DB, {
        ...{ personId: ONE, visits: 1, source: "ops", sourceId: "today", now: later(-60 * 24 * 60) },
        expiresAt: new Date(NOW.getTime() + CREDIT_REMINDER_DAYS.first * 86_400_000),
      }).run();
    const inOps = () => rows("SELECT flow_id AS flow, person_id AS who FROM flow_runs WHERE flow_id <> 'credits'");
    /** Ten past five, and seventeen minutes past, when the hour's look is. */
    const [SWITCHED, LOOKED] = [later(310), later(317)];

    it("keeps whoever came at ops' own hour, though it goes off before its next look", async () => {
      await run(
        "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('reminder_hour', '17', 'ops', ?1)",
        later(-600).toISOString(),
      );
      await endingToday();
      for (const id of ["one", "two"]) await made(id, defined("credits_ending"));
      expect(await write("one", "publish", { others: { credits: "on" } })).toEqual([200]);
      now = SWITCHED;
      expect(await write("two", "publish", { others: { credits: "on", one: "off" } })).toEqual([200]);
      await looks(LOOKED, 17);
      expect(await inOps()).toEqual([{ flow: "one", who: ONE }]);
    });

    it("keeps whom it took, though it is on without that start as another is published with it", async () => {
      await endingToday();
      for (const id of ["one", "two"]) await made(id, defined("credits_ending"));
      expect(await write("one", "publish", { others: { credits: "on" } })).toEqual([200]);
      await looks(later(407));
      now = later(410);
      expect(await write("one", "draft", { definition: defined("no_show_ruled") })).toEqual([200]);
      expect(await write("one", "publish", { others: {} })).toEqual([200]);
      now = later(420);
      expect(await write("two", "publish", { others: { credits: "on" } })).toEqual([200]);
      // Their day is tomorrow by the figure ops lower since.
      const creditReminderDays = { ...CREDIT_REMINDER_DAYS, first: CREDIT_REMINDER_DAYS.first - 1 };
      await looks(later(407 + 24 * 60), 18, { ...FIGURES, creditReminderDays });
      expect(await inOps()).toEqual([{ flow: "one", who: ONE }]);
    });

    it("leaves whom it took to one ops kept on beside it, published again since", async () => {
      await run("UPDATE flows SET begins_at = ?1", later(-90 * 24 * 60).toISOString());
      await endingToday();
      await made("two", defined("credits_ending"));
      expect(await write("two", "publish", { others: { credits: "on" } })).toEqual([200]);
      await serve([CREDITS_ENDING], later(365));
      expect(await rows("SELECT flow_id AS flow, person_id AS who FROM flow_runs")).toEqual([
        { flow: "credits", who: ONE },
      ]);
      now = later(366);
      const longer = { ...DAY, until: { after: "trigger", by: { days: 2 } } };
      expect(
        await write("two", "draft", { definition: defined("credits_ending", { steps: [longer, QUIET, END] }) }),
      ).toEqual([200]);
      expect(await write("two", "publish", { others: {} })).toEqual([200]);
      await looks(new Date("2026-09-21T13:17:00.000Z"));
      expect(await inOps()).toEqual([{ flow: "two", who: ONE }]);
    });
  });

  it("is not taken from again by one that knows the same person by another record", async () => {
    await run("UPDATE flows SET begins_at = ?1 WHERE id = 'own'", later(-600).toISOString());
    const marked = async (who: string, minutes: number) => {
      const at = later(minutes);
      await run(
        "INSERT INTO current_patches (id, person_id, kind, recorded_at) VALUES (?1, ?2, 'mono', ?3)",
        `patch-${who}`,
        who,
        at.toISOString(),
      );
      await run(
        `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
         VALUES (?1, ?2, ?1, 'own_patch_welcome', 'person', ?1, 'sent', ?2)`,
        who,
        new Date(at.getTime() + 5).toISOString(),
      );
    };
    await made("two", defined("own_patch_marked"));
    expect(await write("two", "publish", { others: { own: "off" } })).toEqual([200]);
    await marked(ONE, 5);
    now = later(10);
    expect(await turn("own", true, { others: { two: "off" } })).toEqual([200]);
    await marked(TWO, 15);
    now = later(20);
    expect(await turn("two", true, { others: { own: "off" } })).toEqual([200]);
    await looks(later(21));
    await serve([OWN_PATCH_NUDGE], later(15 * 24 * 60));
    expect(await runs()).toEqual([
      { flow: "own", who: TWO },
      { flow: "two", who: ONE },
    ]);
  });

  it.each(["on", "off"])(
    "is taken over from by one a release brought, which has yet to enter who came, and each is in one alone (%s)",
    async (after) => {
      await aTechnician({ id: "t1" });
      await run("UPDATE flows SET begins_at = ?1 WHERE id = 'after'", later(-600).toISOString());
      const demo = (who: string, at: Date) =>
        aVisit({
          ...{ person_id: who, type: "consultation", status: "completed", technician_id: "t1" },
          ...{ window_start: later(-120).toISOString(), synced_at: at.toISOString() },
        });
      await made("two", defined("demo_done"));
      expect(await write("two", "publish", { others: { after: "off" } })).toEqual([200]);
      await demo(ONE, later(5));
      now = later(10);
      expect(await turn("after", true, { others: { two: "off" } })).toEqual([200]);
      await demo(TWO, later(15));
      now = later(20);
      expect(await turn("two", true, { others: { after } })).toEqual([200]);
      await looks(later(21));
      await serve([AFTER_DEMO], later(8 * 60));
      expect(await runs()).toEqual([
        { flow: "after", who: TWO },
        { flow: "two", who: ONE },
      ]);
    },
  );
});
