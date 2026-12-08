// The questions before a visit in the app (docs/decisions/0385-the-questions-before-a-visit.md): GET /api/me says which to
// ask, from the reminder hour the evening before, and only what we do not have; POST /api/me/hair-questions keeps the
// answers as a version of the hair profile. Every name is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { latestFits, latestProfile, recordFromClient, versionsOf } from "../../../src/domain/clients/hair-profiles.ts";
import { openSession } from "../../../src/domain/sign-in/sessions.ts";
import { aHairProfile, aPerson, aVisit } from "../fixtures/index.ts";
import { appFor, captureLogs, eraseByMobile, fakeDependencies, markDatabase, request } from "../helpers.ts";
import { OLD, ORIGIN, servedPincode } from "./client-profile-fixtures.ts";

const VISIT = "22222222-2222-4222-8222-222222222221";
const MORNING_BEFORE = new Date("2026-09-21T06:30:00.000Z");
/** 18:10 in India, the reminder hour come. */
const EVENING_BEFORE = new Date("2026-09-21T12:40:00.000Z");
const ON_THE_DAY = new Date("2026-09-22T04:00:00.000Z");
const ONCE_BEGUN = new Date("2026-09-22T05:00:00.000Z");

const ALL = { stage: true, remedies: true, skin: true };
const ANSWERS = {
  norwood_stage: "V",
  remedies: ["minoxidil", "other"],
  skin_and_allergies: "Latex brings me out in a rash",
};

let logs: ReturnType<typeof captureLogs>;
let cookie: string;

beforeEach(async () => {
  logs = captureLogs();
  await markDatabase();
  await aPerson({ id: "p1", mobile_e164: OLD, contactable: 1 });
  await servedPincode("122018", "Gurgaon");
  const session = { kind: "client", subjectId: "p1", deviceLabel: null, now: MORNING_BEFORE } as const;
  cookie = `mm_app=${await openSession(env.DB, session)}`;
});

const aConsultation = (row: Parameters<typeof aVisit>[0] = {}) =>
  aVisit({ id: VISIT, person_id: "p1", type: "consultation", ...row });

function send(now: Date, method: string, path: string, body?: unknown) {
  return request(appFor("local", fakeDependencies({ now: () => now }), {}, "client"), path, {
    method,
    headers: { Origin: ORIGIN, "Content-Type": "application/json", Cookie: cookie },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function asked(now: Date): Promise<unknown> {
  const me = await send(now, "GET", "/api/me");
  expect(me.status).toBe(200);
  return (await me.json<{ questions: unknown }>()).questions;
}

const answer = (body: unknown = ANSWERS, now = EVENING_BEFORE) => send(now, "POST", "/api/me/hair-questions", body);

/** The database, with `raced` done just before the client's answers are first written. */
function racedBy(raced: () => Promise<unknown>): D1Database {
  let done = false;
  const prepare = (sql: string) => {
    const statement = env.DB.prepare(sql);
    if (done || !sql.startsWith("INSERT INTO hair_profiles")) return statement;
    done = true;
    const run = async (values: unknown[]) => {
      await raced();
      return statement.bind(...values).run();
    };
    return { bind: (...values: unknown[]) => ({ run: () => run(values) }) };
  };
  return { prepare } as unknown as D1Database;
}

describe("what the app asks", () => {
  it("asks from the reminder hour the evening before until the visit starts", async () => {
    await aConsultation();
    expect(await asked(MORNING_BEFORE)).toBeNull();
    expect(await asked(EVENING_BEFORE)).toEqual(ALL);
    expect(await asked(ON_THE_DAY)).toEqual(ALL);
    expect(await asked(ONCE_BEGUN)).toBeNull();
  });

  it("waits for the city's own hour where it sets one", async () => {
    await aConsultation();
    await env.DB.prepare(
      "INSERT INTO city_settings (city, key, value, updated_by, updated_at) VALUES ('Gurgaon', 'reminder_hour', '20', 'ops', ?1)",
    )
      .bind(MORNING_BEFORE.toISOString())
      .run();
    expect(await asked(EVENING_BEFORE)).toBeNull();
    expect(await asked(new Date("2026-09-21T14:40:00.000Z"))).toEqual(ALL);
  });

  it.each([
    ["a first fit", { type: "first_fit" }, ALL],
    ["a consultation and fit in one visit", { type: "first_fit", one_visit: "booked" }, ALL],
    ["a service visit", { type: "service" }, null],
    ["a replacement", { type: "replacement" }, null],
    ["a cancelled consultation", { status: "cancelled" }, null],
    ["a consultation the day after", { window_start: "2026-09-23T05:00:00.000Z" }, null],
  ])("before %s", async (_, visit, questions) => {
    await aConsultation(visit);
    expect(await asked(EVENING_BEFORE)).toEqual(questions);
  });

  it.each([
    ["the stage", { remedies: '["none"]' }, { stage: true, remedies: false, skin: false }],
    ["the history", { norwood_stage: "IV" }, { stage: false, remedies: true, skin: true }],
    [
      "the remedies, and not the allergies we were told of",
      { norwood_stage: "IV", remedies: "[]", skin_and_allergies: "Dry" },
      { stage: false, remedies: true, skin: false },
    ],
    ["nothing, with both recorded", { norwood_stage: "IV", remedies: '["none"]' }, null],
  ])("asks only what we do not have: %s", async (_, profile, questions) => {
    await aConsultation({ type: "first_fit" });
    await aHairProfile("p1", profile);
    expect(await asked(EVENING_BEFORE)).toEqual(questions);
  });
});

describe("POST /api/me/hair-questions", () => {
  it("keeps the answers as the client's own version, and asks no more", async () => {
    await aConsultation();
    expect((await answer()).status).toBe(204);

    expect(await versionsOf(env.DB, "p1")).toMatchObject([
      {
        recorded_at: EVENING_BEFORE.toISOString(),
        measured_at: null,
        recorded_by: { kind: "client" },
        visit: null,
        fit: { norwood_stage: "V", base_width_in: null, product: null },
        history: {
          remedies: ["minoxidil", "other"],
          transplant_year: null,
          skin_and_allergies: ANSWERS.skin_and_allergies,
        },
      },
    ]);
    expect(await asked(EVENING_BEFORE)).toBeNull();
  });

  it("is not a fit a hair system is matched to", async () => {
    await answer();
    expect((await latestFits(env.DB, ["p1"])).size).toBe(0);
  });

  it("fills in what the profile left out, and changes nothing it has", async () => {
    await aHairProfile("p1", { norwood_stage: "IV", created_at: "2026-09-10T05:00:00.000Z" });
    await answer();
    expect(await latestProfile(env.DB, "p1")).toMatchObject({
      recorded_at: EVENING_BEFORE.toISOString(),
      measured_at: "2026-09-10T05:00:00.000Z",
      fit: { norwood_stage: "IV", base_width_in: 8, colour: "1B", product: "essential" },
      history: { remedies: ["minoxidil", "other"], skin_and_allergies: ANSWERS.skin_and_allergies },
    });
    expect((await latestFits(env.DB, ["p1"])).get("p1")).toMatchObject({ base_width_in: 8, product: "essential" });
  });

  it("keeps the first answers, a second changing nothing", async () => {
    await answer();
    expect((await answer({ ...ANSWERS, norwood_stage: "VII" })).status).toBe(204);
    expect(await versionsOf(env.DB, "p1")).toHaveLength(1);
    expect((await latestProfile(env.DB, "p1"))?.fit.norwood_stage).toBe("V");
  });

  it("keeps one version of two sent at once", async () => {
    const both = await Promise.all([answer(), answer()]);
    expect(both.map((each) => each.status)).toEqual([204, 204]);
    expect(await versionsOf(env.DB, "p1")).toHaveLength(1);
  });

  it("fills in a technician's version recorded as theirs was being written, and is the latest after it", async () => {
    const meanwhile = new Date(EVENING_BEFORE.getTime() + 500).toISOString();
    const db = racedBy(() => aHairProfile("p1", { norwood_stage: "VI", created_at: meanwhile }));
    const answers = { stage: "V", remedies: ["minoxidil"], skinAndAllergies: null } as const;
    await recordFromClient(db, "p1", answers, EVENING_BEFORE);
    expect(await versionsOf(env.DB, "p1")).toHaveLength(2);
    expect(await latestProfile(env.DB, "p1")).toMatchObject({
      recorded_at: new Date(Date.parse(meanwhile) + 1).toISOString(),
      measured_at: meanwhile,
      fit: { norwood_stage: "VI", base_width_in: 8 },
      history: { remedies: ["minoxidil"] },
    });
  });

  it("takes a client not sure of their stage at their word, and does not ask again", async () => {
    await aConsultation();
    await answer({ norwood_stage: null, remedies: ["none"], skin_and_allergies: null });
    expect(await asked(EVENING_BEFORE)).toBeNull();
    expect(await latestProfile(env.DB, "p1")).toMatchObject({
      fit: { norwood_stage: null },
      history: { remedies: ["none"], skin_and_allergies: null },
    });
  });

  it.each([
    ["none beside a remedy", { ...ANSWERS, remedies: ["none", "other"] }, "remedies"],
    ["a remedy twice", { ...ANSWERS, remedies: ["other", "other"] }, "remedies"],
    ["a stage the page does not draw", { ...ANSWERS, norwood_stage: "II" }, "norwood_stage"],
    ["more words than the box takes", { ...ANSWERS, skin_and_allergies: "x".repeat(201) }, "skin_and_allergies"],
  ])("refuses %s", async (_, body, field) => {
    const refused = await answer(body);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({ error: { code: "invalid_request", fields: [field] } });
    expect(await versionsOf(env.DB, "p1")).toEqual([]);
  });

  it("needs the client signed in", async () => {
    cookie = "";
    expect((await answer()).status).toBe(401);
  });

  it("leaves no word of them in the logs or the audit log", async () => {
    await answer();
    const audited = await env.DB.prepare("SELECT * FROM audit_log").all();
    for (const said of [logs.lines(), audited.results].map((each) => JSON.stringify(each))) {
      expect(said).not.toContain("Latex");
      expect(said).not.toContain("minoxidil");
    }
  });

  it("is not kept where the client is erased as it is being written", async () => {
    const raced = racedBy(() => eraseByMobile(OLD));
    const answers = { stage: "V", remedies: ["minoxidil"], skinAndAllergies: "Latex" } as const;
    await recordFromClient(raced, "p1", answers, EVENING_BEFORE);
    expect(await versionsOf(env.DB, "p1")).toEqual([]);
  });

  it("is blanked by an erasure", async () => {
    await answer();
    await eraseByMobile(OLD);
    expect(
      await env.DB.prepare("SELECT norwood_stage, remedies, skin_and_allergies FROM hair_profiles").all(),
    ).toMatchObject({ results: [{ norwood_stage: null, remedies: null, skin_and_allergies: null }] });
  });
});
