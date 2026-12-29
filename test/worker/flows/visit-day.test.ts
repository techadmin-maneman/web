// The visit day's reminders as the engine sends them (src/domain/flows/visit-day.ts): a visit moved, and moved back; a
// message sent outside the engine; the senders of the release before, which see its messages as their own; and a flow
// that is off or cannot be read. When each goes is held in test/worker/messages/visit-message-text.test.ts and
// nudges.test.ts. NOW is Monday 21 September 2026, 12 noon in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { EVENING_BEFORE } from "../../../src/domain/flows/visit-day.ts";
import { serveTimed } from "../../../src/domain/flows/timed.ts";
import { createLogger } from "../../../src/log.ts";
import { markDatabase, NOW } from "../basics.ts";
import { aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { FIGURES, remindOfDemosSoon, remindOfTomorrow } from "./timed-pass.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
const HOUR = 3_600_000;
const EVENING = new Date("2026-09-21T12:30:00Z"); // 6 pm in India
const after = (hours: number, from = NOW): Date => new Date(from.getTime() + hours * HOUR);
/** 6 pm, and 8 pm in Pune. */
const PUNE_AT_8 = { national: 18, cities: new Map([["Pune", 20]]) };
const APPROVED: ReadonlySet<never> = new Set<never>();

const booked = async (start: Date, type = "consultation"): Promise<string> => {
  const { id = "" } = await aVisit({
    person_id: PERSON,
    type,
    status: "scheduled",
    window_start: start.toISOString(),
    technician_id: "t1",
    first_seen_at: "2026-09-01T06:30:00.000Z",
  });
  return id;
};
const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();
const move = (id: string, start: Date) =>
  run("UPDATE appointments SET window_start = ?2 WHERE id = ?1", id, start.toISOString());
const runs = async () =>
  (
    await env.DB.prepare("SELECT event, counted_from, outcome FROM flow_runs ORDER BY counted_from").all<{
      event: string;
      counted_from: string;
      outcome: string | null;
    }>()
  ).results;

beforeEach(async () => {
  await markDatabase();
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON });
  await aConsent(PERSON);
});

describe("a visit moved", () => {
  it("is reminded again two hours before a new time four hours on, and not before one sooner", async () => {
    const far = await booked(after(2));
    const near = await booked(after(1.9));
    expect(await remindOfDemosSoon(NOW, APPROVED)).toHaveLength(2);
    await move(far, after(6.1));
    await move(near, after(3.5));
    expect(await remindOfDemosSoon(after(3), APPROVED)).toEqual([]);
    expect(await remindOfDemosSoon(after(4.2), APPROVED)).toHaveLength(1);
    expect((await runs()).map(({ event, outcome }) => [event, outcome])).toEqual([
      ["visit_booked", "done"],
      ["visit_booked", "done"],
      ["visit_moved", "nothing_sent"],
      ["visit_moved", "done"],
    ]);
  });

  it("back to the time it had before is reminded once, by the run it had", async () => {
    const id = await booked(after(24));
    await run("UPDATE appointments SET service_city = 'Pune'");
    expect(await remindOfTomorrow(EVENING, PUNE_AT_8)).toEqual([]);
    await move(id, after(25));
    expect(await remindOfTomorrow(after(0.25, EVENING), PUNE_AT_8)).toEqual([]);
    await move(id, after(24));
    expect(await remindOfTomorrow(after(2, EVENING), PUNE_AT_8)).toHaveLength(1);
    expect(await remindOfTomorrow(after(3, EVENING), PUNE_AT_8)).toEqual([]);
    expect(await runs()).toMatchObject([{ outcome: null }, { outcome: "superseded" }]);
  });

  it("and back is reminded once, where its first run waited for the hour of its city and the other's went", async () => {
    const id = await booked(after(24));
    await run("UPDATE appointments SET service_city = 'Pune'");
    await remindOfTomorrow(EVENING, PUNE_AT_8);
    await move(id, after(25));
    expect(await remindOfTomorrow(after(2, EVENING), PUNE_AT_8)).toHaveLength(1);
    await move(id, after(24));
    expect(await remindOfTomorrow(after(2.25, EVENING), PUNE_AT_8)).toEqual([]);
  });

  it.each([
    ["the evening before", EVENING, 18, remindOfTomorrow],
    ["two hours before", NOW, 1.5, (now: Date) => remindOfDemosSoon(now, APPROVED)],
  ] as const)("and back is reminded once, where twenty others went before it: %s", async (_, first, hours, remind) => {
    for (let other = 0; other < 20; other += 1) await booked(after(hours - 0.5, first));
    const id = await booked(after(hours, first));
    expect(await remind(first)).toHaveLength(20);
    await move(id, after(hours + 0.25, first));
    expect(await remind(after(0.25, first))).toHaveLength(1);
    await move(id, after(hours, first));
    expect(await remind(after(0.5, first))).toEqual([]);
  });

  it("leaves the run it had with no place, as any other that has ended", async () => {
    const id = await booked(after(24));
    await remindOfTomorrow(EVENING);
    await move(id, after(25));
    await remindOfTomorrow(after(0.25, EVENING));
    const { results } = await run("SELECT step, step_since, step_left FROM flow_runs WHERE outcome = 'superseded'");
    expect(results).toEqual([{ step: null, step_since: null, step_left: null }]);
  });
});

describe("the senders of the release before", () => {
  const OLD_REMINDER = `SELECT a.id FROM appointments a
    WHERE a.window_start >= ?1 AND a.window_start < ?2 AND a.status IN ('scheduled', 'dispatched')
      AND a.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM outbound_messages m
        WHERE m.subject_id = a.id AND m.kind = 'visit_reminder' AND m.created_at >= ?3)`;
  const OLD_SOON = `SELECT a.id FROM appointments a
    WHERE a.window_start > ?1 AND a.window_start <= ?2 AND a.type = 'consultation'
      AND NOT EXISTS (SELECT 1 FROM outbound_messages m
        WHERE m.subject_id = a.id AND m.kind = 'consultation_soon' AND m.created_at >= ?3)`;
  const found = async (sql: string, ...values: string[]) =>
    (
      await env.DB.prepare(sql)
        .bind(...values)
        .all()
    ).results;

  it("find nothing left to send after the engine", async () => {
    await booked(after(24));
    await booked(after(2));
    const tomorrow = ["2026-09-21T18:30:00.000Z", "2026-09-22T18:30:00.000Z", "2026-09-20T18:30:00.000Z"];
    const soon = [NOW.toISOString(), after(2).toISOString(), after(-4).toISOString()];
    expect(await found(OLD_REMINDER, ...tomorrow)).toHaveLength(1);
    expect(await found(OLD_SOON, ...soon)).toHaveLength(1);
    await remindOfDemosSoon(NOW, APPROVED);
    await remindOfTomorrow(EVENING);
    expect(await found(OLD_REMINDER, ...tomorrow)).toEqual([]);
    expect(await found(OLD_SOON, ...soon)).toEqual([]);
  });

  it("have what they sent counted, with no run behind it", async () => {
    const id = await booked(after(24));
    await run(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
       VALUES ('sent-before', ?1, ?2, 'visit_reminder', 'appointment', ?3, 'sent', ?1)`,
      EVENING.toISOString(),
      PERSON,
      id,
    );
    expect(await remindOfTomorrow(after(0.25, EVENING))).toEqual([]);
  });
});

describe("a reminder", () => {
  it("is written for a client who said no, for the queue to pass by", async () => {
    const other = "22222222-2222-4222-8222-222222222222";
    await aPerson({ id: other });
    await aConsent(other, { granted: 0 });
    const id = await booked(after(24));
    await run("UPDATE appointments SET person_id = ?2 WHERE id = ?1", id, other);
    expect(await remindOfTomorrow(EVENING)).toHaveLength(1);
    expect(await env.DB.prepare("SELECT state FROM outbound_messages").first("state")).toBe("queued");
    expect(await env.DB.prepare("SELECT result FROM flow_steps_done").first("result")).toBe("not_sent");
  });

  it("two hours before begins no run for a visit that is no demo", async () => {
    await booked(after(2), "service");
    expect(await remindOfDemosSoon(NOW, APPROVED)).toEqual([]);
    expect(await runs()).toEqual([]);
    await booked(after(2));
    expect(await remindOfDemosSoon(NOW, APPROVED)).toHaveLength(1);
    expect(await runs()).toHaveLength(1);
  });

  it("goes once from two passes at once", async () => {
    await booked(after(24));
    const both = await Promise.all([remindOfTomorrow(EVENING), remindOfTomorrow(EVENING)]);
    expect(both.flat()).toHaveLength(1);
  });

  it("is not sent for a visit called off since its run began, which is left", async () => {
    const id = await booked(after(24));
    await run("UPDATE appointments SET service_city = 'Pune'");
    await remindOfTomorrow(EVENING, PUNE_AT_8);
    await run("UPDATE appointments SET status = 'cancelled' WHERE id = ?1", id);
    expect(await remindOfTomorrow(after(2, EVENING), PUNE_AT_8)).toEqual([]);
    expect(await runs()).toMatchObject([{ outcome: "left" }]);
  });
});

describe("a flow that is off or cannot be read", () => {
  const pass = async () =>
    serveTimed({ db: env.DB, now: EVENING, log: createLogger(), hours: 18, figures: FIGURES }, [EVENING_BEFORE]);

  it("sends nothing, and says why only where it cannot be read", async () => {
    await booked(after(24));
    await run("UPDATE flows SET is_on = 0 WHERE id = 'day'");
    expect(await pass()).toEqual({ messages: [], flows: [{ id: "day", name: "Visit day", problems: [] }] });
    await run("UPDATE flows SET is_on = 1 WHERE id = 'day'");
    await run(
      "INSERT INTO flow_versions (flow_id, version, definition, live_at) VALUES ('day', 3, '{}', ?1)",
      NOW.toISOString(),
    );
    expect(await pass()).toEqual({
      messages: [],
      flows: [{ id: "day", name: "Visit day", problems: ["version 3 cannot be read"] }],
    });
  });
});
