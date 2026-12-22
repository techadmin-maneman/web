// Tasks ops write themselves on Tasks (docs/decisions/0302-tasks-written-by-hand.md): written for a department, on its
// board as that department's group, due when written for, its words never in the log, and marked done by Act in that
// department. NOW is the helpers' fixed moment. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { DAY_MS } from "../../../src/lib/durations.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { enforce, listStaff, opsAs, person as staffPerson, post } from "./staff-fixtures.ts";
import { PERSON, person } from "./ops-tasks-fixtures.ts";

const CARE = "farah.khan@maneman.in";
const MONEY = "dev.malik@maneman.in";
const TOMORROW = new Date(NOW.getTime() + DAY_MS).toISOString();

interface Board {
  readonly groups: readonly {
    readonly group: string;
    readonly tasks: readonly { id: string; detail: string | null; since: string; due: string; owner: string | null }[];
  }[];
}

const as = (email: string): App => opsAs(staffPerson(email));
const boardOf = async (email: string): Promise<Board> => (await request(as(email), "/api/tasks")).json();
const tasksIn = (board: Board, group: string) => board.groups.find((each) => each.group === group)?.tasks ?? [];

const write = (email: string, body: Record<string, unknown>) =>
  post(as(email), "/api/tasks", {
    what: "Call back about the evening slot",
    department: "customer_care",
    client: PERSON,
    city: null,
    due: TOMORROW,
    owner: null,
    ...body,
  });

const done = (email: string, id: string) => post(as(email), `/api/tasks/staff/${id}/done`, {});

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  appFor("local", fakeDependencies(), {}, "ops");
  await person(PERSON, "Rohit Malhotra", "+919810000001");
});

describe("a task written by hand", () => {
  it("is on its department's board, its words its line, due when it was written for, and none of it in the log", async () => {
    const written = await write(CARE, {});
    expect(written.status).toBe(201);
    const { id } = await written.json<{ id: string }>();

    const [task] = tasksIn(await boardOf(CARE), "staff_task_customer_care");
    expect(task).toMatchObject({ id, detail: "Call back about the evening slot", due: TOMORROW, owner: null });
    // It waits from when it was written, which the night's spans open it at.
    expect(task?.since).toBe(NOW.toISOString());
    const logged = await env.DB.prepare("SELECT action, detail FROM audit_log WHERE action = 'task.write'").all();
    expect(logged.results).toEqual([
      { action: "task.write", detail: JSON.stringify({ group: "staff_task_customer_care" }) },
    ]);
  });

  it("is theirs at once when written for someone who uses the console", async () => {
    await boardOf(CARE);
    const { id } = await (await write(CARE, { owner: CARE.toUpperCase() })).json<{ id: string }>();
    expect(tasksIn(await boardOf(CARE), "staff_task_customer_care")).toEqual([
      expect.objectContaining({ id, owner: CARE }),
    ]);
  });

  it("refuses a due time past, an owner who has not used the console, and words past their length", async () => {
    const past = await write(CARE, { due: new Date(NOW.getTime() - DAY_MS).toISOString() });
    expect(past.status).toBe(400);
    expect(await past.json()).toMatchObject({ error: { code: "invalid_request", fields: ["due"] } });

    const stranger = await write(CARE, { owner: "nobody@maneman.in" });
    expect(await stranger.json()).toMatchObject({ error: { code: "invalid_request", fields: ["owner"] } });

    expect((await write(CARE, { what: "x".repeat(201) })).status).toBe(400);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM staff_tasks").first("n")).toBe(0);
  });

  it("leaves the board once marked done, which a second time finds nothing to do", async () => {
    const { id } = await (await write(CARE, {})).json<{ id: string }>();
    expect((await done(CARE, id)).status).toBe(204);
    expect(tasksIn(await boardOf(CARE), "staff_task_customer_care")).toEqual([]);
    expect((await done(CARE, id)).status).toBe(404);
    const row = await env.DB.prepare("SELECT done_by FROM staff_tasks WHERE id = ?1").bind(id).first("done_by");
    expect(row).toBe(CARE);
    const exits = await env.DB.prepare("SELECT task_group, subject_id, how, closed_by FROM task_exits").all();
    expect(exits.results).toEqual([
      { task_group: "staff_task_customer_care", subject_id: id, how: "done", closed_by: CARE },
    ]);
  });

  it("is done where its exit cannot be written, the exit left to the night's look", async () => {
    const logs = captureLogs();
    const { id } = await (await write(CARE, {})).json<{ id: string }>();
    const exitsAway = {
      prepare: (sql: string) => env.DB.prepare(sql.replace("INSERT INTO task_exits", "INSERT INTO task_exits_away")),
      batch: (statements: D1PreparedStatement[]) => env.DB.batch(statements),
    } as D1Database;
    const answer = await request(
      as(CARE),
      `/api/tasks/staff/${id}/done`,
      { method: "POST", headers: { Origin: "https://maneman.test", "Content-Type": "application/json" }, body: "{}" },
      { DB: exitsAway },
    );
    expect(answer.status).toBe(204);
    const row = await env.DB.prepare("SELECT done_by FROM staff_tasks WHERE id = ?1").bind(id).first("done_by");
    expect(row).toBe(CARE);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM task_exits").first("n")).toBe(0);
    expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "task_exits_not_written", how: "done" }));
  });

  it("lapses off the board counting from when it is due, not from when it was written", async () => {
    const farAhead = new Date(NOW.getTime() + 90 * DAY_MS).toISOString();
    const { id } = await (await write(CARE, { due: farAhead })).json<{ id: string }>();
    // Written 70 days ago, past the 60 lapse days, and still not due.
    const longAgo = new Date(NOW.getTime() - 70 * DAY_MS).toISOString();
    await env.DB.prepare("UPDATE staff_tasks SET created_at = ?2 WHERE id = ?1").bind(id, longAgo).run();
    const board = await (await request(as(CARE), "/api/tasks")).json<Board & { lapsed: number }>();
    expect(tasksIn(board, "staff_task_customer_care").map((task) => task.id)).toEqual([id]);
    expect(board.lapsed).toBe(0);

    // Due 61 days ago, it has lapsed.
    const pastDue = new Date(NOW.getTime() - 61 * DAY_MS).toISOString();
    await env.DB.prepare("UPDATE staff_tasks SET due_at = ?2 WHERE id = ?1").bind(id, pastDue).run();
    const later = await (await request(as(CARE), "/api/tasks")).json<Board & { lapsed: number }>();
    expect(tasksIn(later, "staff_task_customer_care")).toEqual([]);
    expect(later.lapsed).toBe(1);
  });

  it("is gone with an erased client", async () => {
    await write(CARE, {});
    await env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(PERSON, NOW.toISOString()).run();
    expect(tasksIn(await boardOf(CARE), "staff_task_customer_care")).toEqual([]);
  });
});

describe("once the Staff list is enforced", () => {
  beforeEach(async () => {
    await enforce();
    await listStaff(CARE, ["customer_care:act:national"]);
    await listStaff(MONEY, ["finance:view:national"]);
  });

  it("shows a task only to the department it is for, which alone may mark it done", async () => {
    const { id } = await (await write(MONEY, {})).json<{ id: string }>();
    expect(tasksIn(await boardOf(MONEY), "staff_task_customer_care")).toEqual([]);
    expect(tasksIn(await boardOf(CARE), "staff_task_customer_care").map((task) => task.id)).toEqual([id]);

    const refused = await done(MONEY, id);
    expect(refused.status).toBe(403);
    expect((await done(CARE, id)).status).toBe(204);
  });

  it("refuses an owner who has no Act in the department the task is for", async () => {
    await boardOf(MONEY);
    const refused = await write(CARE, { owner: MONEY });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: { code: "invalid_request", fields: ["owner"] } });
  });

  it("refuses an owner whose Act in the department does not reach the task's city", async () => {
    await listStaff("delhi.care@maneman.in", ["customer_care:act:city:Delhi"]);
    await boardOf("delhi.care@maneman.in");
    const elsewhere = await write(CARE, { client: null, city: "Gurgaon", owner: "delhi.care@maneman.in" });
    expect(await elsewhere.json()).toMatchObject({ error: { code: "invalid_request", fields: ["owner"] } });
    expect((await write(CARE, { client: null, city: "Delhi", owner: "delhi.care@maneman.in" })).status).toBe(201);
  });

  it("shows a task about nobody only where it was written for", async () => {
    await listStaff("city.head@maneman.in", ["customer_care:act:city:Gurgaon"]);
    const gurgaon = await (await write(CARE, { client: null, city: "Gurgaon" })).json<{ id: string }>();
    await write(CARE, { client: null, city: "Delhi", what: "Call the Delhi kit back" });
    expect(tasksIn(await boardOf("city.head@maneman.in"), "staff_task_customer_care").map((task) => task.id)).toEqual([
      gurgaon.id,
    ]);
  });

  it("asks a city or a client of someone whose work reaches only some cities", async () => {
    await listStaff("city.head@maneman.in", ["operations:act:city:Gurgaon"]);
    const nowhere = await write("city.head@maneman.in", { client: null, city: null, department: "operations" });
    expect(await nowhere.json()).toMatchObject({ error: { code: "invalid_request", fields: ["city"] } });
  });
});
