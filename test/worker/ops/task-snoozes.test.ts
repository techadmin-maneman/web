// A task snoozed on Tasks (docs/decisions/0303-snoozing-a-task.md): off the board and its counts until 10 am tomorrow
// in India, then back as it was; asked of Act in its department; still open for the night's spans. NOW is the
// helpers' fixed moment. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import type { App } from "../../../src/http/context.ts";
import { DAY_MS } from "../../../src/lib/durations.ts";
import { addDays, indiaDate, indiaInstant } from "../../../src/lib/india-time.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { enforce, listStaff, opsAs, person as staffPerson, post } from "./staff-fixtures.ts";
import { PERSON, person } from "./ops-tasks-fixtures.ts";

const CARE = "farah.khan@maneman.in";
const MONEY = "dev.malik@maneman.in";
const GROUP = "staff_task_customer_care";

interface Board {
  readonly groups: readonly { readonly group: string; readonly tasks: readonly { id: string }[] }[];
  readonly snoozed: readonly {
    readonly group: string;
    readonly task: { readonly id: string; readonly owner: string | null };
    readonly until: string;
    readonly snoozed_by: string;
  }[];
}

const as = (email: string): App => opsAs(staffPerson(email));
const boardOf = async (email: string, query = ""): Promise<Board> =>
  (await request(as(email), `/api/tasks${query}`)).json();
const idsOnBoard = async (email: string): Promise<string[]> =>
  (await boardOf(email)).groups.find((each) => each.group === GROUP)?.tasks.map((task) => task.id) ?? [];
const snooze = (email: string, id: string) => post(as(email), `/api/tasks/${GROUP}/${id}/snooze`, {});
const unsnooze = (email: string, id: string) => post(as(email), `/api/tasks/${GROUP}/${id}/unsnooze`, {});

async function written(): Promise<string> {
  const answer = await post(as(CARE), "/api/tasks", {
    what: "Call back about the evening slot",
    department: "customer_care",
    client: PERSON,
    city: null,
    due: new Date(NOW.getTime() + DAY_MS).toISOString(),
    owner: null,
  });
  return (await answer.json<{ id: string }>()).id;
}

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  appFor("local", fakeDependencies(), {}, "ops");
  await person(PERSON, "Rohit Malhotra", "+919810000001");
});

describe("a task snoozed", () => {
  it("leaves the board until 10 am tomorrow in India, then is back as it was", async () => {
    const id = await written();
    const snoozed = await snooze(CARE, id);
    expect(snoozed.status).toBe(200);
    const until = indiaInstant(addDays(indiaDate(NOW), 1), "10:00").toISOString();
    expect(await snoozed.json()).toEqual({ until });
    expect(await idsOnBoard(CARE)).toEqual([]);

    // The morning comes: the snooze has run out, and the task is there again.
    await env.DB.prepare("UPDATE task_snoozes SET until = ?1").bind(NOW.toISOString()).run();
    expect(await idsOnBoard(CARE)).toEqual([id]);
  });

  it("leaves a new task about the same row on the board, as one that started waiting since", async () => {
    const id = await written();
    await snooze(CARE, id);
    // As a chat the client wrote to again: the same row, waiting from another moment.
    await env.DB.prepare("UPDATE task_snoozes SET task_since = ?1").bind("2000-01-01T00:00:00.000Z").run();
    expect(await idsOnBoard(CARE)).toEqual([id]);
  });

  it("is still open for the night's spans, which read the board whole", async () => {
    const id = await written();
    await snooze(CARE, id);
    const { tasks } = await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS);
    expect(tasks.filter((task) => task.group === GROUP).map((task) => task.id)).toEqual([id]);
  });

  // A request about a client's own data runs on a time the law or our promise sets (docs/decisions/0307-the-people-rulings.md).
  it("refuses a request about a client's own data, and the board says its group cannot be snoozed", async () => {
    const answer = await post(as(CARE), "/api/tasks/erasure_request/aa000000-0000-4000-8000-0000000000ff/snooze", {});
    expect(answer.status).toBe(400);
    expect(await answer.json<unknown>()).toMatchObject({ error: { code: "invalid_request", fields: ["group"] } });
    await written();
    const board = await (
      await request(as(CARE), "/api/tasks")
    ).json<{ groups: { group: string; snoozable: boolean }[] }>();
    expect(board.groups.find((each) => each.group === GROUP)?.snoozable).toBe(true);
  });

  it("finds nothing to snooze where there is no such task on the board", async () => {
    expect((await snooze(CARE, "aa000000-0000-4000-8000-0000000000ff")).status).toBe(404);
  });

  it("asks Act in the department that decides it, once the Staff list is enforced", async () => {
    const id = await written();
    await enforce();
    await listStaff(CARE, ["customer_care:act:national"]);
    await listStaff(MONEY, ["finance:act:national"]);
    expect((await snooze(MONEY, id)).status).toBe(403);
    expect((await snooze(CARE, id)).status).toBe(200);
  });
});

describe("the tasks snoozed", () => {
  const until = indiaInstant(addDays(indiaDate(NOW), 1), "10:00").toISOString();

  it("are listed apart, each with when it comes back and who snoozed it, and leave once they are back", async () => {
    const id = await written();
    expect((await boardOf(CARE)).snoozed).toEqual([]);
    await snooze(CARE, id);
    const { snoozed, groups } = await boardOf(CARE);
    expect(snoozed).toMatchObject([{ group: GROUP, task: { id, owner: null }, until, snoozed_by: CARE }]);
    expect(groups.find((each) => each.group === GROUP)).toBeUndefined();
    // On the client's page too, whose tasks alone it reads.
    expect((await boardOf(CARE, `?person=${PERSON}`)).snoozed.map(({ task }) => task.id)).toEqual([id]);

    await env.DB.prepare("UPDATE task_snoozes SET until = ?1").bind(NOW.toISOString()).run();
    expect((await boardOf(CARE)).snoozed).toEqual([]);
  });

  it("go back on the board at once when unsnoozed, as they were, with who did it in the log", async () => {
    const id = await written();
    const before = (await boardOf(CARE)).groups;
    await snooze(CARE, id);
    expect((await unsnooze(CARE, id)).status).toBe(204);
    const after = await boardOf(CARE);
    expect(after.groups).toEqual(before);
    expect(after.snoozed).toEqual([]);
    const logged = await env.DB.prepare(
      "SELECT actor FROM audit_log WHERE action = 'task.unsnooze' AND subject_id = ?1",
    )
      .bind(id)
      .all<{ actor: string }>();
    expect(logged.results).toEqual([{ actor: CARE }]);
    // Asked again, as by a colleague whose page had not heard: it is there, and nothing more is logged.
    expect((await unsnooze(CARE, id)).status).toBe(204);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'task.unsnooze'").first("n")).toBe(
      1,
    );
    // Snoozed afresh after, it leaves again.
    await snooze(CARE, id);
    expect(await idsOnBoard(CARE)).toEqual([]);
  });

  // The console gives a press its answer never came for the same key when it is made again.
  it("go back again when snoozed since an unsnooze whose answer was lost, pressed under its first key", async () => {
    const id = await written();
    const press = (way: "snooze" | "unsnooze", key: string) =>
      request(as(CARE), `/api/tasks/${GROUP}/${id}/${way}`, {
        method: "POST",
        headers: { Origin: "https://maneman.test", "Content-Type": "application/json", "Idempotency-Key": key },
        body: "{}",
      });
    await press("snooze", "press-0000001");
    await press("unsnooze", "press-0000002");
    await press("snooze", "press-0000003");
    expect(await idsOnBoard(CARE)).toEqual([]);
    expect((await press("unsnooze", "press-0000002")).status).toBe(204);
    expect(await idsOnBoard(CARE)).toEqual([id]);
  });

  it("are unsnoozed by whoever may act on them, and one done or gone is not found", async () => {
    const id = await written();
    await enforce();
    await listStaff(CARE, ["customer_care:act:national"]);
    await listStaff(MONEY, ["finance:act:national"]);
    await snooze(CARE, id);
    expect((await unsnooze(MONEY, id)).status).toBe(403);
    expect((await boardOf(MONEY)).snoozed).toEqual([]);
    expect((await unsnooze(CARE, "aa000000-0000-4000-8000-0000000000ff")).status).toBe(404);
    await unsnooze(CARE, id);
    await post(as(CARE), `/api/tasks/staff/${id}/done`, {});
    expect((await unsnooze(CARE, id)).status).toBe(404);
  });
});
