// Remedies (src/domain/care/remedies.ts, src/routes/ops/remedies.ts; docs/decisions/0143-remedies.md): free service
// visits Care give, at once within the limit ops set and a grant in the ledger; above it, awaiting a Customer Care
// manager on Tasks, who approves or declines; and the list, of the last 30 days or of the days asked. Every name and address here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { decideRemedy, REMEDIES_SHOWN } from "../../../src/domain/care/remedies.ts";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { captureLogs, markDatabase, NOW, request } from "../helpers.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { enforce, listStaff, opsAs, person } from "../ops/staff-fixtures.ts";

const ARJUN = "11111111-1111-4111-8111-111111111111";
const CARE = "care@maneman.test";
const LEAD = "lead@maneman.test";

const post = (app: App, path: string, body?: unknown) =>
  request(app, path, {
    method: "POST",
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const give = (visits: number) =>
  post(opsAs(person(CARE)), `/api/clients/${ARJUN}/remedies`, {
    visits,
    reason: "fit_problem",
    note: "Edge lifting two days after the fit.",
  });

const granted = async () =>
  (
    await env.DB.prepare(
      "SELECT COALESCE(SUM(visits), 0) AS n FROM credit_ledger WHERE person_id = ?1 AND kind = 'grant'",
    )
      .bind(ARJUN)
      .first<{ n: number }>()
  )?.n;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await listStaff(CARE, ["customer_care:act:national"]);
  await listStaff(LEAD, ["customer_care:manage:national"]);
  await insertPerson(ARJUN, "+919810000001", "Arjun Mehta");
  await env.DB.prepare(
    `INSERT INTO conversations (id, person_id, mobile_e164, state, opened_at, last_message_at, last_inbound_at,
       created_at, updated_at)
     VALUES ('8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d8e', ?1, '+919810000001', 'open', ?2, ?2, ?2, ?2, ?2)`,
  )
    .bind(ARJUN, NOW.toISOString())
    .run();
});

describe("a remedy", () => {
  it("within the limit is given at once, a grant in the ledger, and audited without the note", async () => {
    expect(await (await give(1)).json()).toMatchObject({ state: "given" });
    expect(await granted()).toBe(1);
    const { results } = await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'remedy.give'").all();
    expect(results).toEqual([{ detail: JSON.stringify({ visits: 1 }) }]);
  });

  it("above the limit awaits a manager on Tasks, who approves it, granting it and noting it in the chat", async () => {
    await give(1);
    const asked = await (await give(2)).json<{ id: string; state: string }>();
    expect(asked.state).toBe("awaiting");
    expect(await granted()).toBe(1);
    const tasks = (await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS)).tasks;
    expect(tasks.filter((task) => task.group === "remedy_approval")).toMatchObject([
      { id: asked.id, detail: "2 fit_problem" },
    ]);
    expect((await post(opsAs(person(LEAD)), `/api/remedies/${asked.id}/approve`)).status).toBe(200);
    expect(await granted()).toBe(3);
    const note = await env.DB.prepare("SELECT direction, text FROM chat_messages").first<{ text: string }>();
    expect(note).toMatchObject({ direction: "note" });
    expect(note?.text).toContain("2 free service visits");
    expect((await post(opsAs(person(LEAD)), `/api/remedies/${asked.id}/approve`)).status).toBe(404);
  });

  it("leaves Tasks once approved or declined, by the manager who decided it", async () => {
    await give(1);
    const approved = await (await give(2)).json<{ id: string }>();
    await post(opsAs(person(LEAD)), `/api/remedies/${approved.id}/approve`);
    const declined = await (await give(2)).json<{ id: string }>();
    await post(opsAs(person(LEAD)), `/api/remedies/${declined.id}/decline`);
    const exits = await env.DB.prepare(
      "SELECT task_group, subject_id, person_id, how, closed_by FROM task_exits ORDER BY subject_id = ?1 DESC",
    )
      .bind(approved.id)
      .all();
    expect(exits.results).toEqual([
      { task_group: "remedy_approval", subject_id: approved.id, person_id: ARJUN, how: "other", closed_by: LEAD },
      { task_group: "remedy_approval", subject_id: declined.id, person_id: ARJUN, how: "other", closed_by: LEAD },
    ]);
  });

  it("declined grants nothing", async () => {
    await give(1);
    const asked = await (await give(1)).json<{ id: string }>();
    expect((await post(opsAs(person(LEAD)), `/api/remedies/${asked.id}/decline`)).status).toBe(200);
    expect(await granted()).toBe(1);
    const listed = await (
      await request(opsAs(person(CARE)), "/api/remedies")
    ).json<{
      remedies: { id: string; state: string }[];
    }>();
    expect(listed.remedies.find((remedy) => remedy.id === asked.id)?.state).toBe("declined");
  });

  it("decided by two at once is decided by the first alone: nothing granted, noted or audited for the second", async () => {
    const { id } = await (await give(3)).json<{ id: string }>();
    const by = (who: string, approve: boolean) =>
      ({ id, approve, actor: { kind: "staff", id: who }, requestId: who, now: NOW }) as const;
    // The first decides between the second's read and its write.
    const meanwhile = new Proxy(env.DB, {
      get: (db, name) =>
        name === "batch"
          ? async (statements: D1PreparedStatement[]) => {
              expect(await decideRemedy(db, by("first@maneman.test", false))).toBe(true);
              return db.batch(statements);
            }
          : (Reflect.get(db, name) as (...given: unknown[]) => unknown).bind(db),
    });
    expect(await decideRemedy(meanwhile, by("second@maneman.test", true))).toBe(false);

    const kept = await env.DB.prepare("SELECT state, decided_by FROM remedies WHERE id = ?1").bind(id).first();
    expect(kept).toEqual({ state: "declined", decided_by: "first@maneman.test" });
    expect(await granted()).toBe(0);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM chat_messages").first("n")).toBe(0);
    const { results } = await env.DB.prepare(
      "SELECT action, actor FROM audit_log WHERE subject_id = ?1 AND action <> 'remedy.ask'",
    )
      .bind(id)
      .all();
    expect(results).toEqual([{ action: "remedy.decline", actor: "first@maneman.test" }]);
  });

  it("is listed by the client's name, or their number where they have given none", async () => {
    await give(1);
    const whom = async () => {
      const listed = await (
        await request(opsAs(person(CARE)), "/api/remedies")
      ).json<{ remedies: { person: object }[] }>();
      return listed.remedies.map((remedy) => remedy.person);
    };
    expect(await whom()).toEqual([{ id: ARJUN, name: "Arjun Mehta" }]);
    await env.DB.prepare("UPDATE people SET name = ''").run();
    expect(await whom()).toEqual([{ id: ARJUN, name: "", mobile: "+919810000001" }]);
  });

  it("past the limit is given at once by one who may approve it, recorded as their decision and so audited", async () => {
    await give(1);
    const given = await (
      await post(opsAs(person(LEAD)), `/api/clients/${ARJUN}/remedies`, {
        visits: 1,
        reason: "fit_problem",
        note: "A second edge lifting.",
      })
    ).json<{ id: string; state: string }>();
    expect(given.state).toBe("given");
    expect(await granted()).toBe(2);
    const row = await env.DB.prepare("SELECT decided_by FROM remedies WHERE id = ?1")
      .bind(given.id)
      .first<{ decided_by: string | null }>();
    expect(row?.decided_by).toBe(LEAD);
    const audit = await env.DB.prepare(
      "SELECT detail FROM audit_log WHERE action = 'remedy.give' ORDER BY id DESC",
    ).first<{ detail: string }>();
    expect(JSON.parse(audit?.detail ?? "{}")).toEqual({ visits: 1, past_limit: true });
    const tasks = (await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS)).tasks;
    expect(tasks.filter((task) => task.group === "remedy_approval")).toEqual([]);
  });

  it("is a manager's to approve, once the Staff list is enforced, and refused for an erased client", async () => {
    await give(1);
    const asked = await (await give(1)).json<{ id: string }>();
    await enforce();
    expect((await post(opsAs(person(CARE)), `/api/remedies/${asked.id}/approve`)).status).toBe(403);
    await env.DB.prepare("UPDATE people SET erased_at = ?1 WHERE id = ?2").bind(NOW.toISOString(), ARJUN).run();
    expect((await give(1)).status).toBe(404);
  });
});

describe("the list of remedies", () => {
  const given = (id: string, at: string, state = "given") =>
    env.DB.prepare(
      `INSERT INTO remedies (id, person_id, visits, reason, note, given_by, given_at, state)
       VALUES (?1, ?2, 1, 'fit_problem', 'Edge lifting.', ?3, ?4, ?5)`,
    )
      .bind(id, ARJUN, CARE, at, state)
      .run();

  const read = async (query = "") =>
    (await request(opsAs(person(CARE)), `/api/remedies${query}`)).json<{ remedies: { id: string }[]; more: boolean }>();
  const ids = async (query?: string) => (await read(query)).remedies.map((remedy) => remedy.id);

  it("holds every one awaiting and the last 30 days, or only the days asked", async () => {
    await given("long-ago", "2026-07-01T06:00:00.000Z");
    await given("long-awaited", "2026-07-02T06:00:00.000Z", "awaiting");
    await given("lately", "2026-09-10T06:00:00.000Z");

    expect(await ids()).toEqual(["long-awaited", "lately"]);
    expect(await ids("?from=2026-07-01&to=2026-07-01")).toEqual(["long-ago"]);
    expect(await ids("?to=2026-07-31")).toEqual(["long-awaited", "long-ago"]);
    expect(await ids("?from=2026-08-01")).toEqual(["lately"]);
    expect(await ids("?from=2026-12-01")).toEqual([]);
  });

  it("counts India's days, the first and the last included", async () => {
    // Midnight in India is 18:30 the evening before in UTC.
    await given("before", "2026-07-09T18:29:59.999Z");
    await given("first", "2026-07-09T18:30:00.000Z");
    await given("last", "2026-07-10T18:29:59.999Z");
    await given("after", "2026-07-10T18:30:00.000Z");
    expect(await ids("?from=2026-07-10&to=2026-07-10")).toEqual(["last", "first"]);
    expect((await request(opsAs(person(CARE)), "/api/remedies?from=10-07-2026")).status).toBe(400);
  });

  it("says when older ones matched than it lists", async () => {
    await env.DB.prepare(
      `WITH RECURSIVE each(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM each WHERE n < ?1)
       INSERT INTO remedies (id, person_id, visits, reason, note, given_by, given_at, state)
       SELECT 'many-' || n, ?2, 1, 'fit_problem', 'Edge lifting.', ?3, '2026-09-10T06:00:00.000Z', 'given' FROM each`,
    )
      .bind(REMEDIES_SHOWN, ARJUN, CARE)
      .run();
    expect(await read()).toMatchObject({ more: false });

    await given("one-more", "2026-09-09T06:00:00.000Z");
    const cut = await read();
    expect(cut.more).toBe(true);
    expect(cut.remedies).toHaveLength(REMEDIES_SHOWN);
    expect(cut.remedies.map((remedy) => remedy.id)).not.toContain("one-more");
  });
});
