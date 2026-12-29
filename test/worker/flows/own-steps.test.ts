// A flow's step that sends a message ops wrote (src/domain/flows/step-kinds.ts): held until WhatsApp has passed its words,
// written as the kind it goes as, and once by its own step. All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { AFTER_DEMO } from "../../../src/domain/flows/after-visit.ts";
import { copyMessage } from "../../../src/domain/messages/own-messages.ts";
import { grantCredits } from "../../../src/domain/money/credits.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import { PERSON_LIMITS } from "../../../src/policy/person-limits.ts";
import { markDatabase } from "../basics.ts";
import { aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { aboutTheirVisit, added, ASHA, passAll, promotional } from "../messages/own-message-fixtures.ts";
import { passOf, remindOfCredits } from "./timed-pass.ts";

const PERSON = "99999999-9999-4999-8999-999999999999";
/** The last instant of 21 October 2026 in India, a month after the first reminder and a week after the last. */
const ENDS = new Date("2026-10-21T18:29:59.999Z");
const evening = (date: string) => new Date(`${date}T12:30:00.000Z`);
const FIRST = evening("2026-09-21");
const LAST = evening("2026-10-14");

/** A version of the flow after its newest, by its text `was` made to be `id`: each message of the credits flow's, unless said. */
const sends = (id: string, { flow, was } = { flow: "credits", was: "credits_expiring_v2" }) =>
  env.DB.prepare(
    `INSERT INTO flow_versions (flow_id, version, live_at, engine, definition)
     SELECT flow_id, version + 1, live_at, ?1, replace(definition, ?2, ?3)
     FROM flow_versions WHERE flow_id = ?4 ORDER BY version DESC LIMIT 1`,
  )
    .bind(ENGINE, `"${was}"`, `"${id}"`, flow)
    .run();
const written = async () =>
  (await env.DB.prepare("SELECT kind, flow_step FROM outbound_messages ORDER BY created_at").all()).results;

beforeEach(async () => {
  await markDatabase();
  await aPerson({ id: PERSON, mobile_e164: "+919810000092" });
  const given = { personId: PERSON, visits: 1, source: "ops", sourceId: "o1", now: evening("2026-01-05") } as const;
  await grantCredits(env.DB, { ...given, expiresAt: ENDS }).run();
});

describe("a step with a message ops wrote", () => {
  it("is held until WhatsApp has passed its words", async () => {
    const id = await added();
    await sends(id);
    expect(await remindOfCredits(FIRST)).toEqual([]);
    await passAll(id);
    expect(await remindOfCredits(FIRST)).toHaveLength(1);
  });

  it("goes once by its own step, whatever other step of ops' own went before it", async () => {
    const id = await added();
    await passAll(id);
    await sends(id);
    expect(await remindOfCredits(FIRST)).toHaveLength(1);
    expect(await remindOfCredits(FIRST)).toEqual([]);
    expect(await remindOfCredits(LAST)).toHaveLength(1);
    const [first, last] = await written();
    expect([first?.kind, last?.kind]).toEqual(["flow_message", "flow_message"]);
    expect(first?.flow_step).not.toBe(last?.flow_step);
  });

  it("is written as the kind of the code's message it was copied from", async () => {
    const copied = await copyMessage(env.DB, { from: "credits_expiring_v2", name: "Credits (copy)" }, ASHA);
    if (copied.outcome !== "copied") throw new Error(copied.outcome);
    await passAll(copied.id);
    await sends(copied.id);
    // The first goes in English alone, and a copy's words go only once both languages have passed.
    expect(await remindOfCredits(FIRST)).toEqual([]);
    await env.DB.prepare(
      `INSERT INTO message_wording_texts (wording_id, language, body, takes, buttons, status)
       SELECT t.wording_id, 'hi', t.body, t.takes, t.buttons, t.status
       FROM message_wording_texts t JOIN message_wordings w ON w.id = t.wording_id WHERE w.message = ?1`,
    )
      .bind(copied.id)
      .run();
    expect(await remindOfCredits(FIRST)).toHaveLength(1);
    expect(await written()).toMatchObject([{ kind: "credits_expiring" }]);
  });

  it("is held where the message is not there", async () => {
    await sends(`own_${"0".repeat(24)}`);
    expect(await remindOfCredits(FIRST)).toEqual([]);
  });
});

describe("whom a step with a message of ops' own reaches", () => {
  const agrees = (purpose: string) => aConsent(PERSON, { purpose, created_at: evening("2026-09-01").toISOString() });
  const asksNot = async () => {
    await env.DB.prepare(
      "INSERT INTO person_attribution (person_id, lost_no_contact, updated_at) VALUES (?1, 1, '2026-09-01T06:30:00.000Z')",
    )
      .bind(PERSON)
      .run();
    await env.DB.prepare("UPDATE people SET contactable = 0 WHERE id = ?1").bind(PERSON).run();
  };
  const cameTo = async () => {
    await remindOfCredits(FIRST);
    return env.DB.prepare("SELECT result FROM flow_steps_done WHERE step = 'first'").first("result");
  };

  it.each([
    ["a promotional one, to nobody who agreed to nothing", promotional, [], "not_sent"],
    ["a promotional one, not by the consent to visits", promotional, ["whatsapp_visits"], "not_sent"],
    ["a promotional one, by the consent to launches", promotional, ["whatsapp_launches"], "sent"],
    ["one about a visit, not by the consent to launches", aboutTheirVisit, ["whatsapp_launches"], "not_sent"],
    ["one about a visit, by the consent to visits", aboutTheirVisit, ["whatsapp_visits"], "sent"],
  ] as const)("%s", async (_what, message, purposes, result) => {
    for (const purpose of purposes) await agrees(purpose);
    const id = await added(message());
    await passAll(id);
    await sends(id);
    expect(await cameTo()).toBe(result);
  });

  it.each([
    ["of somebody with a visit, though never asked", "scheduled", null, "sent"],
    ["of somebody with a visit who said no", "scheduled", 0, "not_sent"],
    ["of a lead whose one visit was called off", "cancelled", null, "not_sent"],
  ] as const)("one about their visits, %s", async (_what, status, granted, result) => {
    await aTechnician({ id: "t1" });
    await aVisit({ person_id: PERSON, technician_id: "t1", status });
    if (granted !== null) await aConsent(PERSON, { granted });
    const id = await added(aboutTheirVisit());
    await passAll(id);
    await sends(id);
    expect(await cameTo()).toBe(result);
  });

  it.each([
    ["never asked", null, "sent"],
    ["who said no", 0, "not_sent"],
  ] as const)("the code's own, of what is theirs, to somebody %s", async (_what, granted, result) => {
    if (granted !== null) await aConsent(PERSON, { granted });
    await remindOfCredits(FIRST);
    expect(await env.DB.prepare("SELECT result FROM flow_steps_done").first("result")).toBe(result);
  });

  it.each([
    ["not by a promotional one", promotional, "not_sent"],
    ["still by one about their visit", aboutTheirVisit, "sent"],
  ] as const)("someone who asked not to be contacted, %s", async (_what, message, result) => {
    await agrees("whatsapp_visits");
    await agrees("whatsapp_launches");
    await asksNot();
    const id = await added(message());
    await passAll(id);
    await sends(id);
    expect(await cameTo()).toBe(result);
  });
});

describe("two messages of ops' own at once", () => {
  const AFTER = { flow: "after", was: "consultation_follow_up_v3" };
  /** 6 pm on the day of two demos, an hour apart. */
  const EVENING = evening("2026-09-21");
  const followUps = (hour = 0, promotions: number = PERSON_LIMITS.promotions) =>
    passOf([AFTER_DEMO], new Date(EVENING.getTime() + hour * 3_600_000), {
      figures: { personLimits: { ...PERSON_LIMITS, promotions } },
    });
  const demoAt = (start: string) =>
    aVisit({ person_id: PERSON, type: "consultation", status: "completed", window_start: start, technician_id: "t1" });

  beforeEach(async () => {
    await aTechnician({ id: "t1" });
    for (const purpose of ["whatsapp_visits", "whatsapp_launches"]) await aConsent(PERSON, { purpose });
  });

  it.each([
    ["a client is sent one promotional one a pass", promotional, 2, [1, 1, 0]],
    ["and no more than ops let one person have a day", promotional, 1, [1, 0, 0]],
    ["one about each visit goes in the same pass", aboutTheirVisit, 1, [2, 0, 0]],
  ] as const)("%s", async (_what, message, aDay, passes) => {
    const id = await added(message());
    await passAll(id);
    await sends(id, AFTER);
    await demoAt("2026-09-21T04:30:00.000Z");
    await demoAt("2026-09-21T06:30:00.000Z");
    const counts: number[] = [];
    for (const hour of [0, 1, 2]) counts.push((await followUps(hour, aDay)).length);
    expect(counts).toEqual(passes);
  });

  it.each([
    ["of another flow has not gone for this one", "day", 1],
    ["of an earlier run of this flow has", "after", 0],
  ])("a step of the same ID %s", async (_what, flow, count) => {
    const id = await added(aboutTheirVisit());
    await passAll(id);
    await sends(id, AFTER);
    const { id: visit = "" } = await demoAt("2026-09-21T06:30:00.000Z");
    const at = "2026-09-21T10:30:00.000Z";
    await env.DB.prepare(
      `INSERT INTO flow_runs (id, flow_id, version, person_id, subject_kind, subject_id, event, counted_from, moment_at,
         started_at, ended_at, outcome) VALUES ('before', ?1, 1, ?2, 'appointment', ?3, 'visit_booked', ?4, ?4, ?4, ?4, 'done')`,
    )
      .bind(flow, PERSON, visit, at)
      .run();
    await env.DB.prepare(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at,
         flow_run_id, flow_step) VALUES ('m1', ?1, ?2, 'flow_message', 'appointment', ?3, 'sent', ?1, 'before', 'follow_up')`,
    )
      .bind(at, PERSON, visit)
      .run();
    expect(await followUps()).toHaveLength(count);
  });
});
