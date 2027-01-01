// Each task's span: opened from the task's own start the first hour the board holds it, closed the first hour it is
// gone, and the Care cases the reporting copy counts from them. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { careCaseRows } from "../../../src/domain/analytics/care-cases.ts";
import { recordTaskSpans } from "../../../src/domain/ops/task-spans.ts";
import type { Task } from "../../../src/domain/ops/tasks.ts";
import { createLogger } from "../../../src/log.ts";
import type { TaskGroup } from "../../../src/policy/tasks.ts";
import { client } from "../clients.ts";
import { aVisit } from "../fixtures/index.ts";
import { NOW } from "../basics.ts";

const task = (group: TaskGroup, id: string, person: string | null): Task => ({
  id,
  group,
  person: person === null ? null : { id: person, name: "Rohit Malhotra", mobile: null },
  visit: null,
  // A span reads none of what the task turns on.
  facts: { group } as Task["facts"],
  detail: null,
  since: "2026-09-18T05:00:00.000Z",
  due: "2026-09-19T05:00:00.000Z",
  episode: "",
  owner: null,
  given: null,
});

const board = (tasks: Task[], truncated = false) => ({ tasks, truncated });
const LATER = new Date("2026-09-21T08:30:00Z");
const look = (now: Date) => ({ now, lapseDays: 60, log: createLogger() });

const spans = async () =>
  (
    await env.DB.prepare(
      "SELECT task_group, subject_id, city, opened_at, closed_at FROM task_spans ORDER BY opened_at, subject_id",
    ).all()
  ).results;

beforeEach(async () => {
  await client("p-rohit", "+919810000001", "Rohit Malhotra");
  await client("p-test", "+919810000003", "Karan Test");
  await env.DB.prepare("UPDATE people SET test_record = 1 WHERE id = 'p-test'").run();
});

describe("each task's span", () => {
  it("opens from the task's own start, leaving out grievances and records marked as tests", async () => {
    await aVisit({ id: "v1", person_id: "p-rohit" });
    const tasks = [
      task("at_risk_client", "v1", "p-rohit"),
      task("at_risk_client", "v2", "p-test"),
      task("grievance", "g1", "p-rohit"),
    ];

    expect(await recordTaskSpans(env.DB, board(tasks), look(NOW))).toEqual({ opened: 2, closed: 0, lapsed: 0 });

    expect(await spans()).toEqual([
      {
        task_group: "at_risk_client",
        subject_id: "v1",
        city: "Gurgaon",
        opened_at: "2026-09-18T05:00:00.000Z",
        closed_at: null,
      },
    ]);
  });

  it("closes the span of a task gone from the board, and opens a new one if it comes back", async () => {
    await recordTaskSpans(env.DB, board([task("first_fit_to_book", "p-rohit", "p-rohit")]), look(NOW));

    expect(await recordTaskSpans(env.DB, board([]), look(LATER))).toEqual({ opened: 0, closed: 1, lapsed: 0 });
    expect((await spans())[0]?.closed_at).toBe(LATER.toISOString());

    await recordTaskSpans(env.DB, board([task("first_fit_to_book", "p-rohit", "p-rohit")]), look(LATER));
    expect((await spans()).map((span) => span.closed_at)).toEqual([LATER.toISOString(), null]);
  });

  it("closes nothing while the board is cut short, since a task still open may be missing from it", async () => {
    await recordTaskSpans(env.DB, board([task("at_risk_client", "v1", "p-rohit")]), look(NOW));

    expect(await recordTaskSpans(env.DB, board([], true), look(LATER))).toEqual({ opened: 0, closed: 0, lapsed: 0 });
  });

  it("makes each a Care case in the reporting copy, beside each grievance, marking one closed by hand", async () => {
    await recordTaskSpans(env.DB, board([task("at_risk_client", "v1", "p-rohit")]), look(NOW));
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO task_closures (id, task_group, subject_id, reason, closed_by, closed_at)
         VALUES ('c1', 'at_risk_client', 'v1', 'Moved abroad', 'ops@maneman.in', '2026-09-21T08:00:00.000Z')`,
      ),
      env.DB.prepare(
        `INSERT INTO grievances (id, person_id, text, state, resolved_at, created_at)
         VALUES ('g1', 'p-rohit', 'Please call first.', 'resolved', '2026-09-20T05:00:00.000Z', '2026-09-19T05:00:00.000Z')`,
      ),
    ]);
    await recordTaskSpans(env.DB, board([]), look(LATER));

    const cases = (await careCaseRows(env.DB)).rows;

    expect(cases).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          case_key: "g:g1",
          kind: "grievance",
          city: "Gurgaon",
          opened_date: "2026-09-19",
          closed_date: "2026-09-20",
          closed_without_doing: false,
        }),
        expect.objectContaining({
          kind: "task",
          task_group: "at_risk_client",
          opened_date: "2026-09-18",
          closed_date: "2026-09-21",
          closed_without_doing: true,
        }),
      ]),
    );
    expect(cases.every((row) => !String(row.case_key).includes("v1"))).toBe(true);
  });

  it("still marks a refund closed for less once the payment's next one is closed too, and none that was sent", async () => {
    const span = (id: string, episode: string, day: string) =>
      env.DB.prepare(
        `INSERT INTO task_spans (id, task_group, subject_id, episode, city, opened_at, closed_at, person_id)
         VALUES (?1, 'payment_to_refund', 'pay-1', ?2, 'Gurgaon', ?3 || 'T05:00:00.000Z', ?3 || 'T09:00:00.000Z', 'p-rohit')`,
      ).bind(id, episode, day);
    await env.DB.batch([
      span("sent", "", "2026-09-01"),
      span("less", "", "2026-09-03"),
      span("less-again", "closing-1", "2026-09-05"),
      // The payment keeps its last closing alone.
      env.DB.prepare(
        `INSERT INTO task_closures (id, task_group, subject_id, reason, closed_by, closed_at)
         VALUES ('closing-2', 'payment_to_refund', 'pay-1', 'Agreed for less', 'ops@maneman.in', '2026-09-05T08:00:00.000Z')`,
      ),
    ]);
    const cases = (await careCaseRows(env.DB)).rows;
    expect(Object.fromEntries(cases.map((row) => [row.case_key, row.closed_without_doing]))).toEqual({
      "t:sent": false,
      "t:less": true,
      "t:less-again": true,
    });
  });
});
