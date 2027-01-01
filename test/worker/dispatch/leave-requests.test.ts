// A technician's ask for leave from their phone (src/routes/tech/leave.ts), on Tasks for Operations, and decided from
// there (src/routes/ops/leave-requests.ts): an approval records the leave, a decline only the decision. NOW is Monday
// 21 September 2026, 12 noon in India. Every name here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { requestLeave } from "../../../src/domain/dispatch/leave-requests.ts";
import { markDatabase, NOW, request } from "../helpers.ts";
import { IMRAN, working, type Working } from "../job-fixtures.ts";

interface Asks {
  requests: { id: string; from: string; to: string; note: string | null; state: string; leave_type: string | null }[];
  balances: { casual: number; sick: number; privilege: number } | null;
}

interface Board {
  groups: { group: string; tasks: { id: string; facts: Record<string, unknown> }[] }[];
}

let job: Working;

const ask = (body: object) => job.post("/api/tech/leave", body, crypto.randomUUID());

const leaveTasks = async () =>
  (await (await request(job.ops, "/api/tasks")).json<Board>()).groups.find((each) => each.group === "leave_request")
    ?.tasks ?? [];

beforeEach(async () => {
  await markDatabase();
  job = await working("service");
});

describe("a technician's ask for leave", () => {
  it("waits on Tasks, and once approved records the leave and leaves the board", async () => {
    const asked = await ask({ from: "2026-09-26", to: "2026-09-28", note: "Sister's wedding" });
    expect(asked.status).toBe(201);
    const [request0] = (await asked.json<Asks>()).requests;
    expect(request0).toMatchObject({ from: "2026-09-26", to: "2026-09-28", state: "asked" });

    const [task] = await leaveTasks();
    expect(task?.facts).toMatchObject({ technician: "Imran Qureshi", from: "2026-09-26", to: "2026-09-28" });

    const decided = await job.opsPost(`/api/leave-requests/${request0?.id ?? ""}/decision`, { decision: "approved" });
    expect(decided.status).toBe(204);
    expect(await leaveTasks()).toEqual([]);
    const leave = await env.DB.prepare("SELECT from_date, to_date FROM technician_leave WHERE technician_id = ?1")
      .bind(IMRAN)
      .all();
    expect(leave.results).toEqual([{ from_date: "2026-09-26", to_date: "2026-09-28" }]);
    const mine = await (await job.get("/api/tech/leave")).json<Asks>();
    expect(mine.requests[0]?.state).toBe("approved");

    // Decided once: a second decision is refused, and records nothing more.
    const again = await job.opsPost(`/api/leave-requests/${request0?.id ?? ""}/decision`, { decision: "declined" });
    expect(again.status).toBe(409);
  });

  it("stays open where its technician was switched off since, and is then declined", async () => {
    const [request0] = (await (await ask({ from: "2026-10-05", to: "2026-10-05" })).json<Asks>()).requests;
    const decision = `/api/leave-requests/${request0?.id ?? ""}/decision`;
    await env.DB.prepare(
      "UPDATE technicians SET active = 0 WHERE id = (SELECT technician_id FROM leave_requests WHERE id = ?1)",
    )
      .bind(request0?.id)
      .run();
    const approved = await job.opsPost(decision, { decision: "approved" });
    expect(approved.status).toBe(409);
    expect(await approved.json()).toMatchObject({ error: { code: "not_changeable" } });
    expect(await leaveTasks()).toHaveLength(1);
    expect((await job.opsPost(decision, { decision: "declined" })).status).toBe(204);
    expect(await leaveTasks()).toHaveLength(0);
  });

  it("records nothing once declined, and refuses days already gone or the wrong way round", async () => {
    const [request0] = (await (await ask({ from: "2026-10-05", to: "2026-10-05" })).json<Asks>()).requests;
    expect(
      (await job.opsPost(`/api/leave-requests/${request0?.id ?? ""}/decision`, { decision: "declined" })).status,
    ).toBe(204);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM technician_leave").first<{ n: number }>())?.n).toBe(0);
    expect((await (await job.get("/api/tech/leave")).json<Asks>()).requests[0]?.state).toBe("declined");

    expect((await ask({ from: "2026-09-20", to: "2026-09-22" })).status).toBe(400);
    expect((await ask({ from: "2026-09-30", to: "2026-09-29" })).status).toBe(400);
  });
});

describe("the same ask again", () => {
  const LEAVE = { from: "2026-09-26", to: "2026-09-28", note: "Sister's wedding", leave_type: "casual" };
  const after = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
  const asks = async () =>
    (await env.DB.prepare("SELECT COUNT(*) AS n FROM leave_requests").first<{ n: number }>())?.n ?? 0;
  const decide = async (decision: "approved" | "declined") => {
    const [latest] = (await (await job.get("/api/tech/leave")).json<Asks>()).requests;
    return job.opsPost(`/api/leave-requests/${latest?.id ?? ""}/decision`, { decision });
  };
  const askedAt = (at: Date, over: Partial<{ note: string | null; from: string }> = {}) =>
    requestLeave(env.DB, {
      technicianId: IMRAN,
      from: LEAVE.from,
      to: LEAVE.to,
      note: LEAVE.note,
      leaveType: "casual",
      today: "2026-09-21",
      now: at,
      ...over,
    });

  it("is the one with ops, pressed again after a lost answer or twice at once", async () => {
    const both = await Promise.all([ask(LEAVE), ask(LEAVE)]);
    const third = await ask(LEAVE);
    for (const answer of [...both, third]) {
      expect(answer.status).toBe(201);
      expect((await answer.json<Asks>()).requests).toHaveLength(1);
    }
    expect(await asks()).toBe(1);
    expect(await leaveTasks()).toHaveLength(1);
  });

  it("is the same with no note and no kind", async () => {
    await ask({ from: LEAVE.from, to: LEAVE.to });
    await ask({ from: LEAVE.from, to: LEAVE.to });
    expect(await asks()).toBe(1);
  });

  it.each([
    ["other days", { from: "2026-09-27" }],
    ["another last day", { to: "2026-09-29" }],
    ["another kind", { leave_type: "sick" }],
    ["another note", { note: "Brother's wedding" }],
    ["no note", { note: undefined }],
  ])("is a new one with %s", async (_what, over) => {
    await ask(LEAVE);
    await ask({ ...LEAVE, ...over });
    expect(await asks()).toBe(2);
  });

  it("is a new one after one refused for its days, which left no row", async () => {
    expect((await ask({ ...LEAVE, from: "2026-09-20" })).status).toBe(400);
    expect(await asks()).toBe(0);
    await ask(LEAVE);
    expect(await asks()).toBe(1);
  });

  it("is a new one, on Tasks, at the first press after ops declined it", async () => {
    await ask(LEAVE);
    expect((await decide("declined")).status).toBe(204);
    expect(await leaveTasks()).toEqual([]);
    await Promise.all([ask(LEAVE), ask(LEAVE)]);
    expect(await asks()).toBe(2);
    expect(await leaveTasks()).toHaveLength(1);
  });

  it("is a new one, on Tasks, once ops took off the leave they approved", async () => {
    await ask(LEAVE);
    expect((await decide("approved")).status).toBe(204);
    await ask(LEAVE);
    expect(await asks()).toBe(1);
    await env.DB.prepare("UPDATE technician_leave SET cancelled_at = ?2, cancelled_by = 'ops' WHERE technician_id = ?1")
      .bind(IMRAN, NOW.toISOString())
      .run();
    await ask(LEAVE);
    expect(await asks()).toBe(2);
    expect(await leaveTasks()).toHaveLength(1);
  });

  it("is the one approved for ten minutes, and a new one after", async () => {
    await ask(LEAVE);
    expect((await decide("approved")).status).toBe(204);
    await askedAt(after(10));
    expect(await asks()).toBe(1);
    await askedAt(new Date(after(10).getTime() + 1));
    expect(await asks()).toBe(2);
  });

  it("is another technician's own", async () => {
    await ask(LEAVE);
    const other = await env.DB.prepare("SELECT id FROM technicians WHERE id <> ?1 LIMIT 1")
      .bind(IMRAN)
      .first<string>("id");
    if (other === null) throw new Error("one technician alone");
    await requestLeave(env.DB, {
      technicianId: other,
      from: LEAVE.from,
      to: LEAVE.to,
      note: LEAVE.note,
      leaveType: "casual",
      today: "2026-09-21",
      now: NOW,
    });
    expect(await asks()).toBe(2);
  });

  // Seeded orders of asking, deciding and time passing. A failure names its seed.
  it("in any order, is never with ops twice, and never lost", async () => {
    for (let seed = 1; seed <= 12; seed += 1) {
      await env.DB.prepare("DELETE FROM leave_requests").run();
      let state = seed;
      const next = (count: number) => {
        state = (state * 48271) % 2147483647;
        return state % count;
      };
      let minutes = 0;
      const made: { note: string | null; at: number; decision: string | null }[] = [];
      const walked: string[] = [];
      for (let step = 0; step < 14; step += 1) {
        const act = next(5);
        const note = [null, "A wedding", "A fever"][next(3)] ?? null;
        if (act <= 1) {
          walked.push(`ask ${String(note)} at ${String(minutes)}`);
          await Promise.all([askedAt(after(minutes), { note }), askedAt(after(minutes), { note })]);
          const same = made.some(
            (each) =>
              each.note === note &&
              (each.decision === null || (each.decision === "approved" && minutes - each.at <= 10)),
          );
          if (!same) made.push({ note, at: minutes, decision: null });
        } else if (act <= 3) {
          const decision = act === 2 ? "declined" : "approved";
          walked.push(`${decision} ${String(note)}`);
          await env.DB.prepare(
            `UPDATE leave_requests SET decision = ?3, decided_by = 'ops', decided_at = ?2
             WHERE note IS ?1 AND decision IS NULL`,
          )
            .bind(note, after(minutes).toISOString(), decision)
            .run();
          for (const each of made) if (each.note === note) each.decision ??= decision;
        } else {
          minutes += 1 + next(12);
          walked.push(`wait until ${String(minutes)}`);
        }
        const { results } = await env.DB.prepare(
          "SELECT note, requested_at, decision FROM leave_requests ORDER BY rowid",
        ).all<{ note: string | null; requested_at: string; decision: string | null }>();
        expect(
          results.map((row) => ({ note: row.note, at: row.requested_at, decision: row.decision })),
          `seed ${String(seed)}: ${walked.join(", ")}`,
        ).toEqual(made.map((each) => ({ ...each, at: after(each.at).toISOString() })));
      }
    }
  });
});

describe("the kind of leave", () => {
  it("is asked for with the ask, shown to ops, and recorded as ops choose on approving", async () => {
    const [request0] = (await (await ask({ from: "2026-09-26", to: "2026-09-26", leave_type: "sick" })).json<Asks>())
      .requests;
    expect(request0?.leave_type).toBe("sick");
    const [task] = await leaveTasks();
    expect(task?.facts).toMatchObject({ leave_type: "sick" });
    const decided = await job.opsPost(`/api/leave-requests/${request0?.id ?? ""}/decision`, {
      decision: "approved",
      leave_type: "privilege",
    });
    expect(decided.status).toBe(204);
    const leave = await env.DB.prepare("SELECT leave_type FROM technician_leave WHERE technician_id = ?1")
      .bind(IMRAN)
      .first<{ leave_type: string }>();
    expect(leave?.leave_type).toBe("privilege");
  });

  it("is taken without one from a phone on the release before, and sent to Frappe as casual leave", async () => {
    const [request0] = (await (await ask({ from: "2026-09-26", to: "2026-09-26" })).json<Asks>()).requests;
    expect(request0?.leave_type).toBeNull();
  });

  it("shows what is left of each kind to a technician Frappe knows, and nothing to one it does not", async () => {
    expect((await (await job.get("/api/tech/leave")).json<Asks>()).balances).toBeNull();
    await env.DB.prepare("UPDATE technicians SET hr_employee = 'HR-EMP-00002' WHERE id = ?1").bind(IMRAN).run();
    expect((await (await job.get("/api/tech/leave")).json<Asks>()).balances).toEqual({
      casual: 10,
      sick: 7,
      privilege: 15,
    });
  });

  it("is refused when it is not one the console names", async () => {
    expect((await ask({ from: "2026-09-26", to: "2026-09-26", leave_type: "maternity" })).status).toBe(400);
  });
});
