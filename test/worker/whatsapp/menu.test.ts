// The WhatsApp menu (src/domain/whatsapp/menu.ts; docs/decisions/0375-the-whatsapp-menu.md), through MSG91's webhook:
// someone new chooses a language, then books, sees their new look or asks for a person; Care see it all in the chat, and
// what they have taken up the menu leaves alone. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { Settings } from "../../../src/config/settings.ts";
import { MENU_PICTURE } from "../../../src/config/whatsapp-menu.ts";
import type { App } from "../../../src/http/context.ts";
import { indiaInstant } from "../../../src/lib/india-time.ts";
import { MENU_MOST_A_DAY } from "../../../src/policy/whatsapp-menu.ts";
import type { ButtonsMessage, MessagingProvider, SendResult } from "../../../src/providers/messaging/index.ts";
import { aTechnician } from "../fixtures/index.ts";
import {
  appFor,
  captureLogs,
  eraseByMobile,
  fakeDependencies,
  fakeQueue,
  LOCAL_SETTINGS,
  markDatabase,
  request,
} from "../helpers.ts";
import { insertPerson } from "../tryon-fixtures.ts";

const TOKEN = "an-msg91-webhook-token-of-thirty-two-chars";
const MSG91: NonNullable<Settings["messaging"]["msg91"]> = {
  authKey: "msg91-key",
  integratedNumber: "919800000000",
  webhookToken: TOKEN,
};
const MOBILE = "+919810000001";
const DAY = "2026-12-08";

type Sent = { readonly to: string; readonly text: string } & Partial<ButtonsMessage>;

let sent: Sent[];
/** Why the next messages do not go; null while they do. */
let refusal: string | null;
let now: Date;
let ops: App;

const taken = (): Promise<SendResult> =>
  Promise.resolve(
    refusal === null
      ? { ok: true, providerMessageId: `wa-${String(sent.length)}` }
      : { ok: false, transient: false, detail: refusal },
  );

const messaging = (): MessagingProvider => ({
  send: () => Promise.resolve({ ok: true, providerMessageId: "wa-template" }),
  connection: () => Promise.resolve({ open: true }),
  reply: (to, text) => {
    sent.push({ to, text });
    return taken();
  },
  buttons: (to, message) => {
    sent.push({ to, ...message });
    return taken();
  },
});

/** An inbound event as MSG91 posts it, at `time` on the day. */
function arrives(time: string, fields: object, settings: Partial<Settings["messaging"]> = {}) {
  now = indiaInstant(DAY, time);
  return request(
    appFor("local", fakeDependencies({ messaging: messaging(), now: () => now }), {
      messaging: { ...LOCAL_SETTINGS.messaging, msg91: MSG91, ...settings },
    }),
    "/api/hooks/msg91",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({
        customerNumber: MOBILE.slice(1),
        uuid: crypto.randomUUID(),
        direction: "0",
        ...fields,
      }),
    },
    { MESSAGE_QUEUE: fakeQueue() },
  );
}

const writes = (time: string, text: string, settings?: Partial<Settings["messaging"]>) =>
  arrives(time, { text }, settings);
const presses = (time: string, id: string, title: string) =>
  arrives(time, { interactive: { type: "button_reply", button_reply: { id, title } } });

const turnMenu = (to: "on" | "off") =>
  env.DB.prepare(
    "INSERT OR REPLACE INTO ops_settings (name, value, set_by, set_at) VALUES ('whatsapp_menu', ?1, 'ops', ?2)",
  )
    .bind(JSON.stringify({ new_people: to }), "2026-12-01T00:00:00.000Z")
    .run();

const chat = () =>
  env.DB.prepare(
    "SELECT id, state, language, opened_at, asked_for_person_at, last_inbound_at FROM conversations",
  ).first<{
    id: string;
    state: string;
    language: string | null;
    opened_at: string;
    asked_for_person_at: string | null;
    last_inbound_at: string | null;
  }>();

const texts = () => sent.map(({ text }) => text.split("\n")[0]);

const careReplies = async (time: string, state = "waiting") => {
  const { id } = (await chat()) ?? { id: "" };
  const at = indiaInstant(DAY, time).toISOString();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO chat_messages (id, conversation_id, direction, author, text, sent_at, created_at, delivery)
       VALUES (?1, ?2, 'out', 'asha@maneman.in', 'Hello', ?3, ?3, 'sent')`,
    ).bind(crypto.randomUUID(), id, at),
    env.DB.prepare("UPDATE conversations SET state = ?3, last_message_at = ?2 WHERE id = ?1").bind(id, at, state),
  ]);
};

const closes = (time = "11:59") =>
  env.DB.prepare("UPDATE conversations SET state = 'closed', closed_at = ?1")
    .bind(indiaInstant(DAY, time).toISOString())
    .run();

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  sent = [];
  refusal = null;
  ops = appFor("local", fakeDependencies({ now: () => now }), {}, "ops");
  await turnMenu("on");
});

const WELCOME = "Welcome to Mane Man. Choose your language.";
const MENU = "Hair patches of 100% real human hair, fitted at home in Gurgaon.";

describe("the WhatsApp menu", () => {
  it("asks someone new for their language, then shows the menu in it", async () => {
    await writes("11:00", "Hi");
    expect(sent).toEqual([
      {
        to: MOBILE,
        text: `${WELCOME}\nअपनी भाषा चुनें।`,
        buttons: {
          kind: "replies",
          replies: [
            { id: "menu_english", title: "English" },
            { id: "menu_hindi", title: "हिंदी" },
          ],
        },
      },
    ]);
    await presses("11:01", "menu_english", "English");
    expect(sent[1]).toEqual({
      to: MOBILE,
      text: `${MENU}\n\nWhat would you like to do?`,
      picture: MENU_PICTURE.local,
      buttons: {
        kind: "replies",
        replies: [
          { id: "menu_book", title: "Book a visit" },
          { id: "menu_look", title: "See your new look" },
          { id: "menu_talk", title: "Talk to us" },
        ],
      },
    });
    await writes("11:05", "What do you do?");
    expect(texts().slice(2)).toEqual([MENU]);
    expect(await chat()).toMatchObject({ language: "en", state: "open" });
  });

  it("answers in Hindi once Hindi is chosen, and gives the language buttons again when asked", async () => {
    await writes("11:00", "Hi");
    await presses("11:01", "menu_hindi", "हिंदी");
    await presses("11:02", "menu_book", "विज़िट बुक करें");
    await presses("11:03", "menu_look", "अपना नया लुक देखें");
    await presses("11:04", "menu_talk", "हमसे बात करें");
    await writes("11:05", "भाषा");
    await writes("11:06", " language ");
    await presses("11:07", "menu_english", "English");
    expect(texts()).toEqual([
      WELCOME,
      "100% असली इंसानी बालों से बना हेयर पैच, गुड़गांव में आपके घर पर फ़िट।",
      "आपके घर पर 60 मिनट। कंसल्टेशन बिल्कुल मुफ़्त।",
      "खुद को घने बालों के साथ देखें।",
      "अपना सवाल लिखें। हमारी टीम यहीं जवाब देगी, सुबह 9:30 से शाम 7 बजे तक।",
      "Choose your language.",
      "Choose your language.",
      MENU,
    ]);
    expect(await chat()).toMatchObject({ language: "en" });
  });

  it("opens the booking page and the try-on, and leaves what they wrote waiting on Care", async () => {
    await writes("11:00", "What does it cost?");
    await presses("11:01", "menu_english", "English");
    await presses("11:02", "menu_book", "Book a visit");
    expect(sent.at(-1)).toEqual({
      to: MOBILE,
      text: "60 minutes at your home. The consultation is completely free.",
      buttons: { kind: "link", title: "Book a visit", url: "http://localhost:4321/book" },
    });
    await presses("11:03", "menu_look", "See your new look");
    expect(sent.at(-1)?.buttons).toEqual({
      kind: "link",
      title: "See your new look",
      url: "http://localhost:4321/try",
    });
    const written = indiaInstant(DAY, "11:00").toISOString();
    expect(await chat()).toMatchObject({ state: "open", opened_at: written, last_inbound_at: written });
  });

  it("answers a button that begins a chat, as an old one pressed may, and leaves it closed until they write", async () => {
    await presses("11:00", "menu_book", "Book a visit");
    expect(texts()).toEqual(["60 minutes at your home. The consultation is completely free."]);
    expect(await chat()).toMatchObject({ state: "closed", language: null, last_inbound_at: null });
    // Their first words wait on Care from when they are written.
    await writes("15:00", "Which areas do you cover?");
    const written = indiaInstant(DAY, "15:00").toISOString();
    expect(await chat()).toMatchObject({ state: "open", opened_at: written, last_inbound_at: written });
  });

  it("hands someone who asks to talk to Care, and leaves what they write to them", async () => {
    await writes("11:00", "Hi");
    await presses("11:01", "menu_english", "English");
    await presses("11:02", "menu_talk", "Talk to us");
    expect(sent.at(-1)).toEqual({ to: MOBILE, text: "Ask away. Our team replies here, 9:30 am to 7 pm." });
    const asked = indiaInstant(DAY, "11:02").toISOString();
    expect(await chat()).toMatchObject({ state: "open", asked_for_person_at: asked, last_inbound_at: asked });
    await writes("11:03", "Do you do grey hair too?");
    expect(sent).toHaveLength(3);
    // A button still answers, and the chat still waits on Care.
    await presses("11:04", "menu_book", "Book a visit");
    expect(sent).toHaveLength(4);
    expect(await chat()).toMatchObject({ state: "open" });
  });

  it("says when Care are back, in their language, to what they write after Talk to us at night", async () => {
    await writes("20:00", "Hi");
    await presses("20:01", "menu_hindi", "हिंदी");
    await presses("20:02", "menu_talk", "हमसे बात करें");
    await writes("20:03", "क्या आप सफ़ेद बाल भी करते हैं?");
    await writes("20:04", "Hello?");
    expect(sent.slice(3)).toEqual([
      { to: MOBILE, text: "आपके संदेश के लिए धन्यवाद।\nहम कल सुबह 9:30 बजे वापस आएंगे और 10 बजे तक जवाब देंगे।" },
    ]);
  });

  it("leaves a chat Care have answered to Care, until they close it", async () => {
    await writes("11:00", "Hi");
    await presses("11:01", "menu_english", "English");
    await careReplies("11:05");
    await writes("11:10", "Thanks. How long does it last?");
    // Care may ask what a button happens to say.
    await writes("11:11", "English");
    await writes("11:12", "Book a visit");
    expect(sent).toHaveLength(2);
    expect(await chat()).toMatchObject({ state: "open", last_inbound_at: indiaInstant(DAY, "11:12").toISOString() });
    await closes();
    await writes("12:00", "Hi again");
    expect(texts().slice(2)).toEqual([MENU]);
  });

  it("leaves to Care what answers them where they wrote in a chat they had closed", async () => {
    await writes("11:00", "Hi");
    await presses("11:01", "menu_english", "English");
    await closes("11:30");
    await careReplies("12:00", "closed");
    await writes("12:05", "Yes please");
    await writes("12:06", "Tomorrow works");
    expect(sent).toHaveLength(2);
    expect(await chat()).toMatchObject({ state: "open" });
    // Closed again, the menu answers.
    await closes("12:30");
    await writes("13:00", "Hi");
    await writes("13:05", "Anyone?");
    expect(texts().slice(2)).toEqual([MENU, MENU]);
  });

  it("takes a button's words written before it sent any as words, for Care to see", async () => {
    await writes("11:00", "Book a visit");
    expect(texts()).toEqual([WELCOME]);
    expect(await chat()).toMatchObject({ state: "open", last_inbound_at: indiaInstant(DAY, "11:00").toISOString() });
  });

  it.each([
    [
      "Hi, I’d like to book a consultation. (code M7K2Q9XP)",
      "60 minutes at your home. The consultation is completely free.",
    ],
    ["Hi, I’d like to see my new look.", "See yourself with a full head of hair."],
    ["Book a visit", "60 minutes at your home. The consultation is completely free."],
    // As the button read before it booked a service too, still in the chats it was sent to.
    ["Book consultation", "60 minutes at your home. The consultation is completely free."],
  ])("answers what someone came for once they choose a language: %s", async (text, answer) => {
    await writes("11:00", text);
    await presses("11:01", "menu_english", "English");
    expect(texts()).toEqual([WELCOME, answer]);
    // The language pressed again shows the menu; the same words again, what they came for.
    await presses("11:02", "menu_english", "English");
    await writes("11:03", text);
    expect(texts().slice(2)).toEqual([MENU, answer]);
  });

  it("shows the menu to someone who came for something, and then wrote something else", async () => {
    await writes("11:00", "Hi, I’d like to book a consultation.");
    await writes("11:01", "Do you come to Sector 52?");
    await presses("11:02", "menu_english", "English");
    expect(texts().at(-1)).toBe(MENU);
  });

  it("leaves a closed chat closed when a button in it is pressed", async () => {
    await writes("11:00", "Hi");
    await closes();
    await presses("12:00", "menu_english", "English");
    await presses("12:01", "menu_book", "Book a visit");
    expect(sent).toHaveLength(3);
    expect(await chat()).toMatchObject({ state: "closed", language: "en" });
  });

  it("answers someone new's photos once, as it does their words, each left waiting on Care", async () => {
    await arrives("11:00", { contentType: "image", caption: "Can you fit this?" });
    await arrives("11:00", { contentType: "image" });
    expect(texts()).toEqual([WELCOME]);
    const { results } = await env.DB.prepare(
      "SELECT text FROM chat_messages WHERE direction = 'in' ORDER BY rowid",
    ).all();
    expect(results.map((row) => row.text)).toEqual(["Sent a photo: Can you fit this?", "Sent a photo"]);
    expect(await chat()).toMatchObject({ state: "open" });
  });

  it("answers several messages sent at once, or a button pressed twice, once", async () => {
    await writes("11:00", "Hi");
    await writes("11:00", "Anyone there?");
    expect(texts()).toEqual([WELCOME]);
    await presses("11:01", "menu_english", "English");
    await presses("11:01", "menu_english", "English");
    expect(texts()).toEqual([WELCOME, MENU]);
    await writes("11:02", "Hi");
    expect(texts()).toEqual([WELCOME, MENU, MENU]);
  });

  it("answers a chat only so often a day, and files all it is sent", async () => {
    for (let minute = 0; minute <= MENU_MOST_A_DAY; minute += 1)
      await writes(`11:${String(minute).padStart(2, "0")}`, "Hello");
    expect(sent).toHaveLength(MENU_MOST_A_DAY);
    const filed = await env.DB.prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE direction = 'in'").first("n");
    expect(filed).toBe(MENU_MOST_A_DAY + 1);
    expect(await chat()).toMatchObject({ state: "open" });
    await env.DB.prepare("UPDATE chat_messages SET sent_at = '2026-12-06T06:00:00.000Z'").run();
    await writes("11:45", "Hello");
    expect(sent).toHaveLength(MENU_MOST_A_DAY + 1);
  });

  it("does nothing twice for a press reported twice", async () => {
    await writes("11:00", "Hi");
    const press = { uuid: "wamid.TALK", interactive: { button_reply: { id: "menu_talk", title: "Talk to us" } } };
    await arrives("11:01", press);
    await closes();
    const first = await chat();
    await arrives("11:30", press);
    expect(sent).toHaveLength(2);
    expect(await chat()).toEqual(first);
  });

  it.each([
    ["an object", { interactive: { button_reply: { id: "menu_english", title: "English" } } }],
    ["JSON in a string", { interactive: JSON.stringify({ button_reply: { id: "menu_english", title: "English" } }) }],
    ["the content", { content: JSON.stringify({ button_reply: { id: "menu_english", title: "English" } }) }],
    [
      "the messages list",
      {
        messages: JSON.stringify([
          {
            id: "wamid.P",
            interactive: { type: "button_reply", button_reply: { id: "menu_english", title: "English" } },
          },
        ]),
      },
    ],
    ["its words alone", { text: "English" }],
  ])("reads a press from %s", async (_where, fields) => {
    await writes("11:00", "Hi");
    await arrives("11:01", fields);
    expect(texts()).toEqual([WELCOME, MENU]);
    const press = await env.DB.prepare("SELECT text, menu FROM chat_messages WHERE menu = 'english'").first();
    expect(press).toEqual({ text: "English", menu: "english" });
  });

  it("reads a press reported by its ID alone", async () => {
    await writes("11:00", "Hi");
    await arrives("11:01", { interactive: { button_reply: { id: "menu_english" } } });
    expect(texts()).toEqual([WELCOME, MENU]);
  });

  it("keeps a message that did not go in the chat, as failed", async () => {
    refusal = "HTTP 400 no session";
    await writes("11:00", "Hi");
    const kept = await env.DB.prepare(
      "SELECT author, menu, delivery, failure FROM chat_messages WHERE direction = 'out'",
    ).first();
    expect(kept).toEqual({ author: "auto", menu: "language", delivery: "failed", failure: "HTTP 400 no session" });
  });
});

describe("who the WhatsApp menu is for", () => {
  const filed = () => env.DB.prepare("SELECT text, menu FROM chat_messages WHERE direction = 'in'").all();

  it("is nobody while it is off, as it is until ops turn it on", async () => {
    await env.DB.prepare("DELETE FROM ops_settings").run();
    await writes("11:00", "Hi");
    await turnMenu("off");
    await presses("11:01", "menu_english", "English");
    expect(sent).toEqual([]);
    expect((await filed()).results).toEqual([
      { text: "Hi", menu: null },
      { text: "English", menu: null },
    ]);
  });

  it("is someone we know who has no visit yet", async () => {
    await insertPerson("p1", MOBILE, "Arjun Mehta");
    await writes("11:00", "Hi");
    expect(texts()).toEqual([WELCOME]);
  });

  it("is never someone with a visit or a payment, whose press is words like any other", async () => {
    await insertPerson("p1", MOBILE, "Arjun Mehta");
    await env.DB.prepare("UPDATE people SET client_since = '2026-10-01T00:00:00.000Z'").run();
    await writes("11:00", "Hi");
    await presses("11:01", "menu_talk", "Talk to us");
    expect(sent).toEqual([]);
    expect((await filed()).results).toEqual([
      { text: "Hi", menu: null },
      { text: "Talk to us", menu: null },
    ]);
    expect(await chat()).toMatchObject({ state: "open", asked_for_person_at: null });
  });

  it("is never a client writing from a number Care linked to them", async () => {
    await insertPerson("p1", "+919810000002", "Arjun Mehta");
    await env.DB.prepare("UPDATE people SET client_since = '2026-10-01T00:00:00.000Z'").run();
    await turnMenu("off");
    await writes("10:59", "Hello");
    await env.DB.prepare("UPDATE conversations SET person_id = 'p1'").run();
    await turnMenu("on");
    await writes("11:00", "Hi");
    expect(sent).toEqual([]);
  });

  it("is never one of our technicians", async () => {
    await aTechnician({ mobile_e164: MOBILE });
    await writes("11:00", "Hi");
    expect(sent).toEqual([]);
  });

  it("is never someone who writes STOP", async () => {
    await writes("11:00", "STOP");
    expect(sent).toEqual([]);
  });

  it("is nobody while messaging is off, nor a number staging's allowlist leaves out", async () => {
    await writes("11:00", "Hi", { enabled: false });
    await writes("11:01", "Hi", { allowlist: ["+919810000009"] });
    expect(sent).toEqual([]);
  });
});

describe("the WhatsApp menu in the Care inbox", () => {
  const opened = async () => {
    const { id } = (await chat()) ?? { id: "" };
    return (await request(ops, `/api/conversations/${id}`)).json<{
      conversation: { priority: string | null; waiting_since: string | null };
      items: Record<string, unknown>[];
    }>();
  };
  const listed = async () =>
    (
      await (
        await request(ops, "/api/conversations?view=all")
      ).json<{ conversations: { priority: string | null; last_line: string | null }[] }>()
    ).conversations;

  it("shows what the menu sent and what they pressed, in order, and that they asked for a person", async () => {
    await writes("11:00", "Hi");
    await presses("11:01", "menu_english", "English");
    await presses("11:02", "menu_talk", "Talk to us");
    await writes("11:03", "Do you do grey hair too?");
    const { conversation, items } = await opened();
    expect(items.map(({ kind, message, button, text }) => [kind, message ?? button ?? text])).toEqual([
      ["in", "Hi"],
      ["auto", "language_buttons"],
      ["press", "english"],
      ["auto", "menu"],
      ["press", "talk"],
      ["auto", "talk_to_us"],
      ["in", "Do you do grey hair too?"],
    ]);
    expect(conversation.priority).toBe("asked_for_person");
    expect(await listed()).toMatchObject([{ priority: "asked_for_person", last_line: "Do you do grey hair too?" }]);
    await careReplies("11:10");
    expect(await listed()).toMatchObject([{ priority: null, last_line: "Hello" }]);
  });

  it("shows each of them in full, with its buttons", async () => {
    await writes("11:00", "Hi");
    await presses("11:01", "menu_english", "English");
    const { items } = await opened();
    const [, language, pressed, menu] = items;
    expect(language?.buttons).toEqual(["English", "हिंदी"]);
    expect(pressed).toMatchObject({ kind: "press", text: "English" });
    expect(menu?.buttons).toEqual(["Book a visit", "See your new look", "Talk to us"]);
    for (const ours of [language, menu]) expect(ours?.text).toEqual(expect.stringMatching(/\S/));
  });

  it("shows their words before any button as the chat's last line", async () => {
    await writes("11:00", "Hi");
    await presses("11:01", "menu_english", "English");
    await presses("11:02", "menu_book", "Book a visit");
    expect(await listed()).toMatchObject([{ last_line: "Hi", priority: null }]);
  });

  it("shows the last button pressed as the last line of a chat of buttons alone", async () => {
    await presses("11:00", "menu_talk", "Talk to us");
    expect(await listed()).toMatchObject([{ last_line: "Talk to us", priority: "asked_for_person" }]);
  });

  it("keeps nothing of what someone erased pressed, or the language they chose", async () => {
    await insertPerson("p1", MOBILE, "Arjun Mehta");
    await writes("11:00", "Hi");
    await presses("11:01", "menu_hindi", "हिंदी");
    await presses("11:02", "menu_talk", "हमसे बात करें");
    await eraseByMobile(MOBILE);
    const { results } = await env.DB.prepare(
      `SELECT m.text, m.menu, c.language, c.menu_sent, c.asked_for_person_at FROM chat_messages m
         JOIN conversations c ON c.id = m.conversation_id`,
    ).all();
    const nothing = { text: null, menu: null, language: null, menu_sent: null, asked_for_person_at: null };
    expect(results).toEqual(Array(6).fill(nothing));
    // What is left in the inbox reads as an erased client's chat does: no words, and no buttons.
    expect((await opened()).items.map(({ kind, text }) => [kind, text])).toEqual([
      ["in", null],
      ["out", null],
      ["in", null],
      ["out", null],
      ["in", null],
      ["out", null],
    ]);
  });

  it("counts a chat of buttons alone in none of Care's figures", async () => {
    const figures = async () => {
      type Figures = { replies: { chats: number }; same_day: number | null; backlog: { waiting_on_client: number } };
      const { replies, same_day, backlog } = await (await request(ops, "/api/care-numbers?days=7")).json<Figures>();
      return [replies.chats, same_day, backlog.waiting_on_client];
    };
    await presses("11:00", "menu_book", "Book a visit");
    expect(await figures()).toEqual([0, null, 0]);
    await writes("11:03", "Which areas do you cover?");
    expect((await figures())[0]).toBe(1);
  });
});
