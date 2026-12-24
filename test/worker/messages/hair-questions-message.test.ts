// The questions before a visit, the evening before it (src/domain/visits/hair-questions.ts;
// docs/decisions/0385-the-questions-before-a-visit.md): in the visit's reminder, and, while WhatsApp has not approved its words,
// in a message of their own after it, once; before which visits, and only where something is left to ask. NOW is Monday
// 21 September 2026, 12 noon in India; the reminders go from 6 pm.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { HINDI_TEXTS } from "../../../src/config/hindi-templates.ts";
import { renderMessage } from "../../../src/config/message-templates.ts";
import { recordFromClient } from "../../../src/domain/clients/hair-profiles.ts";
import { composeVisitMessage } from "../../../src/domain/messages/visit-message-text.ts";
import { REMINDER_DAY_MOVED, stalenessOf } from "../../../src/domain/messages/visit-messages.ts";
import { askedInReminder, queueHairQuestions } from "../../../src/domain/visits/hair-questions.ts";
import { hindiParams } from "../../../src/policy/hindi-messages.ts";
import { aConsent, aHairProfile, aPerson, aTechnician, aVisit, markTemplate } from "../fixtures/index.ts";
import { remindOfTomorrow } from "../flows/timed-pass.ts";
import { markDatabase, NOW } from "../basics.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
const VISIT = "22222222-2222-4222-8222-222222222221";
const EVENING = new Date("2026-09-21T12:30:00Z");
const LATER = new Date("2026-09-21T12:45:00Z");
const TUESDAY = "2026-09-22T05:00:00.000Z";
/** WhatsApp's approval of the reminder that asks them withdrawn, and every template approved. */
const AWAITING = new Set(["visit_reminder_questions_v1"] as const);
const APPROVED = new Set<never>();

const aBooking = (row: Parameters<typeof aVisit>[0] = {}) =>
  aVisit({ id: VISIT, person_id: PERSON, type: "consultation", window_start: TUESDAY, technician_id: "t1", ...row });

/** The evening's reminders, gone. */
async function reminded(now = EVENING): Promise<void> {
  await remindOfTomorrow(now);
  await env.DB.prepare("UPDATE outbound_messages SET state = 'sent' WHERE kind = 'visit_reminder'").run();
}

const ask = (now = LATER) => queueHairQuestions(env.DB, now, 18, AWAITING);
const compose = () => composeVisitMessage(env.DB, "hair_questions", VISIT, PERSON);

beforeEach(async () => {
  await markDatabase();
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON, mobile_e164: "+919810000001" });
  await aConsent(PERSON);
});

describe("the questions' message", () => {
  it("goes the evening before, once, with the client's name alone", async () => {
    await aBooking();
    await reminded();
    expect(await ask()).toHaveLength(1);
    expect(await ask()).toEqual([]);
    const { results } = await env.DB.prepare(
      "SELECT person_id, subject_kind, subject_id, state FROM outbound_messages WHERE kind = 'hair_questions'",
    ).all();
    expect(results).toEqual([{ person_id: PERSON, subject_kind: "appointment", subject_id: VISIT, state: "queued" }]);
    const composed = await compose();
    expect("template" in composed ? renderMessage(composed.template, composed.params) : composed).toBe(
      "Hi Rohit, a few questions before tomorrow.\nYour answers help your technician prepare. Send them in the Mane Man app.",
    );
  });

  it("waits for the visit's reminder to go, sent or held back", async () => {
    await aBooking();
    expect(await ask()).toEqual([]);
    await remindOfTomorrow(EVENING);
    expect(await ask()).toEqual([]);
    await env.DB.prepare("UPDATE outbound_messages SET state = 'skipped'").run();
    expect(await ask()).toHaveLength(1);
  });

  it.each([
    ["a demo", {}, 1],
    ["a first fit", { type: "first_fit" }, 1],
    ["a demo and fit in one visit", { type: "first_fit", one_visit: "booked" }, 1],
    ["a service visit", { type: "service" }, 0],
    ["a replacement", { type: "replacement" }, 0],
  ])("before %s", async (_, visit, count) => {
    await aBooking(visit);
    await reminded();
    expect(await ask()).toHaveLength(count);
  });

  it("is not written for a visit cancelled since its reminder", async () => {
    await aBooking();
    await reminded();
    await env.DB.prepare("UPDATE appointments SET status = 'cancelled'").run();
    expect(await ask()).toEqual([]);
  });

  it.each([
    ["the stage alone is missing", { remedies: '["none"]' }, 1],
    ["the remedies alone are missing", { norwood_stage: "IV" }, 1],
    ["we have both", { norwood_stage: "IV", remedies: '["none"]' }, 0],
  ])("where %s", async (_, profile, count) => {
    await aBooking({ type: "first_fit" });
    await aHairProfile(PERSON, profile);
    await reminded();
    expect(await ask()).toHaveLength(count);
  });

  it("asks no one who has answered, even not sure of their stage", async () => {
    await aBooking();
    await recordFromClient(env.DB, PERSON, { stage: null, remedies: ["none"], skinAndAllergies: null }, NOW);
    await reminded();
    expect(await ask()).toEqual([]);
  });

  it("is not sent to a client who answers before it goes, or whose visit is cancelled", async () => {
    await aBooking();
    await reminded();
    await ask();
    await env.DB.prepare("UPDATE appointments SET status = 'cancelled'").run();
    expect(await compose()).toEqual({ skip: "the visit is no longer booked" });
    await env.DB.prepare("UPDATE appointments SET status = 'scheduled'").run();
    await recordFromClient(env.DB, PERSON, { stage: "V", remedies: ["none"], skinAndAllergies: null }, LATER);
    expect(await compose()).toEqual({ skip: "nothing left to ask the client" });
  });

  it("is not sent without the client's consent to WhatsApp about visits", async () => {
    await aBooking();
    await aConsent(PERSON, { granted: 0, created_at: NOW.toISOString() });
    expect(await compose()).toEqual({ skip: "no consent to WhatsApp about visits" });
  });

  it("is not sent once the visit moves off tomorrow, and goes again the evening before its new day", async () => {
    await aBooking();
    await reminded();
    await ask();
    await env.DB.prepare("UPDATE appointments SET window_start = '2026-09-24T05:00:00.000Z'").run();
    const about = { appointmentId: VISIT, writtenAt: LATER, visitWas: null, now: LATER };
    expect(await stalenessOf({ db: env.DB, kind: "hair_questions", ...about })).toEqual({ skip: REMINDER_DAY_MOVED });
    await reminded(new Date("2026-09-23T12:30:00Z"));
    expect(await ask(new Date("2026-09-23T12:45:00Z"))).toHaveLength(1);
  });

  it("is not written before the reminder hour, or while its template awaits WhatsApp's approval", async () => {
    await aBooking();
    await reminded();
    expect(await ask(NOW)).toEqual([]);
    await markTemplate("awaiting", "visit_reminder_questions_v1");
    await markTemplate("awaiting", "hair_questions_v1");
    expect(await queueHairQuestions(env.DB, LATER, 18)).toEqual([]);
    await markTemplate("approved", "hair_questions_v1");
    expect(await queueHairQuestions(env.DB, LATER, 18)).toHaveLength(1);
  });

  it("is not written once the reminder asks them itself", async () => {
    await aBooking();
    await reminded();
    expect(await queueHairQuestions(env.DB, LATER, 18)).toEqual([]);
  });
});

describe("the reminder that asks them", () => {
  const CONSULTATION = { personId: PERSON, type: "consultation", one_visit: null } as const;

  it.each([
    ["a demo", CONSULTATION, true],
    ["a first fit", { ...CONSULTATION, type: "first_fit" }, true],
    ["a demo and fit in one visit", { ...CONSULTATION, type: "first_fit", one_visit: "booked" }, true],
    ["a service visit", { ...CONSULTATION, type: "service" }, false],
    ["a replacement", { ...CONSULTATION, type: "replacement" }, false],
  ] as const)("before %s", async (_, visit, asks) => {
    expect(await askedInReminder(env.DB, visit, APPROVED)).toBe(asks);
  });

  it("goes without them while WhatsApp has not approved it", async () => {
    await aBooking();
    expect(await askedInReminder(env.DB, CONSULTATION, AWAITING)).toBe(false);
    await markTemplate("awaiting", "visit_reminder_questions_v1");
    expect(await askedInReminder(env.DB, CONSULTATION)).toBe(false);
    expect(await composeVisitMessage(env.DB, "visit_reminder", VISIT, PERSON)).toMatchObject({
      template: "visit_reminder_v1",
    });
  });

  it("is not for a client who has answered, even not sure of their stage", async () => {
    await recordFromClient(env.DB, PERSON, { stage: null, remedies: ["none"], skinAndAllergies: null }, NOW);
    expect(await askedInReminder(env.DB, CONSULTATION, APPROVED)).toBe(false);
  });

  it("says when the visit is, and asks, in both languages", async () => {
    await aBooking();
    const composed = await composeVisitMessage(env.DB, "visit_reminder", VISIT, PERSON);
    if ("skip" in composed) throw new Error(composed.skip);
    expect(composed.template).toBe("visit_reminder_questions_v1");
    expect(renderMessage("visit_reminder_questions_v1", composed.params)).toBe(
      "Hi Rohit, see you tomorrow.\nYour demo is Tue 22 Sep, 10:30–11 am, with your technician. A few questions help your technician prepare.\nNeed to move it? Open the Mane Man app.",
    );
    expect(
      renderMessage("visit_reminder_questions_v1", hindiParams(composed), HINDI_TEXTS.visit_reminder_questions_v1),
    ).toBe(
      "नमस्ते Rohit, कल मिलते हैं।\nमंगल 22 सितंबर को सुबह 10:30 से 11 बजे के बीच आपके टेक्नीशियन के साथ आपका डेमो है। कुछ सवालों के जवाब दें, ताकि टेक्नीशियन तैयारी कर सकें।\nसमय बदलना हो तो Mane Man ऐप खोलें।",
    );
  });
});
