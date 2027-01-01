// How each task left the board: written by the action that cleared it from one client's board before and after, else
// by the look that found it gone, and once for a task past the lapse days. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { COMMITTED } from "../../../src/domain/platform/ops-settings.ts";
import { deleteTechnician } from "../../../src/domain/dispatch/technician-roster.ts";
import { tasksBeforeClearing } from "../../../src/domain/ops/task-clearing.ts";
import { recordTaskExits, tasksGone } from "../../../src/domain/ops/task-exits.ts";
import { QUEUES } from "../../../src/domain/ops/task-queues.ts";
import { recordTaskSpans } from "../../../src/domain/ops/task-spans.ts";
import type { Task } from "../../../src/domain/ops/tasks.ts";
import { createLogger } from "../../../src/log.ts";
import type { TaskGroup } from "../../../src/policy/tasks.ts";
import { client } from "../clients.ts";
import { aTechnician } from "../fixtures/index.ts";
import { captureLogs } from "../basics.ts";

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
  given: null,
});

const board = (tasks: Task[]) => ({ tasks, truncated: false });
const OPENED = new Date("2026-09-19T05:00:00Z");
const CLEARED = new Date("2026-09-20T06:15:00Z");
const LOOKED = new Date("2026-09-20T07:26:00Z");
const look = (now: Date) => ({ now, lapseDays: 60, log: createLogger() });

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

  it("is written once where two actions at once clear the same task", async () => {
    const call = task("lead_to_contact", "p-rohit", "p-rohit");
    await recordTaskSpans(env.DB, board([call]), look(OPENED));

    await Promise.all([
      recordTaskExits(env.DB, [call], { how: "call_logged", by: "growth@maneman.in", at: CLEARED }),
      recordTaskExits(env.DB, [call], { how: "chat_replied", by: "care@maneman.in", at: CLEARED }),
    ]);

    expect(await exits()).toEqual([expect.objectContaining({ task_group: "lead_to_contact", subject_id: "p-rohit" })]);
  });

  it("is written once where an action clears the task while the look reads the board", async () => {
    const call = task("lead_to_contact", "p-rohit", "p-rohit");
    await recordTaskSpans(env.DB, board([call]), look(OPENED));
    // The action writes its exit after the look has read the spans, before the look writes.
    let cleared = false;
    const racing = {
      prepare: (sql: string) => env.DB.prepare(sql),
      batch: async (statements: D1PreparedStatement[]) => {
        if (!cleared) {
          cleared = true;
          await recordTaskExits(env.DB, [call], { how: "call_logged", by: "growth@maneman.in", at: CLEARED });
        }
        return env.DB.batch(statements);
      },
    } as D1Database;

    await recordTaskSpans(racing, board([]), look(LOOKED));

    expect(await exits()).toEqual([expect.objectContaining({ how: "call_logged", closed_by: "growth@maneman.in" })]);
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

  it("is 'other' for a task kept past its client's erasure, and settled days later", async () => {
    await recordTaskSpans(env.DB, board([task("payment_to_refund", "pay-1", "p-rohit")]), look(OPENED));
    await env.DB.prepare("UPDATE people SET erased_at = ?1 WHERE id = 'p-rohit'").bind(OPENED.toISOString()).run();
    await recordTaskSpans(env.DB, board([]), look(LOOKED));

    expect(await exits()).toEqual([expect.objectContaining({ task_group: "payment_to_refund", how: "other" })]);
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

  it("keeps no line and no facts of a lapsed task whose client was erased, and whose it was", async () => {
    const facts = { group: "no_show_dispute", kept: 50_000 } as const;
    const old = { ...task("no_show_dispute", "d1", "p-rohit", "2026-06-01T05:00:00.000Z"), facts, detail: "50000" };
    await recordTaskSpans(env.DB, board([old]), look(OPENED));
    await env.DB.prepare("UPDATE people SET erased_at = ?1 WHERE id = 'p-rohit'").bind(OPENED.toISOString()).run();
    // The board keeps the dispute, and leaves out whose it is.
    expect(await recordTaskSpans(env.DB, board([{ ...old, person: null }]), look(CLEARED))).toMatchObject({
      lapsed: 1,
    });

    const { results } = await env.DB.prepare("SELECT how, person_id, subject, facts FROM task_exits").all();
    expect(results).toEqual([{ how: "lapsed", person_id: "p-rohit", subject: null, facts: null }]);
  });

  it("is 'lapsed' for 500 tasks a night at most, the rest the night after", async () => {
    const old = Array.from({ length: 501 }, (_, at) =>
      task("at_risk_client", `v${String(at)}`, "p-rohit", "2026-06-01T05:00:00.000Z"),
    );
    // Two looks open their spans, 500 a night, while none counts as lapsed yet.
    for (const opened of [500, 1])
      expect(await recordTaskSpans(env.DB, board(old), { ...look(OPENED), lapseDays: 1000 })).toMatchObject({ opened });

    expect(await recordTaskSpans(env.DB, board(old), look(CLEARED))).toMatchObject({ lapsed: 500 });
    expect(await recordTaskSpans(env.DB, board(old), look(LOOKED))).toMatchObject({ lapsed: 1 });
    expect(await exits()).toHaveLength(501);
  });

  it("that fails to write fails nothing of the spans", async () => {
    const logs = captureLogs();
    await recordTaskSpans(env.DB, board([task("first_fit_to_book", "p-rohit", "p-rohit")]), look(OPENED));
    const failing = {
      prepare: (sql: string) => env.DB.prepare(sql.replace("INSERT INTO task_exits", "INSERT INTO task_exits_away")),
      batch: (statements: D1PreparedStatement[]) => env.DB.batch(statements),
    } as D1Database;

    const fresh = task("lead_to_contact", "p-rohit", "p-rohit");
    expect(await recordTaskSpans(failing, board([fresh]), look(LOOKED))).toEqual({ opened: 1, closed: 1, lapsed: 0 });

    expect(await exits()).toEqual([]);
    const { results: open } = await env.DB.prepare("SELECT task_group FROM task_spans WHERE closed_at IS NULL").all();
    expect(open).toEqual([{ task_group: "lead_to_contact" }]);
    expect(logs.lines()).toEqual([expect.objectContaining({ event: "task_exits_not_written", writer: "look" })]);
  });
});

// A task that stays when its client is erased went from their board with their name: the erasure said it had left, and
// what decided it later wrote nothing.
it("reads whose each task is from its record, never from a join that leaves out the erased", () => {
  const lost = QUEUES.filter(({ sql }) => {
    const [, joined] = /LEFT JOIN people (\w+) ON [^\n]*erased_at IS NULL/.exec(sql) ?? [];
    return joined !== undefined && sql.includes(`${joined}.id AS person_id`);
  });
  expect(lost.map(({ group }) => group)).toEqual([]);
});

describe("a technician deleted", () => {
  const exitOf = (id: string, group: string, subject: string) =>
    env.DB.prepare(
      `INSERT INTO task_exits (id, task_group, subject_id, episode, person_id, subject, facts, how, closed_at)
       VALUES (?1, ?2, ?3, '', NULL, 'Sameer Bhatt', '{"technician":"Sameer Bhatt"}', 'lapsed', ?4)`,
    ).bind(id, group, subject, LOOKED.toISOString());

  it("takes their name and what they said of their leave from the tasks about them alone", async () => {
    await aTechnician({ id: "t-gone", name: "Sameer Bhatt" });
    await aTechnician({ id: "t-here", name: "Imran Qureshi", mobile_e164: "+919810000008" });
    const asked = env.DB.prepare(
      `INSERT INTO leave_requests (id, technician_id, from_date, to_date, note, requested_at)
       VALUES (?1, ?2, '2026-10-10', '2026-10-11', 'A personal note', ?3)`,
    );
    await env.DB.batch([
      asked.bind("lr-gone", "t-gone", OPENED.toISOString()),
      asked.bind("lr-here", "t-here", OPENED.toISOString()),
      exitOf("x1", "leave_request", "lr-gone"),
      exitOf("x2", "kit_to_issue", "t-gone"),
      exitOf("x3", "items_missing", "t-gone"),
      exitOf("x4", "leave_request", "lr-here"),
      exitOf("x5", "kit_to_issue", "t-here"),
    ]);
    const audit = {
      surface: "ops",
      actor: { kind: "staff", id: "ops@example.com" },
      action: "technician.delete",
      subject: { kind: "technician", id: "t-gone" },
      requestId: null,
    } as const;
    expect(await deleteTechnician(env.DB, "t-gone", audit, LOOKED)).toBe("deleted");
    const { results } = await env.DB.prepare(
      "SELECT id FROM task_exits WHERE facts IS NULL AND subject IS NULL ORDER BY id",
    ).all();
    expect(results.map(({ id }) => id)).toEqual(["x1", "x2", "x3"]);
  });
});

describe("a board read that fails around a clearing action", () => {
  let lost = false;
  const db = {
    prepare: (sql: string) => {
      if (lost) throw new Error("D1_ERROR: Network connection lost.");
      return env.DB.prepare(sql);
    },
    batch: (statements: D1PreparedStatement[]) => env.DB.batch(statements),
  } as D1Database;
  const basis = { db, now: () => CLEARED, inputs: COMMITTED, fitsSelfBooked: false, log: createLogger() };
  const cleared = { person: "p-rohit", how: "call_logged", by: "growth@maneman.in" } as const;

  beforeEach(() => {
    lost = false;
  });

  it("before the action fails nothing of it, and writes no exit", async () => {
    const logs = captureLogs();
    lost = true;

    const record = await tasksBeforeClearing(basis, cleared);
    lost = false;
    await record();

    expect(await exits()).toEqual([]);
    expect(logs.lines()).toEqual([expect.objectContaining({ event: "task_exits_not_written", how: "call_logged" })]);
  });

  it("after the action fails nothing of it, and writes no exit", async () => {
    const logs = captureLogs();
    const record = await tasksBeforeClearing(basis, cleared);
    lost = true;

    await record();

    expect(await exits()).toEqual([]);
    expect(logs.lines()).toEqual([expect.objectContaining({ event: "task_exits_not_written", how: "call_logged" })]);
  });
});
