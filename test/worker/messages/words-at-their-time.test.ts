// A message whose words name a time goes only while that time holds, by the words it goes in: the code's "tomorrow",
// "today" and "soon" are not sent late, and ops' own words that name none are (src/policy/time-words.ts). NOW is
// Monday 21 September 2026, 12 noon in India. All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { MessageKind } from "../../../src/config/message-kinds.ts";
import type { TemplateName } from "../../../src/config/message-templates.ts";
import { queueMessage } from "../../../src/domain/messages/queued-messages.ts";
import { REMINDER_DAY_MOVED } from "../../../src/domain/messages/visit-messages.ts";
import { createMsg91Messaging, SEND_URL } from "../../../src/providers/messaging/msg91.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { captureLogs, fakeDependencies, fakeFetch, json, markDatabase, NOW } from "../basics.ts";
import { aChat, aConsent, aPerson, aTechnician, aVisit, markTemplate } from "../fixtures/index.ts";
import { config, log, PERSON, THURSDAY_NOON, VISIT } from "./visit-messages-fixtures.ts";
import { words } from "./wording-fixtures.ts";

const MOBILE = "+919810000001";
const MSG91 = { authKey: "key", integratedNumber: "919800000000", webhookToken: null };
const MONDAY_EVENING = new Date("2026-09-21T12:30:00.000Z");
const TUESDAY_EVENING = new Date("2026-09-22T12:30:00.000Z");

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON, mobile_e164: MOBILE });
  await aConsent(PERSON);
});

const aVisitAt = (type: "consultation" | "service", start: string, status = "scheduled") =>
  aVisit({ id: VISIT, person_id: PERSON, type, status, window_start: start, technician_id: "t1" });

/** The visit's message written at one time and sent at another: what the client reads, or why it did not go. */
async function sent(kind: MessageKind, written: Date, at: Date, runFrom: string | null = null): Promise<unknown> {
  const http = fakeFetch({ [SEND_URL]: () => json({ hasError: false, status: "success", request_id: "req-1" }) });
  const messaging = createMsg91Messaging(MSG91, { fetch: http.fetch, log });
  const id = crypto.randomUUID();
  const subject = { kind: "appointment", id: VISIT };
  await queueMessage(env.DB, { id, personId: PERSON, kind, subject, at: written.toISOString() }).run();
  if (runFrom !== null) {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO flow_runs (id, flow_id, version, person_id, subject_kind, subject_id, event, counted_from, moment_at,
           started_at) VALUES (?1, 'day', 1, ?2, 'appointment', ?3, 'visit_booked', ?4, ?4, ?5)`,
      ).bind(id, PERSON, VISIT, runFrom, written.toISOString()),
      env.DB.prepare("UPDATE outbound_messages SET flow_run_id = ?1, flow_step = 'reminder' WHERE id = ?1").bind(id),
    ]);
  }
  const deps = fakeDependencies({ messaging, now: () => at });
  await sendMessage({ db: env.DB, config: config({ msg91: MSG91 }), deps, log, messageId: id });
  const row = await env.DB.prepare("SELECT state, text, last_error FROM outbound_messages WHERE id = ?1")
    .bind(id)
    .first<{ state: string; text: string | null; last_error: string | null }>();
  expect(http.calls).toHaveLength(row?.state === "sent" ? 1 : 0);
  return row?.state === "sent" ? row.text : { [row?.state ?? "none"]: row?.last_error };
}

/** The messages that ask for nothing, so carry no button that stops them. */
const UNSTOPPED: readonly TemplateName[] = [
  "own_patch_care_v1",
  "consultation_follow_up_v3",
  "fit_aftercare_v4",
  "first_check_in_v1",
];
/** Ops' words for a message, which name no time; a reminder keeps its stop button. */
const reworded = (message: TemplateName) =>
  words({
    message,
    buttons: UNSTOPPED.includes(message) ? "[]" : '[{"kind":"stop","label":"Stop messages"}]',
  });

describe("the care guide of their own hair patch", () => {
  it("goes the next evening unless its words say today", async () => {
    await aVisitAt("service", NOW.toISOString(), "completed");
    const late = () => sent("own_patch_care", MONDAY_EVENING, TUESDAY_EVENING);
    expect(await late()).toContain("your visit is done");
    await env.DB.prepare("DELETE FROM outbound_messages").run();
    await markTemplate("awaiting", "own_patch_care_v2");
    expect(await late()).toEqual({ skipped: "the visit was on an earlier day" });
    expect(await sent("own_patch_care", MONDAY_EVENING, MONDAY_EVENING)).toContain("having us today");
    await reworded("own_patch_care_v1");
    expect(await late()).toBe("New 1, Rohit.");
  });
});

describe("every message that follows a visit", () => {
  const FOLLOWING = [
    ["consultation_follow_up", "consultation_follow_up_v3"],
    ["fit_aftercare", "fit_aftercare_v4"],
    ["first_check_in", "first_check_in_v1"],
    ["review_request", "review_request_v1"],
  ] as const;

  it.each(FOLLOWING)("goes the next evening unless its words say today: %s", async (kind, message) => {
    await aConsent(PERSON, { purpose: "whatsapp_launches" });
    await aVisitAt("service", NOW.toISOString(), "completed");
    const late = () => sent(kind, MONDAY_EVENING, TUESDAY_EVENING);
    await reworded(message);
    expect(await late()).toBe("New 1, Rohit.");
    await env.DB.prepare("DELETE FROM outbound_messages").run();
    await env.DB.prepare(
      "UPDATE message_wording_texts SET body = 'We just finished, {{1}}.' WHERE language = 'en'",
    ).run();
    expect(await late()).toEqual({ skipped: "the visit was on an earlier day" });
    await env.DB.prepare("DELETE FROM outbound_messages").run();
    expect(await sent(kind, MONDAY_EVENING, MONDAY_EVENING)).toBe("We just finished, Rohit.");
  });
});

describe("a reminder three days before", () => {
  const threeBefore = (at = MONDAY_EVENING) => sent("visit_reminder", MONDAY_EVENING, at, THURSDAY_NOON);

  it("goes unless its words say tomorrow, in the language they go in", async () => {
    await aVisitAt("service", THURSDAY_NOON);
    expect(await threeBefore()).toEqual({ skipped: "the visit is not tomorrow" });
    await env.DB.prepare("DELETE FROM outbound_messages").run();
    await env.DB.prepare("DELETE FROM flow_runs").run();
    await reworded("visit_reminder_v1");
    expect(await threeBefore()).toBe("New 1, Rohit.");
  });

  // A wait of some hours may end the evening before, or on the day itself, by the visit's own hour.
  it("goes on the visit's day alone where its words say today", async () => {
    const [before, onTheDay] = ["2026-09-23T14:00:00.000Z", "2026-09-24T01:30:00.000Z"].map((at) => new Date(at));
    await aVisitAt("service", THURSDAY_NOON);
    await reworded("visit_reminder_v1");
    await env.DB.prepare("UPDATE message_wording_texts SET body = 'See you today, {{1}}.' WHERE language = 'en'").run();
    expect(await threeBefore(before)).toEqual({ skipped: "the visit is not today" });
    await env.DB.prepare("DELETE FROM outbound_messages").run();
    await env.DB.prepare("DELETE FROM flow_runs").run();
    expect(await threeBefore(onTheDay)).toBe("See you today, Rohit.");
  });

  it("is held to a Hindi text's own words", async () => {
    await aVisitAt("consultation", THURSDAY_NOON);
    await aChat({ mobile_e164: MOBILE, language: "hi", last_inbound_at: NOW.toISOString() });
    await reworded("visit_reminder_questions_v1");
    await env.DB.prepare("UPDATE message_wording_texts SET body = 'कल मिलते हैं, {{1}}.' WHERE language = 'hi'").run();
    expect(await threeBefore()).toEqual({ skipped: "the visit is not tomorrow" });
  });

  it("does not go, whatever it says, once the visit has begun or moved to another day", async () => {
    await aVisitAt("service", THURSDAY_NOON);
    await reworded("visit_reminder_v1");
    expect(await threeBefore(new Date(THURSDAY_NOON))).toEqual({ skipped: "the visit has begun" });
    await env.DB.prepare("DELETE FROM outbound_messages").run();
    await env.DB.prepare("DELETE FROM flow_runs").run();
    await env.DB.prepare("UPDATE appointments SET window_start = '2026-09-25T06:30:00.000Z'").run();
    expect(await threeBefore()).toEqual({ skipped: REMINDER_DAY_MOVED });
  });
});

describe("a demo's reminder", () => {
  const inHours = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000).toISOString();
  const soon = () => sent("consultation_soon", NOW, NOW);

  it("goes four hours before unless its words say soon", async () => {
    await aVisitAt("consultation", inHours(4));
    expect(await soon()).toEqual({ skipped: "the demo is no longer in two hours" });
    await reworded("consultation_soon_v1");
    expect(await soon()).toBe("New 1, Rohit.");
  });

  it("goes the day before unless its words say today", async () => {
    await aVisitAt("consultation", inHours(24));
    await reworded("consultation_soon_v1");
    await env.DB.prepare("UPDATE message_wording_texts SET body = 'Today, {{1}}.' WHERE language = 'en'").run();
    expect(await soon()).toEqual({ skipped: "the demo is not today" });
    await env.DB.prepare("UPDATE message_wording_texts SET body = 'Hello, {{1}}.' WHERE language = 'en'").run();
    expect(await soon()).toBe("Hello, Rohit.");
  });

  it("goes four hours before unless its words count two, and on the day unless they say tomorrow", async () => {
    await aVisitAt("consultation", inHours(4));
    await reworded("consultation_soon_v1");
    const says = (body: string) =>
      env.DB.prepare("UPDATE message_wording_texts SET body = ?1 WHERE language = 'en'").bind(body).run();
    await says("See you in two hours, {{1}}.");
    expect(await soon()).toEqual({ skipped: "the demo is no longer in two hours" });
    await says("See you tomorrow, {{1}}.");
    expect(await soon()).toEqual({ skipped: "the demo is not tomorrow" });
    await env.DB.prepare("UPDATE appointments SET window_start = ?1").bind(inHours(24)).run();
    expect(await soon()).toBe("See you tomorrow, Rohit.");
  });

  it("does not go once the demo has begun", async () => {
    await aVisitAt("consultation", inHours(0));
    await reworded("consultation_soon_v1");
    expect(await soon()).toEqual({ skipped: "the visit has begun" });
  });
});
