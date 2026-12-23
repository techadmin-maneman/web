// The engine taking a flow over (src/domain/flows/runs.ts): what was recorded before the flow began starts no run, and
// what is recorded from then on does. Those from before are placed by hand, at a wait, by src/domain/flows/placing.ts.
// NOW is Monday 21 September 2026, 12 noon in India. Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import runbook from "../../../docs/runbook/tryon-and-whatsapp.md?raw";
import { AFTER_DEMO, AFTER_FIT, FIT_NUDGES, INVITE } from "../../../src/domain/flows/after-visit.ts";
import { CREDITS_ENDING } from "../../../src/domain/flows/credits-ending.ts";
import { NEXT_SERVICE } from "../../../src/domain/flows/next-service.ts";
import { OWN_PATCH_NUDGE } from "../../../src/domain/flows/own-patch.ts";
import { placePeople } from "../../../src/domain/flows/placing.ts";
import { EVENING_BEFORE } from "../../../src/domain/flows/visit-day.ts";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { markDatabase, NOW } from "../basics.ts";
import { aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { passOf } from "./timed-pass.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
const EIGHT = new Date("2026-09-21T14:30:00.000Z");
const later = (at: Date, ms: number) => new Date(at.getTime() + ms);
const DAY_MS = 86_400_000;

const beginsAt = (at: Date) => env.DB.prepare("UPDATE flows SET begins_at = ?1").bind(at.toISOString()).run();
const runs = () => env.DB.prepare("SELECT COUNT(*) AS n FROM flow_runs").first("n");
const kinds = async () =>
  (await env.DB.prepare("SELECT kind FROM outbound_messages ORDER BY created_at").all<{ kind: string }>()).results.map(
    ({ kind }) => kind,
  );
const done = (type: string, start: string, closed = NOW.toISOString()) =>
  aVisit({ person_id: PERSON, technician_id: "t1", type, status: "completed", window_start: start, synced_at: closed });
const booked = () =>
  aVisit({
    id: "v1",
    person_id: PERSON,
    technician_id: "t1",
    first_seen_at: NOW.toISOString(),
    window_start: "2026-09-22T06:30:00.000Z",
  });
const creditsEnding = () =>
  grantCredits(env.DB, {
    personId: PERSON,
    visits: 1,
    source: "ops",
    sourceId: "o1",
    now: new Date("2026-01-05T06:30:00Z"),
    expiresAt: new Date("2026-10-21T18:29:59.999Z"),
  }).run();
const agreedToLaunches = () =>
  aConsent(PERSON, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1", granted: 1 });
const told = (kind: string, subjectKind: string, subject: string) =>
  env.DB.prepare(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
     VALUES (?1, ?2, ?3, ?1, ?4, ?5, 'sent', ?2)`,
  )
    .bind(kind, NOW.toISOString(), PERSON, subjectKind, subject)
    .run();

/** The start of today in India: the first day the reminder of what falls due may go. */
const TODAY = new Date("2026-09-20T18:30:00.000Z");
const FLOWS = [
  ["tomorrow's visit", EVENING_BEFORE, NOW, booked],
  ["a demo done", AFTER_DEMO, NOW, () => done("consultation", "2026-09-21T04:30:00.000Z")],
  ["a fit done", AFTER_FIT, NOW, () => done("first_fit", "2026-09-21T04:30:00.000Z")],
  [
    "a second service done",
    INVITE,
    NOW,
    async () => {
      await done("service", "2026-08-21T04:30:00.000Z");
      await done("service", "2026-09-21T04:30:00.000Z");
      await agreedToLaunches();
    },
  ],
  [
    "a patch of their own",
    OWN_PATCH_NUDGE,
    NOW,
    async () => {
      await env.DB.prepare(
        "INSERT INTO current_patches (id, person_id, kind, recorded_at) VALUES ('p', ?1, 'mono', ?2)",
      )
        .bind(PERSON, NOW.toISOString())
        .run();
      await agreedToLaunches();
      await told("own_patch_welcome", "person", PERSON);
    },
  ],
  [
    "a service coming due",
    NEXT_SERVICE,
    TODAY,
    () => done("service", "2026-08-29T04:30:00.000Z", "2026-08-29T06:30:00.000Z"),
  ],
  ["credits running out", CREDITS_ENDING, TODAY, creditsEnding],
] as const;

beforeEach(async () => {
  await markDatabase();
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON, mobile_e164: "+919810000091" });
});

describe("a flow the engine takes over", () => {
  it.each(FLOWS)("is entered only for what came about from then on, %s", async (_, source, came, record) => {
    await record();
    const pass = source === OWN_PATCH_NUDGE ? later(EIGHT, 3 * DAY_MS) : EIGHT;
    await beginsAt(later(came, 1));
    expect(await passOf([source], pass)).toEqual([]);
    expect(await runs()).toBe(0);
    await beginsAt(came);
    expect(await passOf([source], pass)).toHaveLength(1);
    expect(await runs()).toBe(1);
  });

  it.each([
    [
      "by the client",
      `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, now_start, created_at)
       SELECT 'c1', id, person_id, 'moved', 'free', '2026-09-23T06:30:00.000Z', window_start, ?1 FROM appointments`,
    ],
    [
      "by ops",
      `INSERT INTO dispatch_moves (id, appointment_id, was_technician_id, now_technician_id, was_start, now_start, reason,
         actor, created_at, updated_at)
       SELECT 'm1', id, 't1', 't1', '2026-09-23T06:30:00.000Z', window_start, 'client_asked', 'ops@localhost', ?1, ?1
       FROM appointments`,
    ],
  ])("is entered for a visit booked before and moved since, %s", async (_, moved) => {
    await booked();
    await beginsAt(later(NOW, 1));
    await env.DB.prepare(moved).bind(later(NOW, 60_000).toISOString()).run();
    expect(await passOf([EVENING_BEFORE], EIGHT)).toHaveLength(1);
  });

  it("is not entered for a visit booked before and given to another technician at the same time", async () => {
    await booked();
    await beginsAt(later(NOW, 1));
    await env.DB.prepare(
      `INSERT INTO dispatch_moves (id, appointment_id, was_technician_id, now_technician_id, was_start, now_start, reason,
         actor, created_at, updated_at)
       SELECT 'm1', id, NULL, 't1', window_start, window_start, 'zone_rebalance', 'ops@localhost', ?1, ?1 FROM appointments`,
    )
      .bind(later(NOW, 60_000).toISOString())
      .run();
    expect(await passOf([EVENING_BEFORE], EIGHT)).toEqual([]);
  });

  it("is entered again for credits it has reminded of, where ops bring the day nearer", async () => {
    await creditsEnding();
    await beginsAt(TODAY);
    expect(await passOf([CREDITS_ENDING], EIGHT)).toHaveLength(1);
    const nearer = { figures: { creditReminderDays: { first: 20, last: 7 } } };
    const pass = later(EIGHT, 10 * DAY_MS);
    await beginsAt(pass);
    expect(await passOf([CREDITS_ENDING], pass, nearer)).toHaveLength(1);
    expect(await runs()).toBe(2);
  });

  it("starts nothing without the moment it began", async () => {
    await booked();
    await env.DB.prepare("UPDATE flows SET begins_at = NULL").run();
    expect(await passOf([EVENING_BEFORE], EIGHT)).toEqual([]);
  });
});

describe("placing one from before", () => {
  const place = (wait: string, apply: boolean, now = NOW) =>
    placePeople(env.DB, { flow: "after", wait, people: [PERSON], apply }, now);

  beforeEach(async () => {
    await done("consultation", "2026-09-19T04:30:00.000Z");
    await beginsAt(later(NOW, 1));
  });

  it("says who, at which wait and what comes, and writes nothing until told to", async () => {
    expect(await place("two_days", false)).toMatchObject([
      {
        person: PERSON,
        state: "to_place",
        coming: [
          { wait: "two_days", when: "now" },
          { wait: "week", when: "to_come" },
        ],
      },
    ]);
    expect(await runs()).toBe(0);
  });

  it("tells a wait in days from one in hours, which has a time", async () => {
    const [placed] = await place("few_hours", false);
    expect(placed?.coming.map(({ wait, byDay }) => [wait, byDay])).toEqual([
      ["few_hours", false],
      ["two_days", true],
      ["week", true],
    ]);
  });

  it("enters one run once, which sends from that wait on and nothing before it", async () => {
    await agreedToLaunches();
    expect(await place("two_days", true, later(NOW, 1))).toMatchObject([{ state: "placed" }]);
    expect(await place("few_hours", true, later(NOW, 2))).toMatchObject([{ state: "in_it" }]);
    expect((await env.DB.prepare("SELECT walked_version, step FROM flow_runs").all()).results).toEqual([
      { walked_version: 2, step: "two_days" },
    ]);
    await passOf([AFTER_DEMO, FIT_NUDGES], EIGHT);
    await passOf([AFTER_DEMO, FIT_NUDGES], EIGHT);
    expect(await kinds()).toEqual(["fit_nudge"]);
  });

  it("sends again nothing already sent", async () => {
    await agreedToLaunches();
    const visit = await env.DB.prepare("SELECT id FROM appointments").first<string>("id");
    await told("fit_nudge", "appointment", visit ?? "");
    await place("two_days", true, later(NOW, 1));
    expect(await passOf([AFTER_DEMO, FIT_NUDGES], EIGHT)).toEqual([]);
  });

  it("places the next of theirs when run again, and never a visit before the last one done", async () => {
    await env.DB.prepare("DELETE FROM appointments").run();
    await done("consultation", "2026-09-15T04:30:00.000Z");
    await done("consultation", "2026-09-19T04:30:00.000Z");
    expect(await place("week", true, later(NOW, 1))).toMatchObject([
      { state: "placed", about: { moment: "2026-09-19T04:30:00.000Z" } },
    ]);
    expect(await place("week", true, later(NOW, 2))).toMatchObject([{ state: "in_it" }]);

    const day = { flow: "day", wait: "evening_before", people: [PERSON], apply: true };
    for (const start of ["2026-09-26T06:30:00.000Z", "2026-09-22T06:30:00.000Z"])
      await aVisit({ person_id: PERSON, technician_id: "t1", window_start: start });
    const placed = async (ms: number) => {
      const [one] = await placePeople(env.DB, day, later(NOW, ms));
      return [one?.state, one?.about?.moment];
    };
    expect(await placed(3)).toEqual(["placed", "2026-09-22T06:30:00.000Z"]);
    expect(await placed(4)).toEqual(["placed", "2026-09-26T06:30:00.000Z"]);
    expect((await placed(5))[0]).toBe("in_it");
  });

  it("places an earlier fit too, whose later check-in is still to come", async () => {
    await env.DB.prepare("DELETE FROM appointments").run();
    await done("first_fit", "2026-09-08T04:30:00.000Z");
    await done("replacement", "2026-09-19T04:30:00.000Z");
    const weeks = { flow: "fit", wait: "weeks", people: [PERSON], apply: true };
    const moments: unknown[] = [];
    for (const ms of [1, 2, 3]) moments.push((await placePeople(env.DB, weeks, later(NOW, ms)))[0]);
    expect(moments).toMatchObject([
      { state: "placed", about: { moment: "2026-09-19T04:30:00.000Z" } },
      { state: "placed", about: { moment: "2026-09-08T04:30:00.000Z" } },
      { state: "in_it" },
    ]);
  });

  it("passes over the first reminder of credits for one placed at the last", async () => {
    await creditsEnding();
    const credits = { flow: "credits", people: [PERSON] };
    const [first] = await placePeople(env.DB, { ...credits, wait: "first_days", apply: false }, NOW);
    expect(first?.coming.map(({ wait }) => wait)).toEqual(["first_days", "last_days"]);
    await placePeople(env.DB, { ...credits, wait: "last_days", apply: true }, later(NOW, 1));
    const { results } = await env.DB.prepare("SELECT step, result FROM flow_steps_done").all();
    expect(results).toEqual([{ step: "first", result: "passed_over" }]);
  });

  it("places nobody erased since they were read", async () => {
    const erasedFirst = Object.assign(Object.create(env.DB) as D1Database, {
      prepare: (sql: string) => env.DB.prepare(sql),
      batch: async (statements: D1PreparedStatement[]) => {
        await env.DB.prepare("UPDATE people SET erased_at = ?1").bind(NOW.toISOString()).run();
        return env.DB.batch(statements);
      },
    });
    const week = { flow: "after", wait: "week", people: [PERSON], apply: true };
    expect(await placePeople(erasedFirst, week, later(NOW, 1))).toMatchObject([{ state: "changed" }]);
    expect(await runs()).toBe(0);
  });

  it("places nobody the flow is not about, and refuses a wait it has not", async () => {
    await env.DB.prepare("UPDATE appointments SET status = 'cancelled'").run();
    expect(await place("week", true, later(NOW, 1))).toMatchObject([{ state: "none" }]);
    await expect(place("no_such_wait", true)).rejects.toThrow("no timed flow after has a wait no_such_wait");
  });
});

describe("a rollback to the release before", () => {
  it.each(FLOWS)("finds each run on a version it can read, %s", async (_, source, came, record) => {
    await record();
    await beginsAt(came);
    await passOf([source], source === OWN_PATCH_NUDGE ? later(EIGHT, 3 * DAY_MS) : EIGHT);
    const { results } = await env.DB.prepare(
      `SELECT r.version, r.walked_version, v.published_at IS NOT NULL AS is_read FROM flow_runs r
       JOIN flow_versions v ON v.flow_id = r.flow_id AND v.version = r.version`,
    ).all();
    expect(results).toEqual([{ version: 1, walked_version: 2, is_read: 1 }]);
  });

  it("goes on with a run where it was, and so does the release after it, each message once", async () => {
    await agreedToLaunches();
    await done("consultation", "2026-09-21T04:30:00.000Z");
    const evening = async (days: number) => {
      await passOf([AFTER_DEMO, FIT_NUDGES], later(EIGHT, days * DAY_MS));
      return kinds();
    };
    expect(await evening(0)).toEqual(["consultation_follow_up"]);
    // The release before reads neither the new versions nor the column that names one.
    await env.DB.prepare("UPDATE flow_versions SET in_force_at = published_at").run();
    const walked = await env.DB.prepare("SELECT walked_version FROM flow_runs").first("walked_version");
    await env.DB.prepare("UPDATE flow_runs SET walked_version = NULL").run();
    expect(await evening(2)).toEqual(["consultation_follow_up", "fit_nudge"]);
    await env.DB.prepare("UPDATE flow_versions SET in_force_at = '2026-01-01T00:00:00.000Z'").run();
    await env.DB.prepare("UPDATE flow_runs SET walked_version = ?1").bind(walked).run();
    expect(await evening(3)).toEqual(["consultation_follow_up", "fit_nudge"]);
    expect(await evening(7)).toEqual(["consultation_follow_up", "fit_nudge", "fit_last_nudge"]);
  });
});

const CREDIT_ENTRY = `INSERT INTO credit_ledger (id, person_id, kind, visits, grant_id, source_kind, source_id, created_at)
  SELECT ?1, person_id, ?1, ?2, id, 'appointment', 'b1', ?3 FROM credit_ledger WHERE source_id = 'o1'`;
const entry = (kind: string, visits: number) =>
  env.DB.prepare(CREDIT_ENTRY).bind(kind, visits, NOW.toISOString()).run();
const NEARER = { first: 45, last: 7 };
/** The first reminder day of each, 21 September, was still to come. */
const NOT_YET_DUE = new Date("2026-09-19T06:30:00.000Z");
const CHANGED_SINCE = [
  {
    what: "ops bring the first reminder of credits nearer",
    source: CREDITS_ENDING,
    wait: "first_days",
    began: NOT_YET_DUE,
    before: creditsEnding,
    change: () =>
      env.DB.prepare(
        "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('credit_reminder_days', ?1, 'ops@localhost', ?2)",
      )
        .bind(JSON.stringify(NEARER), NOW.toISOString())
        .run(),
    figures: { creditReminderDays: NEARER },
  },
  {
    what: "a client's days between services are shortened",
    source: NEXT_SERVICE,
    wait: "before_due",
    began: NOT_YET_DUE,
    before: () => done("service", "2026-09-06T04:30:00.000Z", "2026-09-06T06:30:00.000Z"),
    change: () => env.DB.prepare("UPDATE people SET service_every_days = 20").run(),
  },
  {
    what: "a client due a service cancels the visit they had",
    source: NEXT_SERVICE,
    wait: "before_due",
    began: later(NOW, 1),
    before: async () => {
      await done("service", "2026-08-29T04:30:00.000Z", "2026-08-29T06:30:00.000Z");
      await booked();
    },
    change: () => env.DB.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = 'v1'").run(),
  },
  {
    what: "a cancel gives a free visit back",
    source: CREDITS_ENDING,
    wait: "first_days",
    began: later(NOW, 1),
    before: async () => {
      await creditsEnding();
      await entry("redeem", -1);
    },
    change: () => entry("restore", 1),
  },
];

/** The people the runbook's own search finds for a flow, as at `now`. */
async function searched(flow: string, now: Date): Promise<(string | null)[]> {
  const section = runbook.split("## Placing people in a timed flow")[1]?.split("\n## ")[0] ?? "";
  const visits = /```sql\s([\s\S]+?);\s+```/.exec(section)?.[1];
  const credits = /For `credits`[\s\S]*?```sql\s([^;]+);/.exec(section)?.[1];
  const search = (flow === "credits" ? credits : visits) ?? "";
  const { results } = await env.DB.prepare(search.replaceAll("'now'", "?1").replace("<flow>", flow))
    .bind(now.toISOString())
    .all<{ person_id: string | null }>();
  return results.map(({ person_id: person }) => person);
}

describe("one from before whom a change since makes due", () => {
  it.each(CHANGED_SINCE)(
    "gets nothing by itself where $what, and is found and placed by hand",
    async ({ source, wait, began, before, change, figures }) => {
      const pass = () => passOf([source], EIGHT, figures === undefined ? {} : { figures });
      await before();
      await beginsAt(began);
      await change();
      expect(await pass()).toEqual([]);
      expect(await runs()).toBe(0);

      expect(await searched(source.flow, EIGHT)).toContain(PERSON);
      const given = { flow: source.flow, wait, people: [PERSON], apply: true };
      expect(await placePeople(env.DB, given, EIGHT)).toMatchObject([{ state: "placed" }]);
      expect(await pass()).toHaveLength(1);
    },
  );

  it.each(CHANGED_SINCE)(
    "is no matter to one whose first came after the switch, where $what",
    async ({ source, before, change, figures }) => {
      await beginsAt(new Date("2026-01-01T00:00:00.000Z"));
      await before();
      await change();
      expect(await passOf([source], EIGHT, figures === undefined ? {} : { figures })).toHaveLength(1);
    },
  );
});
