// The WhatsApp menu's Book and See your new look, once there are forms inside WhatsApp for them
// (src/domain/whatsapp/menu.ts; docs/decisions/0376-booking-inside-whatsapp.md and 0379-the-try-on-inside-whatsapp.md),
// through MSG91's webhook. NOW is Monday 21 September 2026, noon in India. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { Settings } from "../../../src/config/settings.ts";
import { holderOf } from "../../../src/domain/whatsapp/form-token.ts";
import type { ButtonsMessage, MessagingProvider, SendResult } from "../../../src/providers/messaging/index.ts";
import {
  appFor,
  captureLogs,
  fakeDependencies,
  fakeQueue,
  LOCAL_SETTINGS,
  markDatabase,
  NOW,
  request,
} from "../helpers.ts";
import { insertJob, insertPerson } from "../tryon-fixtures.ts";

const TOKEN = "an-msg91-webhook-token-of-thirty-two-chars";
const MSG91: NonNullable<Settings["messaging"]["msg91"]> = {
  authKey: "msg91-key",
  integratedNumber: "919800000000",
  webhookToken: TOKEN,
  forms: {
    privateKey: "unread",
    appSecret: "unread",
    booking: { en: "form-en", hi: "form-hi" },
    look: { en: "look-en", hi: "look-hi" },
    questions: { en: "questions-en", hi: "questions-hi" },
  },
};
const MOBILE = "+919810000001";

let sent: ButtonsMessage[];
/** What MSG91 says of a form, or of what is said in its place; null where it takes it. */
let insideRefused: Extract<SendResult, { ok: false }> | null;
let logs: ReturnType<typeof captureLogs>;

const messaging = (): MessagingProvider => ({
  send: () => Promise.resolve({ ok: true, providerMessageId: "wa-template" }),
  connection: () => Promise.resolve({ open: true }),
  reply: () => Promise.resolve({ ok: true, providerMessageId: "wa-reply" }),
  buttons: (_to, message): Promise<SendResult> => {
    sent.push(message);
    const refused = message.buttons.kind === "link" ? null : insideRefused;
    return Promise.resolve(refused ?? { ok: true, providerMessageId: `wa-${String(sent.length)}` });
  },
});

/** An inbound event as MSG91 posts it. */
const arrives = (fields: object, settings: Partial<Settings> = {}) =>
  request(
    appFor("local", fakeDependencies({ messaging: messaging() }), {
      messaging: { ...LOCAL_SETTINGS.messaging, msg91: MSG91 },
      ...settings,
    }),
    "/api/hooks/msg91",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({
        customerNumber: MOBILE.slice(1),
        uuid: crypto.randomUUID(),
        direction: "0",
        customerName: "Karan Bhatia",
        ...fields,
      }),
    },
    { MESSAGE_QUEUE: fakeQueue() },
  );

const pressesBook = (fields: object = {}, settings: Partial<Settings> = {}) =>
  arrives({ interactive: { button_reply: { id: "menu_book", title: "Book a visit" } }, ...fields }, settings);

const pressesLook = (fields: object = {}, settings: Partial<Settings> = {}) =>
  arrives({ interactive: { button_reply: { id: "menu_look", title: "See your new look" } }, ...fields }, settings);

/** MSG91's settings, their forms changed. */
const withForms = (forms: Partial<NonNullable<typeof MSG91.forms>> | null): Partial<Settings> => ({
  messaging: {
    ...LOCAL_SETTINGS.messaging,
    msg91: {
      ...MSG91,
      forms:
        forms === null
          ? null
          : { privateKey: "unread", appSecret: "unread", booking: null, look: null, questions: null, ...forms },
    },
  },
});

/** Hindi chosen, from the menu. */
async function choosesHindi(): Promise<void> {
  await arrives({ text: "Hi" });
  await arrives({ interactive: { button_reply: { id: "menu_hindi", title: "हिंदी" } } });
}

const REFUSED = { ok: false, transient: false, detail: "no such form" } as const;
const UNCONFIRMED = { ok: false, transient: false, unconfirmed: true, detail: "no reply in time" } as const;

const filed = async () =>
  (await env.DB.prepare("SELECT direction, text, menu, delivery FROM chat_messages").all()).results;
const LINK = { kind: "link", title: "Book a visit", url: "http://localhost:4321/book" };
const LOOK_LINK = { kind: "link", title: "See your new look", url: "http://localhost:4321/try" };

/** A look this number asked for three days ago. */
async function hadLook(state: string): Promise<void> {
  await insertPerson("p1", MOBILE);
  const claimed = new Date(NOW.getTime() - 3 * 24 * 60 * 60_000).toISOString();
  await insertJob({ id: crypto.randomUUID(), person_id: "p1", state, claimed_at: claimed, preset: "quiff" });
}

beforeEach(async () => {
  logs = captureLogs();
  await markDatabase();
  sent = [];
  insideRefused = null;
  await env.DB.prepare(
    "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('whatsapp_menu', ?1, 'ops', '2026-09-01T00:00:00.000Z')",
  )
    .bind(JSON.stringify({ new_people: "on" }))
    .run();
});

describe("the WhatsApp menu's Book, with a form to book in", () => {
  it("sends the form, with their WhatsApp name filled in and a token that names their number", async () => {
    await pressesBook();
    expect(sent).toEqual([
      {
        text: "60 minutes at your home. The consultation is completely free.\nOn a computer? localhost:4321/book",
        buttons: {
          kind: "form",
          title: "Book a visit",
          formId: "form-en",
          token: expect.any(String) as string,
          screen: "AREA",
          data: { name: "Karan Bhatia" },
        },
      },
    ]);
    const { buttons } = sent[0] ?? {};
    const token = buttons?.kind === "form" ? buttons.token : "";
    const keys = LOCAL_SETTINGS.tryon.linkSigningKey;
    expect(await holderOf(keys, token, NOW)).toEqual({ form: "book", mobileE164: MOBILE, language: "en" });
    expect(await holderOf(keys, token, new Date(NOW.getTime() + 25 * 60 * 60_000))).toBeNull();
  });

  it("sends Hindi's form to someone who chose Hindi", async () => {
    await choosesHindi();
    await pressesBook();
    expect(sent.at(-1)).toMatchObject({
      text: "आपके घर पर 60 मिनट। कंसल्टेशन बिल्कुल मुफ़्त।\nकंप्यूटर पर हैं? localhost:4321/book",
      buttons: { title: "विज़िट बुक करें", formId: "form-hi" },
    });
  });

  it("keeps it in the chat as the menu's message, for Care to see", async () => {
    await pressesBook();
    expect(await filed()).toEqual([
      { direction: "in", text: "Book a visit", menu: "book", delivery: null },
      {
        direction: "out",
        text: "60 minutes at your home. The consultation is completely free.\nOn a computer? localhost:4321/book",
        menu: "book",
        delivery: "sent",
      },
    ]);
  });

  it.each([[undefined], [null], [""], ["~*King*~ 007"], [{ name: "Karan" }]])(
    "leaves the name empty where WhatsApp's is %j",
    async (customerName) => {
      await pressesBook({ customerName });
      expect(sent[0]?.buttons).toMatchObject({ kind: "form", data: { name: "" } });
    },
  );

  it("opens the booking page instead where WhatsApp refuses the form", async () => {
    insideRefused = REFUSED;
    await pressesBook();
    expect(sent.map(({ buttons }) => buttons.kind)).toEqual(["form", "link"]);
    expect(sent[1]).toEqual({ text: "60 minutes at your home. The consultation is completely free.", buttons: LINK });
    expect(await filed()).toMatchObject([{ direction: "in" }, { direction: "out", delivery: "sent" }]);
  });

  it.each([
    ["Book", pressesBook],
    ["See your new look", pressesLook],
  ])("sends nothing after a form that may have gone (%s)", async (_button, presses) => {
    insideRefused = UNCONFIRMED;
    await presses();
    expect(sent.map(({ buttons }) => buttons.kind)).toEqual(["form"]);
    expect(await filed()).toMatchObject([{ direction: "in" }, { direction: "out", delivery: "failed" }]);
  });

  it.each([
    ["a number outside India's, which no visit is booked for", { customerNumber: "971501234567" }, {}],
    ["anyone while the site takes no bookings", {}, { selfServeConsultations: false }],
    ["anyone before the form is published", {}, withForms({ look: { en: "look-en", hi: "look-hi" } })],
    ["anyone without the forms' secrets", {}, withForms(null)],
  ])("opens the booking page for %s", async (_who, fields, settings) => {
    await pressesBook(fields, settings);
    expect(sent.map(({ buttons }) => buttons)).toEqual([LINK]);
  });
});

describe("the WhatsApp menu's See your new look, with a form to see it in", () => {
  const TEXT = "See yourself with a full head of hair.\nFree. Deleted after 14 days. Never used to train AI.";

  it("sends the form, with their WhatsApp name and a token that names their number", async () => {
    await pressesLook();
    expect(sent).toEqual([
      {
        text: `${TEXT}\nOn a computer? localhost:4321/try`,
        buttons: {
          kind: "form",
          title: "See your new look",
          formId: "look-en",
          token: expect.any(String) as string,
          screen: "PHOTO",
          data: { name: "Karan Bhatia", ask_name: false },
        },
      },
    ]);
    const { buttons } = sent[0] ?? {};
    const token = buttons?.kind === "form" ? buttons.token : "";
    expect(await holderOf(LOCAL_SETTINGS.tryon.linkSigningKey, token, NOW)).toEqual({
      form: "look",
      mobileE164: MOBILE,
      language: "en",
    });
    expect(await filed()).toMatchObject([
      { direction: "in", menu: "look" },
      { direction: "out", menu: "look", delivery: "sent" },
    ]);
  });

  it("sends Hindi's form to someone who chose Hindi", async () => {
    await choosesHindi();
    await pressesLook();
    expect(sent.at(-1)).toMatchObject({
      text: "खुद को घने बालों के साथ देखें।\nमुफ़्त। 14 दिन बाद डिलीट। AI को सिखाने में कभी इस्तेमाल नहीं।\nकंप्यूटर पर हैं? localhost:4321/try",
      buttons: { title: "अपना नया लुक देखें", formId: "look-hi" },
    });
  });

  it.each([[undefined], [null], [""], ["~*King*~ 007"]])(
    "asks for their name where WhatsApp's is %j",
    async (customerName) => {
      await pressesLook({ customerName });
      expect(sent[0]?.buttons).toMatchObject({ kind: "form", data: { name: "", ask_name: true } });
    },
  );

  it.each([["Try another photo"], ["दूसरी फ़ोटो चुनें"]])("sends it for %s, reported as words", async (text) => {
    await choosesHindi();
    await arrives({ text });
    expect(sent.at(-1)?.buttons).toMatchObject({ kind: "form", formId: "look-hi" });
  });

  const BOOK_AND_TALK = [
    { id: "menu_book", title: "Book a visit" },
    { id: "menu_talk", title: "Talk to us" },
  ];
  const IN_HINDI = [
    { id: "menu_book", title: "विज़िट बुक करें" },
    { id: "menu_talk", title: "हमसे बात करें" },
  ];

  it.each([
    ["ready", "Your look has already been sent.\nOne look every 30 days.", BOOK_AND_TALK],
    ["rendering", "Your new look is on its way.\nIt’ll reach you here within minutes.", BOOK_AND_TALK],
  ])("says where their look stands, one that is %s, with Book and Talk to us", async (state, text, replies) => {
    await hadLook(state);
    await pressesLook();
    expect(sent).toEqual([{ text, buttons: { kind: "replies", replies } }]);
    expect(await filed()).toMatchObject([{ direction: "in" }, { direction: "out", text, menu: "look" }]);
  });

  it.each([
    ["expired", "आपका लुक भेजा जा चुका है।\n30 दिन में एक ही लुक मिलता है।"],
    ["queued", "आपका नया लुक आ रहा है।\nकुछ ही मिनटों में यहीं मिलेगा।"],
  ])("says so in Hindi to someone who chose it (%s)", async (state, text) => {
    await hadLook(state);
    await choosesHindi();
    await pressesLook();
    expect(sent.at(-1)).toEqual({ text, buttons: { kind: "replies", replies: IN_HINDI } });
  });

  it.each([
    [1, "Your look has already been sent.\nOne look a day."],
    [2, "Your look has already been sent.\nOne look every 2 days."],
  ])("says how often they get one, where that is every %i", async (days, text) => {
    await env.DB.prepare(
      "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('tryon_look_days', ?1, 'ops', '2026-09-01T00:00:00.000Z')",
    )
      .bind(String(days))
      .run();
    await hadLook("ready");
    await env.DB.prepare("UPDATE tryon_jobs SET claimed_at = ?1").bind(NOW.toISOString()).run();
    await pressesLook();
    expect(sent[0]?.text).toBe(text);
  });

  it.each([
    ["en", "This number is out of tries for today. Try again tomorrow.", BOOK_AND_TALK],
    ["hi", "इस नंबर से आज की कोशिशें पूरी हो चुकी हैं। कल फिर कोशिश करें।", IN_HINDI],
  ])(
    "says so where they are out of tries for the day, with Book and Talk to us (%s)",
    async (language, text, replies) => {
      if (language === "hi") await choosesHindi();
      await pressesLook({}, { tryon: { ...LOCAL_SETTINGS.tryon, claimMobileDailyLimit: 0 } });
      expect(sent.at(-1)).toEqual({ text, buttons: { kind: "replies", replies } });
    },
  );

  it("sends no link after it where that may have gone", async () => {
    await hadLook("ready");
    insideRefused = UNCONFIRMED;
    await pressesLook();
    expect(sent.map(({ buttons }) => buttons.kind)).toEqual(["replies"]);
  });

  it("sends the form again after a look that failed", async () => {
    await hadLook("failed");
    await pressesLook();
    expect(sent[0]?.buttons.kind).toBe("form");
  });

  it("opens the try-on's page instead where WhatsApp refuses the form", async () => {
    insideRefused = REFUSED;
    await pressesLook();
    expect(sent.map(({ buttons }) => buttons.kind)).toEqual(["form", "link"]);
    expect(sent[1]).toEqual({ text: TEXT, buttons: LOOK_LINK });
  });

  it.each([
    ["a number outside India's", { customerNumber: "971501234567" }, {}],
    ["anyone before the form is published", {}, withForms({ booking: { en: "form-en", hi: "form-hi" } })],
    ["anyone without the forms' secrets", {}, withForms(null)],
  ])("opens the try-on's page for %s", async (_who, fields, settings) => {
    await pressesLook(fields, settings);
    expect(sent).toEqual([{ text: TEXT, buttons: LOOK_LINK }]);
  });

  it("opens the try-on's page while the try-on is stopped, which says so", async () => {
    await env.DB.prepare(
      `INSERT INTO alerts (id, key, message, count, first_seen_at, last_seen_at)
       VALUES ('a1', 'tryon_paused:credits', 'YouCam is out of units', 1, ?1, ?1)`,
    )
      .bind(NOW.toISOString())
      .run();
    await pressesLook();
    expect(sent.map(({ buttons }) => buttons)).toEqual([LOOK_LINK]);
  });
});

describe("a form finished, as WhatsApp reports it", () => {
  const response = JSON.stringify({ flow_token: "a-token", mm_form: "booking" });
  const nfm = { type: "nfm_reply", nfm_reply: { name: "flow", body: "Sent", response_json: response } };

  it.each([
    ["an object", { interactive: nfm }],
    ["JSON in a string", { interactive: JSON.stringify(nfm) }],
    ["the content", { content: JSON.stringify({ interactive: nfm }) }],
    ["the messages list", { messages: JSON.stringify([{ id: "wamid.F", interactive: nfm }]) }],
    ["its answer alone, as words", { text: response }],
  ])("is neither filed nor answered, from %s", async (_where, fields) => {
    expect((await arrives(fields)).status).toBe(204);
    expect(await filed()).toEqual([]);
    expect(sent).toEqual([]);
    expect(logs.lines().some((line) => line.event === "msg91_message_unread")).toBe(false);
  });

  it("is told from a STOP sent in reply to one", async () => {
    await arrives({ text: "STOP", messages: JSON.stringify([{ id: "wamid.S", context: { interactive: nfm } }]) });
    expect(await filed()).toMatchObject([{ direction: "in", text: "STOP" }]);
    expect(sent).toEqual([]);
  });

  it("is told from words that only speak of one", async () => {
    await arrives({ text: "The flow_token form did not open" });
    expect(await filed()).toMatchObject([{ direction: "in" }, { direction: "out" }]);
  });
});
