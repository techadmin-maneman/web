// The WhatsApp menu's Book, once there is a form inside WhatsApp to book with (src/domain/whatsapp/menu.ts;
// docs/decisions/0376-booking-inside-whatsapp.md), through MSG91's webhook. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { Settings } from "../../../src/config/settings.ts";
import { holderOf } from "../../../src/domain/whatsapp/booking-form-token.ts";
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

const TOKEN = "an-msg91-webhook-token-of-thirty-two-chars";
const MSG91: NonNullable<Settings["messaging"]["msg91"]> = {
  authKey: "msg91-key",
  integratedNumber: "919800000000",
  webhookToken: TOKEN,
  forms: { privateKey: "unread", appSecret: "unread", booking: { en: "form-en", hi: "form-hi" } },
};
const MOBILE = "+919810000001";

let sent: ButtonsMessage[];
let refusesForms: boolean;
let logs: ReturnType<typeof captureLogs>;

const messaging = (): MessagingProvider => ({
  send: () => Promise.resolve({ ok: true, providerMessageId: "wa-template" }),
  connection: () => Promise.resolve({ open: true }),
  reply: () => Promise.resolve({ ok: true, providerMessageId: "wa-reply" }),
  buttons: (_to, message): Promise<SendResult> => {
    sent.push(message);
    return Promise.resolve(
      refusesForms && message.buttons.kind === "form"
        ? { ok: false, transient: false, detail: "no such form" }
        : { ok: true, providerMessageId: `wa-${String(sent.length)}` },
    );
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
  arrives({ interactive: { button_reply: { id: "menu_book", title: "Book consultation" } }, ...fields }, settings);

const filed = async () =>
  (await env.DB.prepare("SELECT direction, text, menu, delivery FROM chat_messages").all()).results;
const LINK = { kind: "link", title: "Book consultation", url: "http://localhost:4321/book" };

beforeEach(async () => {
  logs = captureLogs();
  await markDatabase();
  sent = [];
  refusesForms = false;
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
        text: "60 minutes at your home, completely free.\nOn a computer? localhost:4321/book",
        buttons: {
          kind: "form",
          title: "Book consultation",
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
    expect(await holderOf(keys, token, NOW)).toEqual({ mobileE164: MOBILE, language: "en" });
    expect(await holderOf(keys, token, new Date(NOW.getTime() + 25 * 60 * 60_000))).toBeNull();
  });

  it("sends Hindi's form to someone who chose Hindi", async () => {
    await arrives({ text: "Hi" });
    await arrives({ interactive: { button_reply: { id: "menu_hindi", title: "हिंदी" } } });
    await pressesBook();
    expect(sent.at(-1)).toMatchObject({
      text: "आपके घर पर 60 मिनट, बिल्कुल मुफ़्त।\nकंप्यूटर पर हैं? localhost:4321/book",
      buttons: { title: "कंसल्टेशन बुक करें", formId: "form-hi" },
    });
  });

  it("keeps it in the chat as the menu's message, for Care to see", async () => {
    await pressesBook();
    expect(await filed()).toEqual([
      { direction: "in", text: "Book consultation", menu: "book", delivery: null },
      {
        direction: "out",
        text: "60 minutes at your home, completely free.\nOn a computer? localhost:4321/book",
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
    refusesForms = true;
    await pressesBook();
    expect(sent.map(({ buttons }) => buttons.kind)).toEqual(["form", "link"]);
    expect(sent[1]).toEqual({ text: "60 minutes at your home, completely free.", buttons: LINK });
    expect(await filed()).toMatchObject([{ direction: "in" }, { direction: "out", delivery: "sent" }]);
  });

  it.each([
    ["a number outside India's, which no visit is booked for", { customerNumber: "971501234567" }, {}],
    ["anyone while the site takes no bookings", {}, { selfServeConsultations: false }],
    [
      "anyone before the form is published",
      {},
      {
        messaging: {
          ...LOCAL_SETTINGS.messaging,
          msg91: { ...MSG91, forms: { privateKey: "unread", appSecret: "unread", booking: null } },
        },
      },
    ],
    [
      "anyone without the form's secrets",
      {},
      { messaging: { ...LOCAL_SETTINGS.messaging, msg91: { ...MSG91, forms: null } } },
    ],
  ])("opens the booking page for %s", async (_who, fields, settings) => {
    await pressesBook(fields, settings);
    expect(sent.map(({ buttons }) => buttons)).toEqual([LINK]);
  });

  it("opens the try-on's page for See your new look, as before", async () => {
    await arrives({ interactive: { button_reply: { id: "menu_look", title: "See your new look" } } });
    expect(sent[0]?.buttons).toMatchObject({ kind: "link", url: "http://localhost:4321/try" });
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
