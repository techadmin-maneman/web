// How each task left the board: written by the action that cleared it from one client's board before and after, else
// by the look that found it gone, and once for a task past the lapse days. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { recordTaskExits, tasksGone } from "../../../src/domain/ops/task-exits.ts";
import { recordTaskSpans } from "../../../src/domain/ops/task-spans.ts";
import type { Task } from "../../../src/domain/ops/tasks.ts";
import type { TaskGroup } from "../../../src/policy/tasks.ts";
import { client } from "../clients.ts";

const task = (group: TaskGroup, id: string, person: string | null, since = "2026-09-18T05:00:00.000Z"): Task => ({
  id,
  group,
  person: person === null ? null : { id: person, name: "Rohit Malhotra", mobile: null },
  visit: null,
  // An exit reads none of what the task turns on.
  facts: { group } as Task["facts"],
  detail: null,
  since,
  due: since,
  episode: "",
  owner: null,
});

const board = (tasks: Task[]) => ({ tasks, truncated: false });
const OPENED = new Date("2026-09-19T05:00:00Z");
const CLEARED = new Date("2026-09-20T06:15:00Z");
const LOOKED = new Date("2026-09-20T07:26:00Z");
const look = (now: Date) => ({ now, lapseDays: 60 });

const exits = async () =>
  (
    await env.DB.prepare(
      `SELECT task_group, subject_id, person_id, subject, city, how, reason, closed_by, closed_at
       FROM task_exits ORDER BY closed_at, task_group`,
    ).all()
  ).results;

beforeEach(async () => {
  await client("p-rohit", "+919810000001", "Rohit Malhotra");
});

describe("an exit written by the action that cleared the task", () => {
  it("names how, who and when for each of the client's tasks gone, and closes its span", async () => {
    const call = task("lead_to_contact", "p-rohit", "p-rohit");
    const chat = task("lead_chat", "c1", "p-rohit");
    const ending = task("patch_ending", "pc1", "p-rohit");
    await recordTaskSpans(env.DB, board([call, chat, ending]), look(OPENED));

    const gone = tasksGone([call, chat, ending], [ending], look(CLEARED));
    await recordTaskExits(env.DB, gone, { how: "call_logged", by: "growth@maneman.in", at: CLEARED });

    expect(await exits()).toEqual([
      expect.objectContaining({ task_group: "lead_chat", how: "call_logged", closed_by: "growth@maneman.in" }),
      {
        task_group: "lead_to_contact",
        subject_id: "p-rohit",
        person_id: "p-rohit",
        subject: "Rohit Malhotra",
        city: "Gurgaon",
        how: "call_logged",
        reason: null,
        closed_by: "growth@maneman.in",
        closed_at: CLEARED.toISOString(),
      },
    ]);
    const { results: open } = await env.DB.prepare("SELECT task_group FROM task_spans WHERE closed_at IS NULL").all<{
      task_group: string;
    }>();
    expect(open.map((span) => span.task_group)).toEqual(["patch_ending"]);

    // The look after it finds the two gone with their exits written, and writes none of its own.
    expect(await recordTaskSpans(env.DB, board([ending]), look(LOOKED))).toEqual({ opened: 0, closed: 0, lapsed: 0 });
    expect(await exits()).toHaveLength(2);
  });

  it("writes none for a task already past the lapse days, which left when it lapsed", () => {
    const old = task("at_risk_client", "v1", "p-rohit", "2026-06-01T05:00:00.000Z");

    expect(tasksGone([old], [], look(CLEARED))).toEqual([]);
  });

  it("writes none for a service call hidden beside another task of the same lead's", () => {
    const due = task("patch_service_due", "p-rohit", "p-rohit");
    const call = task("lead_to_contact", "p-rohit", "p-rohit");

    expect(tasksGone([due], [call], look(CLEARED))).toEqual([]);
    expect(tasksGone([due], [], look(CLEARED))).toEqual([due]);
  });
});

describe("an exit written by the look", () => {
  it("is 'other', by nobody, for a task gone that no action wrote for", async () => {
    await recordTaskSpans(env.DB, board([task("first_fit_to_book", "p-rohit", "p-rohit")]), look(OPENED));
    await recordTaskSpans(env.DB, board([]), look(LOOKED));

    expect(await exits()).toEqual([
      expect.objectContaining({
        task_group: "first_fit_to_book",
        person_id: "p-rohit",
        subject: "Rohit Malhotra",
        city: "Gurgaon",
        how: "other",
        closed_by: null,
        closed_at: LOOKED.toISOString(),
      }),
    ]);
  });

  it("is 'erased' where the client was erased", async () => {
    await recordTaskSpans(env.DB, board([task("at_risk_client", "v1", "p-rohit")]), look(OPENED));
    await env.DB.prepare("UPDATE people SET erased_at = ?1 WHERE id = 'p-rohit'").bind(CLEARED.toISOString()).run();
    await recordTaskSpans(env.DB, board([]), look(LOOKED));

    expect(await exits()).toEqual([expect.objectContaining({ how: "erased", closed_by: null })]);
  });

  it("writes none for a service call hidden beside another task of the same lead's", async () => {
    await recordTaskSpans(env.DB, board([task("patch_service_due", "p-rohit", "p-rohit")]), look(OPENED));
    await recordTaskSpans(env.DB, board([task("lead_to_contact", "p-rohit", "p-rohit")]), look(LOOKED));

    expect(await exits()).toEqual([]);
  });

  it("is 'lapsed' once for a task past the lapse days, its span left open, and none when it goes later", async () => {
    const old = task("at_risk_client", "v1", "p-rohit", "2026-06-01T05:00:00.000Z");
    // The first look opens its span; the next finds it past the lapse days.
    await recordTaskSpans(env.DB, board([old]), look(OPENED));
    expect(await recordTaskSpans(env.DB, board([old]), look(CLEARED))).toEqual({ opened: 0, closed: 0, lapsed: 1 });
    expect(await exits()).toEqual([expect.objectContaining({ how: "lapsed", closed_at: CLEARED.toISOString() })]);

    expect(await recordTaskSpans(env.DB, board([old]), look(LOOKED))).toEqual({ opened: 0, closed: 0, lapsed: 0 });
    expect(await recordTaskSpans(env.DB, board([]), look(LOOKED))).toEqual({ opened: 0, closed: 1, lapsed: 0 });
    expect(await exits()).toHaveLength(1);
  });
});
