// All that reads a call made to us (docs/decisions/0470-calls-to-us.md): the Timeline, the chat, the Leads list, Care's
// tasks, those who review it, its week, the export, and what a merge does with it.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { callWeek, weekOf } from "../../../src/domain/calls/call-weeks.ts";
import { callsToReview, callToReview } from "../../../src/domain/calls/reviewing-calls.ts";
import { snoozedNow } from "../../../src/domain/ops/task-snoozes.ts";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import { indiaDate } from "../../../src/lib/india-time.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { IMRAN, technician, visit } from "../booking/client-booking-fixtures.ts";
import { aHold } from "../fixtures/index.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, request } from "../helpers.ts";
import { KEPT, merge, MERGED, twoRecords } from "../merging/merged.ts";
import { post } from "../ops/staff-fixtures.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { keptToUs, heardToUs, TALK } from "./kept-to-us.ts";
import { approve } from "./made-up-agents.ts";
import { after, MOBILE, PERSON, run } from "./someone-to-call.ts";

const CHAT = "66666666-6666-4666-8666-666666666601";
const FIRST = "77777777-7777-4777-8777-777777777701";
const AGAIN = "77777777-7777-4777-8777-777777777702";
const CARE = [{ team: "care", cities: null }];
let version = 0;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
  await approve("calls_to_us", {
    finds: [{ key: "needed", name: "What they needed", type: "words" }],
    scorecard: [{ key: "heard", question: "Did it hear them out?", yes_when: "It did" }],
    ...{ never: ["Said a price"], low_below: 70 },
  });
  version =
    (await env.DB.prepare("SELECT MAX(version) AS v FROM call_kind_versions WHERE kind_id = 'calls_to_us'").first(
      "v",
    )) ?? 0;
});

type Told = { readonly kind: string; readonly id: string; readonly [field: string]: unknown };
const ops = (minutes = 0) => appFor("local", fakeDependencies({ now: () => after(minutes) }), {}, "ops");
const timeline = async (personId = PERSON) =>
  (await (await request(ops(), `/api/clients/${personId}/timeline`)).json<{ lines: Told[] }>()).lines;
const tasksOf = async (minutes = 30) =>
  (await outstandingTasks(env.DB, after(minutes), TASK_SLA_HOURS)).tasks.map(({ group, id }) => [group, id]);

describe("on their page", () => {
  it("is one line, with what it came to, what it found out and the task it left", async () => {
    await keptToUs(FIRST, { answers: '{"needed":"A bill"}', kind_version: version, told_problem: 1 });
    expect(await timeline()).toEqual([
      {
        ...{ kind: "call_to_us", id: FIRST, at: after(0).toISOString(), by: { side: "client", name: null } },
        ...{ result: "done", text: "Asked how it is fitted", seconds: 40, passed: null, told_problem: true },
        ...{ new_lead: false, found: [{ name: "What they needed", type: "words", answer: "A bill" }] },
        led_to: [{ group: "told_problem", open: true }],
        visit: null,
      },
    ]);
  });

  it("gives what was said, and in whose voice, and nothing of it on another's page", async () => {
    await keptToUs(FIRST, { kind_version: version });
    const said = (person: string) => request(ops(), `/api/clients/${person}/calls/${FIRST}/transcript`);
    expect(await (await said(PERSON)).json()).toEqual({ turns: TALK, voice: "asha" });
    // A version kept with no voice is in the first there is.
    await env.DB.prepare("UPDATE call_kind_versions SET shape = json_set(shape, '$.voice', NULL)").run();
    expect(await (await said(PERSON)).json()).toEqual({ turns: TALK, voice: "sia" });
    await insertPerson(KEPT, "+919810000074", "Rohan Mehta");
    expect((await said(KEPT)).status).toBe(404);
    expect(await timeline(KEPT)).toEqual([]);
  });

  it("says a call made a new lead, in the one line there is of how they reached us", async () => {
    await keptToUs(FIRST);
    await run(
      "INSERT INTO leads (id, person_id, source, created_at, request_id) VALUES (?1, ?2, 'phone', ?3, 'r')",
      ...[FIRST, PERSON, after(1).toISOString()],
    );
    expect((await timeline()).map(({ kind, new_lead }) => [kind, new_lead])).toEqual([["call_to_us", true]]);
  });

  it("stands in their chat among what was written, and the Leads list says they called", async () => {
    await keptToUs(FIRST);
    await run(
      "INSERT INTO leads (id, person_id, source, created_at, request_id) VALUES (?1, ?2, 'phone', ?3, 'r')",
      ...[FIRST, PERSON, after(1).toISOString()],
    );
    const found = await post(ops(60), "/api/leads/find", {});
    expect((await found.json<{ leads: { last: unknown }[] }>()).leads).toMatchObject([
      { last: { kind: "called", at: after(0).toISOString() } },
    ]);
    const [opened, wrote] = [after(-30).toISOString(), after(20).toISOString()];
    await run(
      `INSERT INTO conversations (id, person_id, mobile_e164, opened_at, last_message_at, created_at, updated_at)
       VALUES (?5, ?1, ?2, ?3, ?4, ?3, ?4)`,
      ...[PERSON, MOBILE, opened, wrote, CHAT],
    );
    for (const [id, text, at] of [
      ["m-1", "Hello", opened],
      ["m-2", "Any news?", wrote],
    ] as const)
      await run(
        `INSERT INTO chat_messages (id, conversation_id, direction, author, text, sent_at, created_at)
         VALUES (?1, ?4, 'in', 'client', ?2, ?3, ?3)`,
        ...[id, text, at, CHAT],
      );
    const { items } = await (await request(ops(), `/api/conversations/${CHAT}`)).json<{ items: Told[] }>();
    expect(items.map(({ kind, text }) => [kind, text])).toEqual([
      ["in", "Hello"],
      ["call_to_us", "Asked how it is fitted"],
      ["in", "Any news?"],
    ]);
    await run(
      "UPDATE calls SET result = 'asked_not_to_be_called', call_back_at = ?2 WHERE id = ?1",
      ...[FIRST, after(1).toISOString()],
    );
    const left = await (await request(ops(), `/api/conversations/${CHAT}`)).json<{ items: Told[] }>();
    expect([items[1]?.led_to, left.items[1]?.led_to]).toEqual([[], [{ group: "asked_for_person", open: true }]]);
  });

  it("says in the chat which visit it booked and what they were told late, as the Timeline does", async () => {
    await technician(IMRAN, "Imran Qureshi", "IQ");
    await keptToUs(FIRST, { answers: "{}", kind_version: version });
    await run(
      `INSERT INTO conversations (id, person_id, mobile_e164, opened_at, last_message_at, created_at, updated_at)
       VALUES (?4, ?1, ?2, ?3, ?3, ?3, ?3)`,
      ...[PERSON, MOBILE, after(0).toISOString(), CHAT],
    );
    const [had, asked] = ["2026-10-09T06:00:00.000Z", "2026-10-10T06:00:00.000Z"];
    const id = await visit(PERSON, "consultation", "scheduled", had, IMRAN);
    const hold = { person_id: PERSON, technician_id: IMRAN, starts_at: had, confirmed_at: after(1).toISOString() };
    await aHold({ ...hold, state: "booked", appointment_id: id, call_id: FIRST });
    await run(
      "INSERT INTO late_yeses (call_id, what, starts_at, asked_at) VALUES (?1, 'demo', ?2, ?3)",
      ...[FIRST, asked, after(2).toISOString()],
    );
    const came = {
      led_to: [{ group: "told_booked", open: true }],
      visit: { did: "booked", type: "consultation", starts_at: had, cancelled: false },
    };
    const callIn = (lines: readonly Told[]) => lines.find(({ kind }) => kind === "call_to_us");
    const chat = await (await request(ops(30), `/api/conversations/${CHAT}`)).json<{ items: Told[] }>();
    const page = await (await request(ops(30), `/api/clients/${PERSON}/timeline`)).json<{ lines: Told[] }>();
    expect(callIn(chat.items)).toMatchObject(came);
    expect(callIn(page.lines)).toMatchObject(came);
  });
});

describe("what it leaves Care", () => {
  it.each([
    ["a person asked for", { result: "asked_for_person" }, ["asked_for_person"]],
    ["a pass nobody took", { result: "asked_for_person", passed: "missed" }, ["asked_for_person"]],
    ["a pass Care took", { result: "asked_for_person", passed: "taken" }, []],
    ["a problem, though Care took it", { told_problem: 1, passed: "taken" }, ["told_problem"]],
    ["a person and a problem", { result: "asked_for_person", told_problem: 1 }, ["asked_for_person", "told_problem"]],
    ["what nobody can tell", { result: "failed" }, ["call_not_known"]],
    ["a stop with a problem", { result: "asked_not_to_be_called", told_problem: 1 }, []],
    [
      "a stop left to Care",
      { result: "asked_not_to_be_called", call_back_at: after(1).toISOString() },
      ["asked_for_person"],
    ],
    ["a word and no more", { result: "hung_up", seconds: 3, transcript: "[]", note: null }, []],
    ["nothing asked", {}, []],
  ] as const)("is the tasks of %s", async (_, call, groups) => {
    await keptToUs(FIRST, call);
    expect((await tasksOf()).map(([group]) => group).sort()).toEqual([...groups]);
  });

  it("is one task of two calls, due by the time they gave", async () => {
    const back = after(90).toISOString();
    await keptToUs(FIRST, { result: "asked_for_person" });
    await keptToUs(AGAIN, { result: "call_later", call_back_at: back, note: "Call at half past one", at: 10 });
    const { tasks } = await outstandingTasks(env.DB, after(30), TASK_SLA_HOURS);
    expect(tasks).toMatchObject([
      { group: "asked_for_person", id: FIRST, facts: { note: "Call at half past one", to_us: true } },
    ]);
    expect(JSON.stringify(tasks)).toContain(back);
  });

  const DAY = 24 * 60;
  it.each([
    ["one time, days ahead", [[3 * DAY]], 3 * DAY],
    ["no time", [[null]], 1 + 4 * 60],
    ["two times, the later asked for first", [[3 * DAY], [2 * DAY]], 2 * DAY],
    ["no time, then one days ahead", [[null], [3 * DAY]], 1 + 4 * 60],
    ["a time days ahead, then none a day later", [[3 * DAY], [null, DAY]], DAY + 1 + 4 * 60],
  ] as const)("has Care call one who asked for a person by when they asked: %s", async (_, calls, due) => {
    for (const [index, [back, at = index * 10]] of calls.entries())
      await keptToUs([FIRST, AGAIN][index] ?? "", {
        ...{ result: "asked_for_person", at },
        ...{ call_back_at: back === null ? after(at + 1).toISOString() : after(back).toISOString() },
      });
    const { tasks } = await outstandingTasks(env.DB, after(DAY + 30), TASK_SLA_HOURS);
    expect(tasks.map(({ id, due: by, since }) => [id, by, since])).toEqual([
      [FIRST, after(due).toISOString(), after(1).toISOString()],
    ]);
  });

  it("is on the board where they call again after the task of the first has lapsed", async () => {
    const days = 70 * 24 * 60;
    await keptToUs(FIRST, { told_problem: 1 });
    await keptToUs(AGAIN, { told_problem: 1, at: days });
    const board = await request(ops(days + 60), "/api/tasks");
    const { lapsed, groups } = await board.json<{
      lapsed: number;
      groups: { group: string; tasks: { id: string }[] }[];
    }>();
    expect(lapsed).toBe(1);
    expect(groups.map(({ group, tasks }) => [group, tasks.map(({ id }) => id)])).toEqual([["told_problem", [AGAIN]]]);
  });

  it("comes back from a snooze once they call about it again, however late that is read, and may be snoozed again", async () => {
    const asleep = async () => [...(await snoozedNow(env.DB, after(60))).keys()].length;
    const snooze = (at: number) =>
      run(
        `INSERT OR REPLACE INTO task_snoozes (task_group, subject_id, episode, task_since, until, snoozed_by, snoozed_at)
         VALUES ('told_problem', ?1, '', ?2, ?3, 'neha@example.com', ?4)`,
        ...[FIRST, after(1).toISOString(), after(900).toISOString(), after(at).toISOString()],
      );
    await keptToUs(FIRST, { told_problem: 1 });
    await snooze(5);
    expect(await asleep()).toBe(1);
    // Another matter, which has a task of its own.
    await keptToUs("another", { result: "asked_for_person", at: 6 });
    expect(await asleep()).toBe(1);
    // It ended before the snooze, and was read after it.
    await keptToUs(AGAIN, { told_problem: 1, at: 2, read: 20 });
    expect(await asleep()).toBe(0);
    await snooze(30);
    expect(await asleep()).toBe(1);
  });

  it("has one nobody can name with no name, which closes by hand, and one with a name does not", async () => {
    await run(
      `INSERT INTO calls_to_us (id, provider, provider_call_id, heard_at, settled_at, maybe_erased)
       VALUES (?1, 'bolna', 'x', ?2, ?2, 1)`,
      ...[AGAIN, after(0).toISOString()],
    );
    await keptToUs(FIRST, { result: "failed" });
    const close = (id: string) => post(ops(30), `/api/tasks/call_not_known/${id}/close`, { reason: "Deleted there" });
    expect((await close(FIRST)).status).toBe(404);
    expect((await close(AGAIN)).ok).toBe(true);
    expect(await env.DB.prepare("SELECT reason FROM task_closures").first()).toEqual({ reason: null });
    expect(await env.DB.prepare("SELECT reason FROM task_exits WHERE how = 'closed'").first()).toEqual({
      reason: null,
    });
    expect(await tasksOf()).toEqual([["call_not_known", FIRST]]);
  });
});

describe("to those who review and count it", () => {
  it("waits for its team, with what it came to, and is one of its week", async () => {
    const judged = JSON.stringify({ lines: { heard: "no" }, broken: [] });
    await keptToUs(FIRST, { kind_version: version, score_now: 0, judged, passed: "missed" });
    expect(await callsToReview(env.DB, CARE, "waiting")).toMatchObject({ waiting: 1 });
    expect(await callToReview(env.DB, CARE, FIRST)).toMatchObject({
      to_us: { passed: "missed", told_problem: false, new_lead: false },
    });
    const { kinds } = await callWeek(env.DB, CARE, { week: weekOf(indiaDate(after(0))), now: after(60) });
    expect(kinds).toMatchObject([{ placed: 1, answered: 1 }]);
  });

  it("counts none they hung up, and still one of ours with no result yet", async () => {
    await keptToUs(FIRST, { kind_version: version, result: "hung_up", seconds: 3 });
    await run("INSERT INTO flows (id, name, position, is_on, locked, step_locks) VALUES ('f', 'F', 90, 1, 0, '{}')");
    await run(
      `INSERT INTO calls (id, person_id, flow_id, flow_step, flow_version, state, tries, tries_most, due_at, placed_at,
         provider, provider_call_id, kind_id, kind_version, created_at)
       VALUES ('ours', ?1, 'f', 'first', 1, 'placed', 1, 2, ?2, ?2, 'bolna', 'ours', 'calls_to_us', ?3, ?2)`,
      ...[PERSON, after(0).toISOString(), version],
    );
    const { kinds } = await callWeek(env.DB, CARE, { week: weekOf(indiaDate(after(0))), now: after(60) });
    expect(kinds).toMatchObject([{ placed: 1, answered: 0 }]);
  });
});

describe("as their record", () => {
  it("is in their export, named as their call to us, and one not read yet is not", async () => {
    await keptToUs(FIRST, { result: "hung_up" });
    await heardToUs(AGAIN, MOBILE);
    const { calls } = (await readPersonData(env.DB, env.BACKUPS, PERSON)) as { calls: Record<string, unknown>[] };
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ name: "Your call to us", result: "hung_up" });
  });

  it("goes with their record as it is merged, both calls about one thing one task there", async () => {
    await twoRecords();
    await keptToUs(FIRST, { person_id: MERGED, told_problem: 1 });
    await keptToUs(AGAIN, { person_id: KEPT, told_problem: 1, at: 5 });
    await merge();
    expect((await timeline(KEPT)).filter(({ kind }) => kind === "call_to_us").map(({ id }) => id)).toEqual([
      AGAIN,
      FIRST,
    ]);
    expect((await tasksOf()).filter(([group]) => group === "told_problem")).toEqual([["told_problem", FIRST]]);
  });
});
