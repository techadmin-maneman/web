// MSG91's WhatsApp webhook (src/routes/hooks/msg91.ts; docs/decisions/0197-one-inbound-port.md), with payloads shaped
// as MSG91's webhook guide documents them: an outbound report marks our message delivered and read, an inbound
// message is filed in the Care inbox, a STOP, typed or pressed as a quick reply, withdraws the sender's WhatsApp
// consents, and a wrong token, or one in the path, is refused. Every value here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { Settings } from "../../../src/config/settings.ts";
import { appFor, captureLogs, fakeDependencies, fakeQueue, LOCAL_SETTINGS, markDatabase, request } from "../helpers.ts";
import { insertPerson } from "../tryon-fixtures.ts";

const TOKEN = "an-msg91-webhook-token-of-thirty-two-chars";
const MSG91: NonNullable<Settings["messaging"]["msg91"]> = {
  authKey: "msg91-key",
  integratedNumber: "919800000000",
  webhookToken: TOKEN,
};
const MOBILE = "+919810000001";

let logs: ReturnType<typeof captureLogs>;
let queue: ReturnType<typeof fakeQueue>;

beforeEach(async () => {
  logs = captureLogs();
  queue = fakeQueue();
  await markDatabase();
  await insertPerson("p1", MOBILE);
  await env.DB.prepare(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_id, state, provider_message_id, sent_at)
     VALUES ('m1', '2026-09-22T04:00:00Z', 'p1', 'visit_reminder', 'a1', 'sent', 'msg91-req-1', '2026-09-22T04:00:01Z')`,
  ).run();
});

function post(body: unknown, token = TOKEN, msg91: Settings["messaging"]["msg91"] = MSG91) {
  return request(
    appFor("local", fakeDependencies(), { messaging: { ...LOCAL_SETTINGS.messaging, msg91 } }),
    "/api/hooks/msg91",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    },
    { MESSAGE_QUEUE: queue },
  );
}

/** An outbound report as MSG91 posts it. */
const report = (eventName: string) => ({
  crqid: "",
  companyId: "12345",
  customerNumber: "919810000001",
  requestId: "msg91-req-1",
  eventName,
  uuid: "wamid.HBgM",
  integratedNumber: "919800000000",
  direction: "1",
  templateName: "visit_reminder_v1",
  ts: "2026-09-22T09:30:05+05:30",
});

/** An inbound message as MSG91 posts it: its words in `text`, or in the stringified fields given. */
const inbound = (fields: object) => ({
  companyId: "12345",
  customerNumber: "919810000001",
  customerName: "Arjun",
  eventName: "",
  uuid: "wamid.INBOUND",
  integratedNumber: "919800000000",
  direction: "0",
  contentType: "text",
  ts: "2026-09-22T09:31:00+05:30",
  ...fields,
});

const delivery = () =>
  env.DB.prepare("SELECT delivered_at, read_at FROM outbound_messages WHERE id = 'm1'").first<{
    delivered_at: string | null;
    read_at: string | null;
  }>();

describe("POST /api/hooks/msg91", () => {
  it("marks our message delivered, then read, from MSG91's reports, by the request it was sent under", async () => {
    expect((await post(report("delivered"))).status).toBe(204);
    expect(await delivery()).toMatchObject({ delivered_at: expect.any(String) as string, read_at: null });
    await post([report("read"), report("failed")]);
    expect((await delivery())?.read_at).not.toBeNull();
  });

  it("files a message to our number in the client's thread", async () => {
    await post(inbound({ text: "Can my visit move to the evening?" }));
    const thread = await env.DB.prepare(
      "SELECT c.person_id, m.text FROM conversations c JOIN chat_messages m ON m.conversation_id = c.id",
    ).first();
    expect(thread).toEqual({ person_id: "p1", text: "Can my visit move to the evening?" });
  });

  it("reads the words from the stringified content, or the messages list", async () => {
    await post(inbound({ content: JSON.stringify({ text: "From content" }) }));
    await post(
      inbound({ uuid: "wamid.TWO", messages: JSON.stringify([{ id: "wamid.TWO", text: { body: "From messages" } }]) }),
    );
    const { results } = await env.DB.prepare("SELECT text FROM chat_messages ORDER BY sent_at, text").all();
    expect(results.map((row) => row.text)).toEqual(["From content", "From messages"]);
  });

  it("stops our messages on a STOP pressed as a quick reply, and answers once", async () => {
    await env.DB.prepare(
      `INSERT INTO consents (id, person_id, purpose, notice_version, granted, created_at, source)
       VALUES ('c1', 'p1', 'whatsapp_visits', 'v1', 1, '2026-09-01T00:00:00Z', 'app_profile')`,
    ).run();
    await post(inbound({ contentType: "button", button: JSON.stringify({ payload: "Stop", text: "Stop" }) }));
    const latest = await env.DB.prepare(
      "SELECT granted, source FROM consents WHERE purpose = 'whatsapp_visits' ORDER BY created_at DESC LIMIT 1",
    ).first();
    expect(latest).toEqual({ granted: 0, source: "whatsapp_stop" });
    expect(queue.sent).toHaveLength(1);
  });

  it("files a photo, a voice note or another file as a line that says it came, with its caption", async () => {
    const whatsapps = (type: string, file: object) => JSON.stringify([{ id: `wamid.${type}`, type, [type]: file }]);
    const file = { url: "https://example.test/private", caption: "" };
    await post([
      inbound({ ...file, uuid: "1", contentType: "image", text: "" }),
      inbound({ ...file, uuid: "2", contentType: "image", caption: "It lifts here" }),
      inbound({ uuid: "3", contentType: "image", content: JSON.stringify({ caption: "And here" }) }),
      inbound({ uuid: "4", contentType: undefined, messages: whatsapps("image", { caption: "And at the back" }) }),
      inbound({ uuid: "5", contentType: "image", text: "Its words in text" }),
      inbound({ uuid: "11", contentType: "image", content: JSON.stringify({ text: "", caption: "No words in text" }) }),
      inbound({ uuid: "6", messages: whatsapps("audio", {}) }),
      inbound({ uuid: "7", contentType: "video" }),
      inbound({ uuid: "8", contentType: "document", filename: "private.pdf" }),
      inbound({ uuid: "9", contentType: "location", latitude: "28.4", longitude: "77.0" }),
      inbound({ uuid: "10", contentType: "contacts" }),
    ]);
    const { results } = await env.DB.prepare("SELECT text FROM chat_messages ORDER BY rowid").all();
    expect(results.map((row) => row.text)).toEqual([
      "Sent a photo",
      "Sent a photo: It lifts here",
      "Sent a photo: And here",
      "Sent a photo: And at the back",
      "Sent a photo: Its words in text",
      "Sent a photo: No words in text",
      "Sent a voice note",
      "Sent a video",
      "Sent a document",
      "Sent a location",
      "Sent a contact",
    ]);
    expect(await env.DB.prepare("SELECT state FROM conversations").first("state")).toBe("open");
    expect(JSON.stringify(logs.lines())).not.toContain("private");
  });

  it.each([
    { caption: "STOP" },
    { content: JSON.stringify({ text: "", caption: "STOP" }) },
    { text: "IMG_0001.jpg", caption: "STOP" },
  ])("stops our messages on a photo whose caption is STOP: %j", async (fields) => {
    await env.DB.prepare(
      `INSERT INTO consents (id, person_id, purpose, notice_version, granted, created_at, source)
       VALUES ('c1', 'p1', 'whatsapp_visits', 'v1', 1, '2026-09-01T00:00:00Z', 'app_profile')`,
    ).run();
    await post(inbound({ contentType: "image", ...fields }));
    expect(
      await env.DB.prepare(
        "SELECT granted FROM consents WHERE purpose = 'whatsapp_visits' ORDER BY created_at DESC LIMIT 1",
      ).first("granted"),
    ).toBe(0);
  });

  it("files nothing for a reaction to a message of ours, and logs it by its fields' names alone", async () => {
    await post(inbound({ contentType: "reaction", reaction: "👍", content: JSON.stringify({ url: "private" }) }));
    const unread = logs.lines().find(({ event }) => event === "msg91_message_unread");
    expect(unread?.fields).toEqual(expect.arrayContaining(["contentType", "customerNumber", "content"]));
    expect(JSON.stringify(logs.lines())).not.toMatch(/9810000001|private/);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM chat_messages").first("n")).toBe(0);
  });

  it("refuses a wrong token, and answers 404 until a token is set", async () => {
    expect((await post(report("delivered"), "a-wrong-token-of-thirty-two-characters")).status).toBe(401);
    expect((await post(report("delivered"), TOKEN, { ...MSG91, webhookToken: null })).status).toBe(404);
    expect((await post(report("delivered"), TOKEN, null)).status).toBe(404);
    expect((await delivery())?.delivered_at).toBeNull();
  });

  // A token in the path sits in every proxy log on the way.
  it("takes the token only as an Authorization header, never in the path", async () => {
    const app = appFor("local", fakeDependencies(), { messaging: { ...LOCAL_SETTINGS.messaging, msg91: MSG91 } });
    const send = (path: string) =>
      request(app, path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(report("delivered")),
      });
    expect((await send(`/api/hooks/msg91/${TOKEN}`)).status).toBe(404);
    expect((await send("/api/hooks/msg91")).status).toBe(401);
    expect((await delivery())?.delivered_at).toBeNull();
    expect(JSON.stringify(logs.lines())).not.toContain(TOKEN);
  });

  it("logs no number, no words and no token", async () => {
    await post(inbound({ text: "My number is 9810000001" }));
    const written = JSON.stringify(logs.lines());
    expect(written).toContain("msg91_inbound");
    for (const secret of ["9810000001", "My number", TOKEN]) expect(written).not.toContain(secret);
  });
});

// Staging has no number of its own (src/http/staging-hand-off.ts).
describe("a test phone's messages, in production", () => {
  const STAGING_TOKEN = "staging's-webhook-token-of-thirty-two-chars";
  const handing = { ...MSG91, staging: { numbers: [MOBILE], token: STAGING_TOKEN } };
  let handed: { url: string; token: string | null; events: { eventName?: string; text?: string }[] }[];
  let staging: () => Promise<Response>;

  beforeEach(() => {
    handed = [];
    staging = () => Promise.resolve(new Response(null, { status: 204 }));
  });

  const deliver = (body: unknown, msg91: Settings["messaging"]["msg91"] = handing) =>
    request(
      appFor("local", fakeDependencies(), { messaging: { ...LOCAL_SETTINGS.messaging, msg91 } }),
      "/api/hooks/msg91",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
        body: JSON.stringify(body),
      },
      {
        MESSAGE_QUEUE: queue,
        STAGING_API: {
          fetch: async (...asked: ConstructorParameters<typeof Request>) => {
            const sent = new Request(...asked);
            handed.push({ url: sent.url, token: sent.headers.get("Authorization"), events: await sent.json() });
            return staging();
          },
          connect: () => {
            throw new Error("the hook only fetches");
          },
        },
      },
    );
  const chats = () => env.DB.prepare("SELECT text FROM chat_messages").all();

  it("go to staging's hook, with staging's token, and are kept nowhere here", async () => {
    expect((await deliver(inbound({ text: "Hi" }))).status).toBe(204);
    expect(handed).toEqual([
      {
        url: "https://staging.maneman.in/api/hooks/msg91",
        token: `Bearer ${STAGING_TOKEN}`,
        events: [expect.objectContaining({ text: "Hi", customerNumber: "919810000001" })],
      },
    ]);
    expect((await chats()).results).toEqual([]);
  });

  it("leave everyone else's here, posted with them or not", async () => {
    await deliver([
      inbound({ text: "Hi" }),
      inbound({ customerNumber: "919810000002", uuid: "wamid.OTHER", text: "Hello" }),
    ]);
    expect(handed.map(({ events }) => events.map(({ text }) => text))).toEqual([["Hi"]]);
    expect((await chats()).results).toEqual([{ text: "Hello" }]);
    await deliver(inbound({ customerNumber: "919810000002", uuid: "wamid.THREE", text: "Anyone?" }));
    expect(handed).toHaveLength(1);
  });

  it("share a report on a message sent to one, which either may have sent, without the message's words", async () => {
    await deliver({ ...report("delivered"), content: JSON.stringify({ text: "482913 is your Mane Man code" }) });
    expect(handed.map(({ events }) => events[0]?.eventName)).toEqual(["delivered"]);
    expect(JSON.stringify(handed)).not.toContain("482913");
    expect((await delivery())?.delivered_at).not.toBeNull();
  });

  it("are read by nobody where MSG91 does not say who sent one", async () => {
    const { direction: _direction, ...event } = inbound({ text: "482913 is your Mane Man code" });
    await deliver(event);
    expect(handed).toHaveLength(1);
    expect(JSON.stringify(handed)).not.toContain("482913");
    expect((await chats()).results).toEqual([]);
  });

  it("are answered as taken though staging is down, and stay here where no phones are named", async () => {
    staging = () => Promise.reject(new Error("down"));
    expect((await deliver(inbound({ text: "Hi" }))).status).toBe(204);
    await deliver(inbound({ text: "Hi", uuid: "wamid.HERE" }), MSG91);
    expect(handed).toHaveLength(1);
    expect((await chats()).results).toEqual([{ text: "Hi" }]);
    expect(JSON.stringify(logs.lines())).not.toContain(STAGING_TOKEN);
  });
});
