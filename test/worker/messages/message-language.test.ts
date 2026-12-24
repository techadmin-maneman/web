// The language a WhatsApp message goes in (src/domain/messages/message-language.ts): who gets Hindi, and which messages.
// NOW is Monday 21 September 2026, 12 noon in India. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { inForce } from "../../../src/config/approved-templates.ts";
import { HINDI_APPROVED } from "../../../src/config/hindi-templates.ts";
import { inTheirLanguage } from "../../../src/domain/messages/message-language.ts";
import { visitMessage } from "../../../src/domain/messages/visit-messages.ts";
import type { MessagingProvider, OutboundMessage } from "../../../src/providers/messaging/index.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { aConsent, aPerson, aTechnician, aVisit, markTemplate } from "../fixtures/index.ts";
import { captureLogs, fakeDependencies, markDatabase, NOW } from "../basics.ts";
import { config, log, PERSON, THURSDAY_NOON, VISIT } from "./visit-messages-fixtures.ts";

const MOBILE = "+919810000001";

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON, mobile_e164: MOBILE });
});

/** The chat from a number, and the language chosen from its menu. */
const chose = (language: "en" | "hi" | null, mobile = MOBILE) =>
  env.DB.prepare(
    `INSERT INTO conversations (id, mobile_e164, opened_at, last_message_at, created_at, updated_at, language)
     VALUES ('chat', ?1, ?2, ?2, ?2, ?2, ?3)`,
  )
    .bind(mobile, NOW.toISOString(), language)
    .run();

const aMessage = (message: { hindi?: Record<number, string> | undefined } = {}) => ({
  params: ["Rohit", "consultation"],
  hindi: { 2: "डेमो" } as Record<number, string> | undefined,
  ...message,
});
const goesIn = async (message = aMessage(), hindiApproved = true) => {
  const { language, params } = await inTheirLanguage(env.DB, PERSON, message, hindiApproved);
  return [language, params[1]];
};
const HINDI = ["hi", "डेमो"];
const ENGLISH = ["en", "consultation"];

describe("the language a message goes in", () => {
  it("is Hindi for someone who chose it", async () => {
    await chose("hi");
    expect(await goesIn()).toEqual(HINDI);
  });

  it.each(["en", null] as const)("is English for someone whose choice is %s", async (language) => {
    await chose(language);
    expect(await goesIn()).toEqual(ENGLISH);
  });

  it("is English for someone who never wrote to us, or wrote from another number", async () => {
    expect(await goesIn()).toEqual(ENGLISH);
    await chose("hi", "+919810000002");
    expect(await goesIn()).toEqual(ENGLISH);
  });

  it("is English where WhatsApp has not approved the Hindi, or the message has none", async () => {
    await chose("hi");
    expect(await goesIn(aMessage(), false)).toEqual(ENGLISH);
    expect(await goesIn(aMessage({ hindi: undefined }))).toEqual(ENGLISH);
  });

  it.each([
    ["a consultation booked", { type: "consultation" }],
    ["a consultation done", { type: "consultation", status: "completed" }],
    ["a consultation and fit booked", { type: "first_fit", one_visit: "booked" }],
    ["a consultation and fit done, with no fit", { type: "first_fit", one_visit: "declined", status: "completed" }],
    ["a fit cancelled", { type: "first_fit", status: "cancelled" }],
    ["a fit booked", { type: "first_fit" }],
    ["a consultation and fit done", { type: "first_fit", one_visit: "fitted", status: "completed" }],
    ["a service visit done", { type: "service", status: "completed" }],
  ])("is Hindi with %s", async (_what, row) => {
    await chose("hi");
    await aVisit({ person_id: PERSON, ...row });
    expect(await goesIn()).toEqual(HINDI);
  });

  it("is Hindi after the demo for these messages, whose Hindi WhatsApp has approved, and English for the rest", () => {
    expect([...new Set([...HINDI_APPROVED].map((name) => inForce(name).replace(/_v\d+$/, "")))].sort()).toEqual([
      "address_not_served",
      "address_on_account",
      "book_in_app",
      "booking_not_made",
      "consultation_booked",
      "consultation_exists",
      "consultation_follow_up",
      "consultation_soon",
      "hair_questions",
      "launch_alert",
      "move_not_made",
      "move_proposed",
      "no_show_missed",
      "no_show_waived",
      "one_visit_booked",
      "technician_arrived",
      "technician_at_gate",
      "technician_on_the_way",
      "technician_running_late",
      "tryon_result",
      "visit_cancelled",
      "visit_missed_by_us",
      "visit_moved",
      "visit_reminder",
      "visit_reminder_questions",
      "waitlist_listed",
      "waitlist_listed_alert",
    ]);
  });
});

describe("a message to someone who chose Hindi", () => {
  async function sentThrough(msg91: NonNullable<Parameters<typeof config>[0]>["msg91"]) {
    await chose("hi");
    await aConsent(PERSON);
    await aVisit({
      id: VISIT,
      person_id: PERSON,
      type: "consultation",
      window_start: THURSDAY_NOON,
      technician_id: "t1",
    });
    const kind = "consultation_confirmation";
    const message = visitMessage(env.DB, { personId: PERSON, appointmentId: VISIT, kind, now: NOW });
    await message.statement.run();
    const sent: OutboundMessage[] = [];
    const messaging: MessagingProvider = {
      send: (each) => {
        sent.push(each);
        return Promise.resolve({ ok: true, providerMessageId: "wa-1" });
      },
      connection: () => Promise.resolve({ open: true }),
    };
    const deps = fakeDependencies({ messaging });
    await sendMessage({ db: env.DB, config: config({ msg91 }), deps, log, messageId: message.id });
    return sent;
  }

  it("goes in Hindi", async () => {
    const sent = await sentThrough({ authKey: "key", integratedNumber: "919800000000", webhookToken: null });
    expect(sent).toMatchObject([
      {
        template: "consultation_booked_v2",
        language: "hi",
        params: ["Rohit", "डेमो", "गुरु 24 सितंबर", "दोपहर 12 से 12:30", "आपके टेक्नीशियन", "", "", ""],
      },
    ]);
  });

  it("goes as the version before while WhatsApp has not approved the next", async () => {
    await markTemplate("awaiting", "consultation_booked_v2");
    const sent = await sentThrough({ authKey: "key", integratedNumber: "919800000000", webhookToken: null });
    expect(sent).toMatchObject([{ template: "consultation_booked_v1", language: "hi" }]);
  });

  it("goes in English while WhatsApp has not approved its template in Hindi", async () => {
    await markTemplate("awaiting", "consultation_booked_v2", "hi");
    const sent = await sentThrough({ authKey: "key", integratedNumber: "919800000000", webhookToken: null });
    expect(sent).toMatchObject([{ template: "consultation_booked_v2", language: "en", form: { language: "en" } }]);
  });

  it("goes in English through the WhatsApp bridge, which has the English words alone", async () => {
    const [message] = await sentThrough(null);
    expect(message?.language).toBeUndefined();
    expect(message?.params[1]).toBe("demo");
  });
});
