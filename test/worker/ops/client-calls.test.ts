// A call with a client, logged on their page (src/routes/ops/client-calls.ts): kept on their record, and closing the
// call tasks it dealt with. NOW is Monday 21 September 2026, 12 noon in India. Nobody here is real.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { closedByCallStatements } from "../../../src/domain/ops/task-closures.ts";
import type { App } from "../../../src/http/context.ts";
import { aLead, aTechnician, aVisit } from "../fixtures/index.ts";
import { AT, writeRow } from "../fixtures/rows.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, request } from "../helpers.ts";
import { PERSON, REFERRED, person } from "./ops-tasks-fixtures.ts";
import { enforce, listStaff, opsAs, person as staffPerson, post } from "./staff-fixtures.ts";

const YESTERDAY = "2026-09-20T04:30:00.000Z";
const TODAY_AT_TEN = "2026-09-21T04:30:00.000Z";

let ops: App;

interface Board {
  groups: { group: string; tasks: { id: string }[] }[];
}

const open = async (who = PERSON): Promise<string[]> => {
  const board = await (await request(ops, `/api/tasks?person=${who}`)).json<Board>();
  return board.groups.flatMap(({ group, tasks }) => tasks.map(({ id }) => `${group}:${id}`)).sort();
};

const call = (body: unknown, by = ops, who = PERSON) => post(by, `/api/clients/${who}/calls`, body);

async function lowRating(who: string): Promise<string> {
  const { id = "" } = await aVisit({ person_id: who, window_start: YESTERDAY, status: "completed", type: "service" });
  await writeRow("visit_ratings", { appointment_id: id, person_id: who, stars: 2, low: 1, created_at: YESTERDAY }, {});
  return id;
}

async function recalled(who: string, id: string, raisedAt: string): Promise<void> {
  const fitted = { fitted_at: "2026-08-01", replacement_due_at: "2027-01-28", synced_at: AT };
  await env.DB.prepare(
    `INSERT OR IGNORE INTO consumables (code, name, unit, unit_cost, created_at, updated_at)
     VALUES ('hs1', 'Essential 8x10 1B', 'piece', 1200000, ?1, ?1)`,
  )
    .bind(AT)
    .run();
  await writeRow("pieces", { id, fsm_id: id, person_id: who, piece_code: `MM-ESS-${id}-B`, ...fitted }, {});
  await writeRow("stock_lots", { id, consumable_code: "hs1", lot_code: `MHI-${id}`, received_at: AT }, {});
  const recall = { id, number: Number(id), lot_id: id, reason: "Shedding", raised_by: "ops@localhost" };
  await writeRow("recalls", { ...recall, raised_at: raisedAt }, {});
  await writeRow("recall_pieces", { recall_id: id, piece_id: id, due_before: "2027-01-28" }, {});
}

/** Makes them a client: a service of theirs done. */
const serviced = (who: string) =>
  aVisit({ person_id: who, window_start: YESTERDAY, status: "completed", type: "service" });

async function notBegun(who: string): Promise<string> {
  await aTechnician({ id: "t-late" });
  return (await aVisit({ person_id: who, technician_id: "t-late", window_start: TODAY_AT_TEN })).id ?? "";
}

beforeEach(async () => {
  captureLogs();
  ops = appFor("local", fakeDependencies(), {}, "ops");
  await markDatabase();
  await person(PERSON, "Rohit Malhotra", "+919810000001");
  await person(REFERRED, "Vikram Sethi", "+919810000002");
});

it("keeps a call that reached them, and closes the tasks it dealt with and no other", async () => {
  const rated = await lowRating(PERSON);
  await lowRating(REFERRED);
  const late = await notBegun(PERSON);
  await recalled(PERSON, "1", YESTERDAY);
  const theirs = await open(REFERRED);
  expect(await open()).toEqual(
    expect.arrayContaining([`low_rating:${rated}`, `recall_call:${PERSON}`, `visit_not_begun:${late}`]),
  );

  const tasks = [
    { group: "recall_call", id: PERSON },
    { group: "visit_not_begun", id: late },
  ];
  const logged = await call({ outcome: "spoke", note: "Wants a Saturday.", tasks });

  expect(logged.status).toBe(204);
  const left = await open();
  expect(left).toContain(`low_rating:${rated}`);
  expect(left.filter((each) => /^(recall_call|visit_not_begun)/u.test(each))).toEqual([]);
  expect(await open(REFERRED)).toEqual(theirs);
  const kept = await env.DB.prepare("SELECT person_id, way, outcome, note, logged_by FROM lead_contacts").all();
  const by = "ops@localhost";
  expect(kept.results).toEqual([
    { person_id: PERSON, way: "call", outcome: "spoke", note: "Wants a Saturday.", logged_by: by },
  ]);
  const exits = await env.DB.prepare("SELECT task_group, how, closed_by FROM task_exits ORDER BY task_group").all();
  expect(exits.results).toEqual([
    { task_group: "recall_call", how: "call_logged", closed_by: by },
    { task_group: "visit_not_begun", how: "call_logged", closed_by: by },
  ]);
});

async function assistantCalled(came: object): Promise<void> {
  await serviced(PERSON);
  const step = { flow_id: "credits", flow_step: "first", flow_version: 1, tries: 1, tries_most: 2 };
  const when = { due_at: YESTERDAY, placed_at: YESTERDAY, created_at: YESTERDAY };
  await writeRow("calls", { id: "call-1", person_id: PERSON, provider: "ours", ...step, ...when, ...came }, {});
}

it.each([
  // Ten in the morning: the same afternoon.
  ["asked_for_person", { state: "ended", ended_at: YESTERDAY, result: "asked_for_person" }, "2026-09-20T08:30:00.000Z"],
  // A day from when nobody could say, half an hour after a call that got no answer and a day after one that did.
  ["call_not_known", { state: "placing" }, "2026-09-21T05:00:00.000Z"],
  ["call_not_known", { state: "placed", provider_call_id: "theirs-1" }, "2026-09-22T04:30:00.000Z"],
])("gives Care the number to call for %s, and the time to do it in", async (group, came, due) => {
  await assistantCalled(came);
  const board = await (
    await request(ops, `/api/tasks?person=${PERSON}`)
  ).json<{ groups: { group: string; tasks: { due: string; person: { mobile?: string } }[] }[] }>();
  expect(board.groups.map((each) => [each.group, each.tasks[0]?.due, each.tasks[0]?.person.mobile])).toEqual([
    [group, due, expect.stringMatching(/^\+91/)],
  ]);
});

it.each([
  ["asked_for_person", { state: "ended", ended_at: YESTERDAY, result: "asked_for_person" }],
  ["call_not_known", { state: "placing" }],
])("closes what our assistant's call left Care to do: %s", async (group, came) => {
  await assistantCalled(came);
  expect(await open()).toEqual([`${group}:call-1`]);
  expect((await call({ outcome: "no_answer" })).status).toBe(204);
  expect(await open()).toEqual([`${group}:call-1`]);
  expect((await call({ outcome: "spoke", tasks: [{ group, id: "call-1" }] })).status).toBe(204);
  expect(await open()).toEqual([]);
  const kept = await env.DB.prepare("SELECT task_group, subject_id, reason FROM task_closures").all();
  expect(kept.results).toEqual([{ task_group: group, subject_id: "call-1", reason: null }]);
});

it("raises a recall call again for a recall after the call, which another call closes", async () => {
  await serviced(PERSON);
  await recalled(PERSON, "1", YESTERDAY);
  const tasks = [{ group: "recall_call", id: PERSON }];
  await call({ outcome: "spoke", tasks });
  expect(await open()).toEqual([]);
  await env.DB.prepare("UPDATE task_closures SET closed_at = '2026-09-20T05:00:00.000Z'").run();
  await recalled(PERSON, "2", "2026-09-20T06:00:00.000Z");
  expect(await open()).toEqual([`recall_call:${PERSON}`]);
  await call({ outcome: "spoke", tasks });
  expect(await open()).toEqual([]);
});

it("keeps a colleague's closing written since the board was read, and closes over one from before the task", async () => {
  const task = { group: "recall_call", id: PERSON, since: YESTERDAY } as const;
  const by = {
    actor: { kind: "staff", id: "care@maneman.test" },
    requestId: "r-1",
    now: new Date(TODAY_AT_TEN),
  } as const;
  const closing = { task_group: task.group, subject_id: task.id, closed_by: "ravi@maneman.test" };
  const kept = () => env.DB.prepare("SELECT closed_by, reason FROM task_closures").first();
  const logged = () => env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'task.close'").first("n");

  await writeRow(
    "task_closures",
    { ...closing, id: "k-1", reason: "Booked", closed_at: "2026-09-21T04:29:59.000Z" },
    {},
  );
  await env.DB.batch(closedByCallStatements(env.DB, task, by));
  expect(await kept()).toEqual({ closed_by: "ravi@maneman.test", reason: "Booked" });
  expect(await logged()).toBe(0);

  await env.DB.prepare("UPDATE task_closures SET closed_at = '2026-09-19T04:30:00.000Z'").run();
  await env.DB.batch(closedByCallStatements(env.DB, task, by));
  expect(await kept()).toEqual({ closed_by: "care@maneman.test", reason: null });
  expect(await logged()).toBe(1);
});

it("leaves every task open on no answer or a wrong number, and refuses one ticked with either", async () => {
  const id = await lowRating(PERSON);
  const before = await open();
  for (const outcome of ["no_answer", "wrong"]) expect((await call({ outcome })).status).toBe(204);
  const ticked = await call({ outcome: "no_answer", tasks: [{ group: "low_rating", id }] });
  expect(ticked.status).toBe(400);
  expect(await open()).toEqual(before);
});

it("is no lead's, whose contacts are logged with when to call again: the call they are owed stays", async () => {
  const LEAD = "33000000-0000-4000-8000-000000000001";
  await person(LEAD, "Kabir Sethi", "+919810000003");
  await env.DB.prepare("UPDATE people SET contactable = 1 WHERE id = ?1").bind(LEAD).run();
  await aLead(LEAD, { source: "form", created_at: YESTERDAY });
  const owed = await open(LEAD);
  expect(owed).toEqual([expect.stringMatching(/^lead_to_contact:/u)]);
  for (const outcome of ["no_answer", "wrong", "spoke"]) {
    expect((await call({ outcome }, ops, LEAD)).status, outcome).toBe(404);
  }
  expect(await open(LEAD)).toEqual(owed);
  expect((await env.DB.prepare("SELECT 1 FROM lead_contacts").all()).results).toEqual([]);
});

it("leaves the call for an ending patch until one reaches a client whose own patch we service", async () => {
  await aVisit({ person_id: PERSON, window_start: YESTERDAY, status: "completed", type: "service", tier: "own_patch" });
  const patch = { kind: "french_lace", ends_month: "2026-09", recorded_from: "console", recorded_at: YESTERDAY };
  await writeRow("current_patches", { id: "cp-1", person_id: PERSON, ...patch }, {});
  expect(await open()).toContain("patch_ending:cp-1");
  for (const outcome of ["no_answer", "wrong"]) {
    expect((await call({ outcome })).status, outcome).toBe(204);
    expect(await open(), outcome).toContain("patch_ending:cp-1");
  }
  expect((await call({ outcome: "spoke" })).status).toBe(204);
  expect(await open()).not.toContain("patch_ending:cp-1");
});

it("closes only a kind of task the caller may act on, and logs nothing where one is not", async () => {
  await serviced(PERSON);
  const late = await notBegun(PERSON);
  await listStaff("care@maneman.test", ["clients_care:act:national"]);
  await enforce();
  const care = opsAs(staffPerson("care@maneman.test"));
  const refused = await call({ outcome: "spoke", tasks: [{ group: "visit_not_begun", id: late }] }, care);
  expect(refused.status).toBe(403);
  expect((await env.DB.prepare("SELECT 1 FROM lead_contacts").all()).results).toEqual([]);
  expect((await call({ outcome: "spoke" }, care)).status).toBe(204);
});

it("finds nobody for a client there is not", async () => {
  expect((await call({ outcome: "spoke" }, ops, "00000000-0000-4000-8000-00000000dead")).status).toBe(404);
});
