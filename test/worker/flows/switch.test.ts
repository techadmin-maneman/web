// The engine taking a flow over (src/domain/flows/runs.ts): what was recorded before the flow began starts no run, and
// what is recorded from then on does. Those from before are placed by hand, at a wait, by src/domain/flows/placing.ts.
// NOW is Monday 21 September 2026, 12 noon in India. Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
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
      await aConsent(PERSON, { purpose: "whatsapp_launches", notice_version: "whatsapp-launches-v1", granted: 1 });
      await told("own_patch_welcome", "person", PERSON);
    },
  ],
  [
    "a service coming due",
    NEXT_SERVICE,
    TODAY,
    () => done("service", "2026-08-29T04:30:00.000Z", "2026-08-29T06:30:00.000Z"),
  ],
  [
    "credits running out",
    CREDITS_ENDING,
    TODAY,
    () =>
      grantCredits(env.DB, {
        personId: PERSON,
        visits: 1,
        source: "ops",
        sourceId: "o1",
        now: new Date("2026-01-05T06:30:00Z"),
        expiresAt: new Date("2026-10-21T18:29:59.999Z"),
      }).run(),
  ],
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

  it("is entered for a visit booked before and moved since, by the client or by ops", async () => {
    await booked();
    await beginsAt(later(NOW, 1));
    const at = later(NOW, 60_000).toISOString();
    await env.DB.prepare(
      `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, now_start, created_at)
       VALUES ('c1', 'v1', ?1, 'moved', 'free', '2026-09-23T06:30:00.000Z', '2026-09-22T06:30:00.000Z', ?2)`,
    )
      .bind(PERSON, at)
      .run();
    expect(await passOf([EVENING_BEFORE], EIGHT)).toHaveLength(1);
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

  it("enters one run once, which sends from that wait on and nothing before it", async () => {
    expect(await place("two_days", true, later(NOW, 1))).toMatchObject([{ state: "placed" }]);
    expect(await place("few_hours", true, later(NOW, 2))).toMatchObject([{ state: "in_it" }]);
    expect(await runs()).toBe(1);
    await passOf([AFTER_DEMO, FIT_NUDGES], EIGHT);
    await passOf([AFTER_DEMO, FIT_NUDGES], EIGHT);
    expect(await kinds()).toEqual(["fit_nudge"]);
  });

  it("sends again nothing already sent", async () => {
    const visit = await env.DB.prepare("SELECT id FROM appointments").first<string>("id");
    await told("fit_nudge", "appointment", visit ?? "");
    await place("two_days", true, later(NOW, 1));
    expect(await passOf([AFTER_DEMO, FIT_NUDGES], EIGHT)).toEqual([]);
  });

  it("places nobody the flow is not about, and refuses a wait it has not", async () => {
    await env.DB.prepare("UPDATE appointments SET status = 'cancelled'").run();
    expect(await place("week", true, later(NOW, 1))).toMatchObject([{ state: "none" }]);
    await expect(place("no_such_wait", true)).rejects.toThrow("no timed flow after has a wait no_such_wait");
  });
});
