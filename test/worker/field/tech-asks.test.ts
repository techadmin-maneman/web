// A technician's ask of ops from the phone to move a visit, with why (docs/decisions/0249-schedule-kit-and-me.md): a
// task on the board until ops close it, or move the visit. Their requests for items are in
// test/worker/inventory/kit-deliveries.test.ts. NOW is Monday 21 September 2026, 12 noon in India. Every name and number
// here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { markDatabase, request } from "../helpers.ts";
import { aVisit } from "../fixtures/index.ts";
import { AT, writeRow } from "../fixtures/rows.ts";
import { IMRAN, JOB, PERSON, SAMEER, working, type Working } from "../job-fixtures.ts";

let job: Working;

interface Task {
  readonly id: string;
  readonly facts: Record<string, unknown>;
  readonly visit: { readonly id: string } | null;
}

const tasksOf = async (group: string): Promise<Task[]> => {
  const board = await (await request(job.ops, "/api/tasks")).json<{ groups: { group: string; tasks: Task[] }[] }>();
  return board.groups.find((each) => each.group === group)?.tasks ?? [];
};

const card = async () => (await job.get(`/api/tech/jobs/${JOB}`)).json<{ reschedule_asked: unknown }>();

beforeEach(async () => {
  await markDatabase();
  job = await working("service");
});

describe("an ask to reschedule", () => {
  const ask = (reason = "client_asked", event = "reschedule") =>
    job.post(`/api/tech/jobs/${JOB}/reschedule-request`, { reason }, event);

  it("is kept on the card and is a task for ops, once however often it is asked", async () => {
    const asked = await ask();
    expect(asked.status).toBe(200);
    expect(await asked.json()).toMatchObject({ reason: "client_asked" });
    expect((await ask("running_late", "reschedule-2")).status).toBe(200);
    expect((await card()).reschedule_asked).toMatchObject({ reason: "client_asked" });
    const [task, ...more] = await tasksOf("reschedule_request");
    expect(more).toEqual([]);
    expect(task?.facts).toMatchObject({ kind: "service", technician: "Imran Qureshi", reason: "client_asked" });
    // It opens its visit on the dispatch board.
    expect(task?.visit).toMatchObject({ id: JOB });
  });

  it("is refused for a visit still a draft, no technician's until the evening's lock", async () => {
    await env.DB.prepare("UPDATE appointments SET technician_draft = 1 WHERE id = ?1").bind(JOB).run();
    expect((await ask()).status).toBe(404);
    expect(await tasksOf("reschedule_request")).toEqual([]);
  });

  it("is settled once ops move the visit, or close the task", async () => {
    await ask();
    await env.DB.prepare("UPDATE appointments SET window_start = '2026-09-22T05:00:00.000Z' WHERE id = ?1")
      .bind(JOB)
      .run();
    expect((await card()).reschedule_asked).toBeNull();
    expect(await tasksOf("reschedule_request")).toEqual([]);

    await ask("kit_problem", "reschedule-2");
    const [task] = await tasksOf("reschedule_request");
    const closed = await job.opsPost(`/api/tasks/reschedule_request/${task?.id ?? ""}/close`, {
      reason: "Client keeps the time",
    });
    expect(closed.status).toBe(204);
    expect((await card()).reschedule_asked).toBeNull();
  });

  it("is settled once the visit is given to another technician, closed or called off", async () => {
    for (const change of [
      "technician_id = '33333333-3333-4333-8333-333333333332'",
      "status = 'completed'",
      "status = 'cancelled'",
    ]) {
      await env.DB.prepare(
        "UPDATE appointments SET technician_id = ?2, status = 'scheduled', window_start = '2026-09-21T07:30:00.000Z' WHERE id = ?1",
      )
        .bind(JOB, IMRAN)
        .run();
      await env.DB.prepare(
        "UPDATE reschedule_requests SET settled_at = '2026-09-21T06:00:00.000Z' WHERE settled_at IS NULL",
      ).run();
      expect((await ask("client_asked", `ask-${change}`)).status).toBe(200);
      await env.DB.prepare(`UPDATE appointments SET ${change} WHERE id = ?1`).bind(JOB).run();
      const { results } = await env.DB.prepare(
        "SELECT id FROM reschedule_requests WHERE appointment_id = ?1 AND settled_at IS NULL",
      )
        .bind(JOB)
        .all();
      expect(results, change).toEqual([]);
    }
  });

  // Rohit's ask and another client's; the visit closing takes Rohit's alone off the board, by whoever closed it.
  it.each([
    [
      "the technician",
      `technician:${IMRAN}`,
      async () => {
        await job.workTo("outcome");
        return job.post(`/api/tech/jobs/${JOB}/outcome`, { outcome: "done" }, "event-outcome-01");
      },
    ],
    [
      "staff closing for them",
      "ops@localhost",
      () =>
        job.opsPost(`/api/visits/${JOB}/close`, {
          ...{ outcome: "done", reason: "Phone lost" },
          ...{ started_at: "2026-09-21T06:00:00.000Z", ended_at: "2026-09-21T06:20:00.000Z" },
        }),
    ],
  ] as const)("goes as its visit closes, as done, by %s, and no one else's", async (_who, by, closeIt) => {
    // Begun at 11:30, so the visit may be closed for its technician now.
    await env.DB.prepare("UPDATE appointments SET window_start = '2026-09-21T06:00:00.000Z' WHERE id = ?1")
      .bind(JOB)
      .run();
    expect((await ask()).status).toBe(200);
    const { id: theirs = "" } = await aVisit({ technician_id: SAMEER });
    const other = { appointment_id: theirs, technician_id: SAMEER, reason: "running_late", requested_at: AT };
    await writeRow("reschedule_requests", { id: "ask-other", ...other }, {});
    const asks = async () => (await tasksOf("reschedule_request")).map((task) => task.id).sort();
    const [mine = ""] = (await asks()).filter((id) => id !== "ask-other");
    expect(await asks()).toEqual([mine, "ask-other"].sort());

    expect((await closeIt()).status).toBeLessThan(300);

    expect(await asks()).toEqual(["ask-other"]);
    const exits = await env.DB.prepare(
      "SELECT task_group, subject_id, person_id, how, closed_by FROM task_exits",
    ).all();
    expect(exits.results.filter((exit) => exit.task_group === "reschedule_request")).toEqual([
      { task_group: "reschedule_request", subject_id: mine, person_id: PERSON, how: "visit_done", closed_by: by },
    ]);
    expect(exits.results.filter((exit) => exit.person_id !== PERSON)).toEqual([]);
  });

  it("is refused for a visit not the technician's, or one called off", async () => {
    await env.DB.prepare("UPDATE appointments SET technician_id = ?2 WHERE id = ?1").bind(JOB, SAMEER).run();
    expect((await ask()).status).toBe(404);
    await env.DB.prepare("UPDATE appointments SET technician_id = ?2, status = 'cancelled' WHERE id = ?1")
      .bind(JOB, IMRAN)
      .run();
    expect((await ask()).status).toBe(409);
  });
});
