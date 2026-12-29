// The reminder of the next service as the engine sends it (src/domain/flows/next-service.ts): counted from the due day as
// it stands, though the cadence changed while the run was open, once a last visit, twenty a pass, written after
// a no too, ended once the client is at risk, and seen by the sender of the release before. When it goes is held in
// test/worker/booking/next-visit.test.ts. Every number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import { NEXT_VISIT_DAYS } from "../../../src/policy/next-visit.ts";
import { aConsent, aPerson, aVisit } from "../fixtures/index.ts";
import { countRowsRead, markDatabase } from "../basics.ts";
import { remindOfNextService } from "./timed-pass.ts";

const PERSON = "99999999-9999-4999-8999-999999999999";
/** 6 pm in India so many days after Monday 21 September 2026, and so many hours after that. */
const evening = (days = 0, hours = 0) => new Date(Date.parse("2026-09-21T12:30:00Z") + (days * 24 + hours) * 3_600_000);
const remind = (now: Date, days: Partial<typeof NEXT_VISIT_DAYS> = {}) =>
  remindOfNextService(now, { ...NEXT_VISIT_DAYS, ...days });

const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();
/** Done on 29 August: due 30 days on, on 28 September. */
const served = (id: string, person = PERSON, start = "2026-08-29T04:30:00.000Z") =>
  aVisit({ id, person_id: person, type: "service", status: "completed", window_start: start });
const runs = async () =>
  (await env.DB.prepare("SELECT subject_id, step, outcome FROM flow_runs ORDER BY subject_id").all()).results;
const results = async () => (await env.DB.prepare("SELECT step, result FROM flow_steps_done").all()).results;

/** What the release before asked of the messages before it wrote one. */
const SENT_BEFORE =
  "SELECT COUNT(*) AS n FROM outbound_messages m WHERE m.subject_id = ?1 AND m.kind = 'next_service_reminder'";

beforeEach(async () => {
  await markDatabase();
  await aPerson({ id: PERSON, mobile_e164: "+919810000091" });
});

describe("the reminder of the next service", () => {
  it("goes once a last visit, and its run ends as the client becomes at risk", async () => {
    await served("v1");
    expect(await remind(evening())).toHaveLength(1);
    expect(await remind(evening(0, 1))).toEqual([]);
    expect(await remind(evening(7))).toEqual([]);
    expect(await runs()).toEqual([{ subject_id: "v1", step: "past_due", outcome: null }]);
    expect(await remind(evening(14))).toEqual([]);
    expect(await runs()).toEqual([{ subject_id: "v1", step: null, outcome: "care_task" }]);
  });

  it("is one entry in the client's data, though a run walked from its start then finds the reminder of a day past already gone", async () => {
    await served("v1");
    await remind(evening());
    await run("UPDATE flow_runs SET walked_version = NULL, step = NULL");
    await remind(evening(14));
    expect(await results()).toHaveLength(2);
    const { flow_steps } = await readPersonData(env.DB, env.BACKUPS, PERSON);
    expect(flow_steps).toMatchObject([{ name: "Next service", message: "next_service_reminder" }]);
  });

  it("ends as done where the next was booked before then", async () => {
    await served("v1");
    await remind(evening());
    await aVisit({ id: "v2", person_id: PERSON, type: "service", status: "scheduled" });
    await remind(evening(14));
    expect(await runs()).toEqual([{ subject_id: "v1", step: null, outcome: "done" }]);
  });

  it("is written after a no too, for the client's app, and says it was not sent", async () => {
    await served("v1");
    await aConsent(PERSON, { granted: 0 });
    expect(await remind(evening())).toHaveLength(1);
    expect(await results()).toEqual([{ step: "due_reminder", result: "not_sent" }]);
  });

  it("goes past its day until the client is at risk, a pass late or a week", async () => {
    await served("v1");
    expect(await remind(evening(13))).toHaveLength(1);
    expect(await results()).toEqual([{ step: "overdue_reminder", result: "sent" }]);
  });

  it("goes twenty a pass, the earliest visits first, and one left over follows a cadence changed since", async () => {
    const people = await Promise.all(
      Array.from({ length: 21 }, (_, each) => aPerson({ mobile_e164: `+9198100001${String(each + 10)}` })),
    );
    const last = people.at(-1)?.id ?? "";
    for (const [each, { id = "" }] of people.entries())
      await served(`v${String(each)}`, id, `2026-08-29T04:${String(each + 10)}:00.000Z`);
    expect(await remind(evening())).toHaveLength(20);
    const left = env.DB.prepare(
      "SELECT subject_id FROM flow_runs r WHERE NOT EXISTS (SELECT 1 FROM flow_steps_done d WHERE d.run_id = r.id)",
    );
    expect((await left.all()).results).toEqual([{ subject_id: "v20" }]);

    // Their service now falls due in November: not today, but a week before that.
    await run("UPDATE people SET service_every_days = 75 WHERE id = ?1", last);
    expect(await remind(evening(0, 1))).toEqual([]);
    expect(await remind(evening(44))).toEqual([]);
    expect(await remind(evening(45))).toHaveLength(1);
  });

  it("is held while a visit is booked, and goes that evening once it is called off", async () => {
    await served("v1");
    await remind(evening(), { reminder_before_due: 14 });
    await run("DELETE FROM flow_steps_done");
    await run("DELETE FROM outbound_messages");
    await run("UPDATE flow_runs SET step = NULL");
    await aVisit({ id: "v2", person_id: PERSON, type: "service", status: "scheduled" });
    expect(await remind(evening(0, 1))).toEqual([]);
    await run("UPDATE appointments SET status = 'cancelled' WHERE id = 'v2'");
    expect(await remind(evening(0, 2))).toHaveLength(1);
  });

  it("goes to nobody erased, and nobody whose last visit was counted wrong", async () => {
    await served("v1");
    await run("UPDATE people SET erased_at = '2026-09-20T00:00:00.000Z'");
    expect(await remind(evening())).toEqual([]);
    await run("UPDATE people SET erased_at = NULL");
    await run("UPDATE appointments SET deleted_at = '2026-09-20T00:00:00.000Z'");
    expect(await remind(evening())).toEqual([]);
  });

  it("begins no run before its first day, once the client is at risk, or with a visit booked", async () => {
    // Others' cadences widen the visits read, each then held to its own client's due day.
    await aPerson({ mobile_e164: "+919810000092", service_every_days: 14 });
    await aPerson({ mobile_e164: "+919810000093", service_every_days: 90 });
    await served("v1");
    await remind(evening(-1)); // due in 8 days
    await remind(evening(21)); // 14 days past due
    expect(await runs()).toEqual([]);
    await aVisit({ id: "v2", person_id: PERSON, type: "service", status: "scheduled" });
    await remind(evening());
    expect(await runs()).toEqual([]);
    await run("DELETE FROM appointments WHERE id = 'v2'");
    await remind(evening());
    expect(await runs()).toHaveLength(1);
  });

  it("is seen by the sender of the release before, and one that sender wrote is counted", async () => {
    await served("v1");
    await remind(evening());
    expect(await env.DB.prepare(SENT_BEFORE).bind("v1").first("n")).toBe(1);
    await run("DELETE FROM flow_steps_done");
    await run("UPDATE outbound_messages SET flow_run_id = NULL, flow_step = NULL");
    await run("DELETE FROM flow_runs");
    expect(await remind(evening(0, 1))).toEqual([]);
    expect(await results()).toEqual([{ step: "due_reminder", result: "sent" }]);
  });

  it("reads little of a run that only waits for its client to be at risk, and ends it that evening", async () => {
    const reads = async (now: Date) => {
      const read = countRowsRead();
      expect(await remind(now)).toEqual([]);
      const rows = read();
      vi.restoreAllMocks();
      return rows;
    };
    const serve = async (from: number, to: number) => {
      for (let each = from; each < to; each += 1) {
        const { id } = await aPerson({ mobile_e164: `+9198100002${String(each + 10)}` });
        await served(`v${String(each)}`, id);
      }
      expect(await remind(evening())).toHaveLength(to - from);
    };
    await serve(0, 5);
    const five = await reads(evening(0, 1));
    await serve(5, 10);
    const ten = await reads(evening(0, 2));
    expect((ten - five) / 5).toBeLessThanOrEqual(13);

    // One client's service now falls due after 14 days, so they are at risk already; the rest are not yet.
    await run("UPDATE people SET service_every_days = 14 WHERE id = (SELECT person_id FROM flow_runs LIMIT 1)");
    expect(await remind(evening(7))).toEqual([]);
    expect((await runs()).filter(({ outcome }) => outcome === "care_task")).toHaveLength(1);
  });

  it("reads nothing more for the runs that have ended", async () => {
    for (let each = 0; each < 5; each += 1) {
      const { id } = await aPerson({ mobile_e164: `+9198100003${String(each + 10)}` });
      await served(`v${String(each)}`, id);
    }
    await remind(evening());
    await remind(evening(14));
    expect(new Set((await runs()).map(({ outcome }) => outcome))).toEqual(new Set(["care_task"]));
    const reads = async (hours: number) => {
      const read = countRowsRead();
      await remind(evening(14, hours));
      const rows = read();
      vi.restoreAllMocks();
      return rows;
    };
    const ended = await reads(1);
    await run("UPDATE outbound_messages SET flow_run_id = NULL, flow_step = NULL");
    await run("DELETE FROM flow_steps_done");
    await run("DELETE FROM flow_runs");
    expect(ended).toBe(await reads(2));
  });

  it("leaves no run open past any day it could go, whatever ops set", async () => {
    await served("v1");
    await aConsent(PERSON, { granted: 0 });
    await remind(evening());
    await run("UPDATE appointments SET status = 'cancelled'");
    await remind(evening(100));
    expect(await runs()).toEqual([{ subject_id: "v1", step: "past_due", outcome: null }]);
    await remind(evening(160));
    expect((await runs())[0]).toMatchObject({ step: null, outcome: "nothing_sent" });
  });
});
