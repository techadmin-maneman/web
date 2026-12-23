// What the chat says once the confirmation of a visit booked in our form inside WhatsApp has gone
// (src/domain/whatsapp/after-booking.ts): that its building is to be found, where the address has no place on the map
// (docs/decisions/0383-an-address-with-no-place-on-the-map.md), then the questions before the visit, where any is left to
// ask (docs/decisions/0395-the-questions-once-booked.md). NOW is Monday 21 September 2026, noon in India. Every name and
// number here is made up.

import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { QUESTIONS_WORDS } from "../../../src/config/questions-form.ts";
import { FORM_WORDS } from "../../../src/config/whatsapp-forms.ts";
import { answerAfterHours } from "../../../src/domain/care/after-hours.ts";
import { recordFromClient } from "../../../src/domain/clients/hair-profiles.ts";
import { holderOf } from "../../../src/domain/whatsapp/form-token.ts";
import { DAY_MS } from "../../../src/lib/durations.ts";
import { indiaInstant } from "../../../src/lib/india-time.ts";
import { createLogger } from "../../../src/log.ts";
import { CARE_HOURS } from "../../../src/policy/care-hours.ts";
import type { ButtonsMessage, MessagingProvider, SendResult } from "../../../src/providers/messaging/index.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { aConsent, aGenericFirstFit, aHairProfile, anAddress, aPerson, aTechnician } from "../fixtures/index.ts";
import {
  appFor,
  captureLogs,
  fakeDependencies,
  LOCAL_CONFIG,
  LOCAL_SETTINGS,
  markDatabase,
  NOW,
  request,
} from "../helpers.ts";
import { pincode } from "../site/consultations-fixtures.ts";
import { formsOn, MOBILE, newLock, press, type FormOptions, type Lock } from "./form-fixtures.ts";

const BOOKED = {
  step: "book",
  pincode: "122018",
  name: "Karan Bhatia",
  plan: "consultation",
  date: "2026-09-23",
  time: "11:30",
  flat: "B-1204",
  building: "Palm Grove Heights",
  locality: "Sector 65",
  landmark: "",
};

const ASKED = {
  text: "We couldn’t place your address on the map.\nSearch for your building or society in the app, so your technician can find you.",
  buttons: { kind: "link", title: "Find your building", url: "http://app.localhost:4322/profile/address" },
};

/** The questions, by the app's page: LOCAL_CONFIG has no form for them. */
const QUESTIONS = {
  text: "A few questions, so your technician can prepare.",
  buttons: { kind: "link", title: "Answer in the app", url: "http://app.localhost:4322/questions" },
};

const CHAT = "11111111-1111-4111-8111-111111111111";
const CONFIRMED = "consultation_booked_v2";

const SENT: SendResult = { ok: true, providerMessageId: "wa-1" };
const REFUSED: SendResult = { ok: false, transient: false, detail: "refused" };

let lock: Lock;
let logs: ReturnType<typeof captureLogs>;
/** What went to the number, in order: a template by its name, a message with buttons whole. */
let sent: unknown[];
let templateAnswer: SendResult;
let buttonsAnswer: (message: ButtonsMessage) => SendResult;

beforeAll(async () => {
  lock = await newLock();
});

beforeEach(async () => {
  logs = captureLogs();
  await markDatabase();
  await aGenericFirstFit();
  await aTechnician({ id: "t1" });
  await pincode("122018", "Gurgaon South City II", "Gurgaon", true);
  sent = [];
  templateAnswer = SENT;
  buttonsAnswer = () => ({ ok: true, providerMessageId: `wa-buttons-${String(sent.length)}` });
});

const { buttons, ...templatesAlone } = {
  send: ({ template }) => {
    sent.push(template);
    return Promise.resolve(templateAnswer);
  },
  connection: () => Promise.resolve({ open: true }),
  buttons: (to, message) => {
    expect(to).toBe(MOBILE);
    sent.push(message);
    return Promise.resolve(buttonsAnswer(message));
  },
} satisfies MessagingProvider;

/** Their chat, as the menu left it: a button pressed `ago` milliseconds before. */
const wrote = (language: "en" | "hi" | null = "en", ago = 60_000) => {
  const at = new Date(NOW.getTime() - ago).toISOString();
  return env.DB.batch([
    env.DB.prepare(
      `INSERT INTO conversations (id, mobile_e164, state, opened_at, last_message_at, created_at, updated_at, language)
       VALUES (?4, ?1, 'closed', ?2, ?2, ?2, ?2, ?3)`,
    ).bind(MOBILE, at, language, CHAT),
    env.DB.prepare(
      `INSERT INTO chat_messages (id, conversation_id, direction, author, text, sent_at, created_at, menu)
       VALUES ('press', ?2, 'in', 'client', 'Book consultation', ?1, ?1, 'book')`,
    ).bind(at, CHAT),
  ]);
};

/** Books in the form, at an address the stub places only to its area unless it says otherwise. */
async function book(data: object = {}, options: FormOptions = {}): Promise<void> {
  expect((await press(lock, { ...BOOKED, ...data }, options)).screen).toBe("SUCCESS");
}

/** The queue sends the booking's confirmation; `withForms` where the environment has our forms inside WhatsApp. */
async function confirm(
  messaging: MessagingProvider = { ...templatesAlone, buttons },
  withForms = false,
): Promise<void> {
  const messageId = await env.DB.prepare(
    "SELECT id FROM outbound_messages WHERE kind = 'consultation_confirmation'",
  ).first<string>("id");
  const deps = fakeDependencies({ now: () => NOW, messaging });
  const settings = { ...LOCAL_SETTINGS, messaging: { ...LOCAL_SETTINGS.messaging, msg91: formsOn(lock) } };
  const config = withForms ? { ...LOCAL_CONFIG, settings } : LOCAL_CONFIG;
  await sendMessage({ db: env.DB, config, deps, log: createLogger(), messageId: messageId ?? "" });
}

const filed = async () =>
  (await env.DB.prepare("SELECT author, text, menu, delivery FROM chat_messages WHERE direction = 'out'").all())
    .results;
const setPin = (lat: number | null, approximate: 0 | 1) =>
  env.DB.prepare("UPDATE addresses SET lat = ?1, lng = ?1, pin_approximate = ?2").bind(lat, approximate).run();

describe("the building, asked for in the chat", () => {
  it("follows the confirmation, and is kept in the chat", async () => {
    await wrote();
    await book();
    expect(sent).toEqual([]);
    await confirm();
    expect(sent).toEqual([CONFIRMED, ASKED, QUESTIONS]);
    expect(await filed()).toEqual([
      { author: "auto", text: ASKED.text, menu: "building", delivery: "sent" },
      { author: "auto", text: QUESTIONS.text, menu: "questions", delivery: "sent" },
    ]);
  });

  it("is not asked for again, nor the questions, where the confirmation goes a second time", async () => {
    await wrote();
    await book();
    await confirm();
    await env.DB.prepare("UPDATE outbound_messages SET state = 'queued', sending_at = NULL").run();
    await confirm();
    expect(sent).toEqual([CONFIRMED, ASKED, QUESTIONS, CONFIRMED]);
  });

  it.each([
    ["no pin", null, 0],
    ["a rough pin", 28.4, 1],
  ] as const)("is asked for at an address with %s", async (_, lat, approximate) => {
    await wrote();
    await book();
    await setPin(lat, approximate);
    await confirm();
    expect(sent).toEqual([CONFIRMED, ASKED, QUESTIONS]);
  });

  it("is asked for in Hindi by someone who chose it", async () => {
    await wrote("hi");
    await book({}, { language: "hi" });
    await confirm();
    const { text, find } = FORM_WORDS.hi.noPlace;
    expect(sent[1]).toEqual({ text, buttons: { ...ASKED.buttons, title: find } });
  });

  it("is asked for where the consultation and fit is booked", async () => {
    await wrote();
    await book({ plan: "one_visit" });
    await confirm();
    expect(sent).toEqual([expect.stringMatching(/^one_visit_booked_/), ASKED, QUESTIONS]);
  });

  it("is asked for where the visit goes to an address on the account, with no place either", async () => {
    await wrote();
    await aPerson({ id: "p1", mobile_e164: MOBILE, name: "Karan B" });
    await aConsent("p1", { purpose: "whatsapp_visits" });
    await anAddress("p1", { line1: "House 12", pincode: "122018" });
    await setPin(null, 0);
    await book({ building: "Sunrise Greens" });
    await confirm();
    expect(sent).toEqual([CONFIRMED, ASKED, QUESTIONS]);
  });

  it("fits on WhatsApp's button", () => {
    for (const { noPlace } of Object.values(FORM_WORDS)) expect(noPlace.find.length).toBeLessThanOrEqual(20);
  });
});

describe("what it asks, in the Care inbox", () => {
  it("is among our automatic messages, and their own words stay the chat's last line", async () => {
    await wrote();
    await env.DB.prepare(
      `INSERT INTO chat_messages (id, conversation_id, direction, author, text, sent_at, created_at)
       VALUES ('in-1', ?1, 'in', 'client', 'Do you come to Sector 65?', ?2, ?2)`,
    )
      .bind(CHAT, NOW.toISOString())
      .run();
    await book();
    await confirm();
    const ops = appFor("local", fakeDependencies({ now: () => NOW }), {}, "ops");
    const { items } = await (
      await request(ops, `/api/conversations/${CHAT}`)
    ).json<{ items: { message?: string }[] }>();
    expect(items.map(({ message }) => message)).toEqual(
      expect.arrayContaining(["building_asked_for", "questions_to_answer"]),
    );
    const { conversations } = await (
      await request(ops, "/api/conversations?view=all")
    ).json<{ conversations: { last_line: string | null }[] }>();
    expect(conversations).toMatchObject([{ last_line: "Do you come to Sector 65?" }]);
  });

  it("is no answer to what they write that night, which still gets one", async () => {
    const tonight = indiaInstant("2026-09-21", "23:00");
    await wrote();
    await book();
    await confirm();
    await env.DB.prepare("UPDATE chat_messages SET sent_at = ?1 WHERE direction = 'out'")
      .bind(tonight.toISOString())
      .run();
    const answered = await answerAfterHours(
      env.DB,
      { ...templatesAlone, reply: () => Promise.resolve({ ok: true, providerMessageId: "wa-2" }) },
      LOCAL_SETTINGS.messaging,
      { mobileE164: MOBILE, at: new Date(tonight.getTime() + 60_000), hours: CARE_HOURS },
    );
    expect(answered).toBe("sent");
  });
});

describe("the building is not asked for", () => {
  it("where Google placed the address", async () => {
    await wrote();
    await book({ building: "Sunrise Greens" });
    await confirm();
    expect(sent).toEqual([CONFIRMED, QUESTIONS]);
  });

  it("where they found it in the app before the confirmation went", async () => {
    await wrote();
    await book();
    await setPin(28.4, 0);
    await confirm();
    expect(sent).toEqual([CONFIRMED, QUESTIONS]);
  });
});

describe("the questions, asked in the chat once booked", () => {
  const placed = { building: "Sunrise Greens" };
  const ALL = { ask_stage: true, ask_remedies: true, ask_skin: true };
  const form = (data: object) => ({
    text: `${QUESTIONS.text}\nOn a computer? app.localhost:4322/questions`,
    buttons: {
      kind: "form",
      title: "Answer",
      formId: "questions-en",
      token: expect.any(String) as string,
      screen: "QUESTIONS",
      data,
    },
  });

  it("go as the form inside WhatsApp where there is one, theirs alone", async () => {
    await wrote();
    await book(placed);
    await confirm(undefined, true);
    expect(sent).toEqual([CONFIRMED, form(ALL)]);
    const { token } = (sent[1] as { buttons: { token: string } }).buttons;
    expect(await holderOf(LOCAL_SETTINGS.tryon.linkSigningKey, token, NOW)).toEqual({
      form: "questions",
      mobileE164: MOBILE,
      language: "en",
    });
  });

  it("go in Hindi to someone who chose it", async () => {
    await wrote("hi");
    await book(placed, { language: "hi" });
    await confirm(undefined, true);
    expect(sent[1]).toMatchObject({
      text: expect.stringContaining(QUESTIONS_WORDS.hi.chat.text) as string,
      buttons: { title: QUESTIONS_WORDS.hi.chat.form, formId: "questions-hi" },
    });
  });

  it("go before a consultation and fit in one visit", async () => {
    await wrote();
    await book({ ...placed, plan: "one_visit" });
    await confirm();
    expect(sent).toEqual([expect.stringMatching(/^one_visit_booked_/), QUESTIONS]);
  });

  it("are only what we do not have", async () => {
    await wrote();
    await aPerson({ id: "p1", mobile_e164: MOBILE, name: "Karan B" });
    await aConsent("p1", { purpose: "whatsapp_visits" });
    await aHairProfile("p1", { norwood_stage: "IV" });
    await book(placed);
    await confirm(undefined, true);
    expect(sent[1]).toEqual(form({ ...ALL, ask_stage: false }));
  });

  it("are not asked of someone who has answered", async () => {
    await wrote();
    await aPerson({ id: "p1", mobile_e164: MOBILE, name: "Karan B" });
    await aConsent("p1", { purpose: "whatsapp_visits" });
    await recordFromClient(env.DB, "p1", { stage: null, remedies: ["none"], skinAndAllergies: null }, NOW);
    await book(placed);
    await confirm(undefined, true);
    expect(sent).toEqual([CONFIRMED]);
    expect(await filed()).toEqual([]);
  });

  it("go as the app's page where WhatsApp refuses the form", async () => {
    await wrote();
    await book(placed);
    buttonsAnswer = ({ buttons: { kind } }) => (kind === "form" ? REFUSED : SENT);
    await confirm(undefined, true);
    expect(sent).toEqual([CONFIRMED, form(ALL), QUESTIONS]);
    expect(await filed()).toEqual([{ author: "auto", text: QUESTIONS.text, menu: "questions", delivery: "sent" }]);
  });
});

describe("nothing is asked", () => {
  it("where there is nothing to ask", async () => {
    await wrote();
    await aPerson({ id: "p1", mobile_e164: MOBILE, name: "Karan B" });
    await aConsent("p1", { purpose: "whatsapp_visits" });
    await aHairProfile("p1", { norwood_stage: "IV", remedies: '["none"]' });
    await book({ building: "Sunrise Greens" });
    await confirm();
    expect(sent).toEqual([CONFIRMED]);
  });

  it.each(["site", "app", "ops"])("of a visit booked elsewhere (%s)", async (from) => {
    await wrote();
    await book();
    await env.DB.prepare("UPDATE slot_holds SET booked_from = ?1").bind(from).run();
    await confirm();
    expect(sent).toEqual([CONFIRMED]);
  });

  it("where they last wrote more than a day ago", async () => {
    await wrote("en", DAY_MS + 60_000);
    await book();
    await confirm();
    expect(sent).toEqual([CONFIRMED]);
  });

  it("where the provider sends no buttons", async () => {
    await wrote();
    await book();
    await confirm(templatesAlone);
    expect(sent).toEqual([CONFIRMED]);
    expect(await filed()).toEqual([]);
  });

  it("where the confirmation did not go", async () => {
    await wrote();
    await book();
    templateAnswer = REFUSED;
    await confirm();
    expect(sent).toEqual([CONFIRMED]);
  });

  it("twice, where the queue hands the confirmation over again", async () => {
    await wrote();
    await book();
    await confirm();
    await confirm();
    expect(sent).toEqual([CONFIRMED, ASKED, QUESTIONS]);
  });
});

it("leaves the confirmation sent where WhatsApp refuses what is asked, and does not try it again", async () => {
  await wrote();
  await book();
  buttonsAnswer = () => REFUSED;
  await confirm();
  await confirm();
  expect(sent).toEqual([CONFIRMED, ASKED, QUESTIONS]);
  expect(
    await env.DB.prepare("SELECT state FROM outbound_messages WHERE kind = 'consultation_confirmation'").first("state"),
  ).toBe("sent");
  expect(await filed()).toEqual([
    { author: "auto", text: ASKED.text, menu: "building", delivery: "failed" },
    { author: "auto", text: QUESTIONS.text, menu: "questions", delivery: "failed" },
  ]);
  for (const event of ["building_not_asked_for", "questions_not_asked"]) {
    expect(logs.lines()).toContainEqual(expect.objectContaining({ event }));
  }
});
