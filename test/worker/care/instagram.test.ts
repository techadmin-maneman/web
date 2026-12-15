// Instagram's messages in Care's chats (docs/decisions/0414-instagram-in-the-inbox.md): Meta's answers read in the shapes
// its Conversations API gives; what came filed once, from the day our account was linked; an answer sent there, and one
// given in Instagram's own app; and the account linked to a client, or saved as someone new. Every account, name, number
// and word is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { INSTAGRAM } from "../../../src/config/instagram.ts";
import { linkAccount } from "../../../src/domain/care/instagram-client.ts";
import { dropExpired, dropStrangersArchives } from "../../../src/domain/privacy/retention.ts";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../../../src/lib/durations.ts";
import { createLogger } from "../../../src/log.ts";
import { createInstagram, type InstagramProvider } from "../../../src/providers/instagram.ts";
import { captureLogs, eraseByMobile, json, markDatabase, NOW, request } from "../helpers.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import {
  ago,
  chatId,
  chatOf,
  copied,
  instagram,
  linkedAgo,
  message,
  ops,
  posted,
  RAHUL,
  said,
  take,
  thread,
  type Thread,
} from "./instagram-fixtures.ts";

beforeEach(async () => {
  captureLogs();
  copied.length = 0;
  await markDatabase();
});

describe("what Meta gives", () => {
  const US = { id: INSTAGRAM.accountId, username: "our.account" };
  const THEM = { id: RAHUL, username: "rahul.verma" };
  const at = "2026-12-14T07:04:11+0000";
  const told = (over: object, from: object = THEM) => ({ id: "m1", created_time: at, from, message: "", ...over });
  const answer = (messages: readonly object[], paging: object = {}) => ({
    data: [
      {
        ...{ id: "t1", updated_time: at, participants: { data: [US, THEM] } },
        messages: { data: messages, paging: { next: "https://graph.facebook.com/x?access_token=secret" } },
      },
    ],
    paging,
  });
  const reading = async (body: unknown, status = 200) => {
    const asked: { url: string; headers: Headers }[] = [];
    const fetch = (url: string, init: RequestInit) => {
      asked.push({ url, headers: new Headers(init.headers) });
      return Promise.resolve(json(body, status));
    };
    const deps = { fetch: fetch as unknown as typeof globalThis.fetch, log: createLogger() };
    return { read: await createInstagram("page-token", deps).chats(null), asked };
  };

  it("is read by the account it is with, the oldest first, our own answers told apart", async () => {
    const { read, asked } = await reading(
      answer([
        told({ id: "m2", message: "Yes" }, US),
        told({ message: " Can I swim with it? ", created_time: "2026-12-14T07:00:00+0000" }),
      ]),
    );
    expect(read).toEqual({
      ok: true,
      after: null,
      unread: 0,
      chats: [
        {
          accountId: RAHUL,
          name: "rahul.verma",
          movedAt: new Date("2026-12-14T07:04:11Z"),
          unread: 0,
          messages: [
            {
              id: "m1",
              at: new Date("2026-12-14T07:00:00Z"),
              ours: false,
              text: "Can I swim with it?",
              photoUrl: null,
            },
            { id: "m2", at: new Date("2026-12-14T07:04:11Z"), ours: true, text: "Yes", photoUrl: null },
          ],
        },
      ],
    });
    // The token is in a header, never in the address a proxy logs.
    expect(asked[0]?.url).not.toContain("page-token");
    expect(asked[0]?.headers.get("Authorization")).toBe("Bearer page-token");
  });

  it("keeps two messages of one second in the order they were sent, which Meta gives the last of first", async () => {
    const { read } = await reading(
      answer([told({ id: "b", message: "This one" }), told({ id: "a", message: "", shares: { data: [{}] } })]),
    );
    const messages = read.ok ? (read.chats[0]?.messages ?? []) : [];
    expect(messages.map(({ text }) => text)).toEqual(["Shared a post", "This one"]);
  });

  it("says what came where there are no words, or beside them, and leaves out one with nothing in it", async () => {
    const image = { data: [{ image_data: { url: "https://lookaside.fbsbx.com/1" } }] };
    const { read } = await reading(
      answer(
        [
          told({ id: "a", attachments: image }),
          told({ id: "b", attachments: image, message: "Like this?" }),
          told({ id: "c", attachments: { data: [{ video_data: {} }] } }),
          told({ id: "d", attachments: { data: [{ mime_type: "audio/mp4" }] } }),
          told({ id: "e", shares: { data: [{ link: "https://example.com" }] } }),
          told({ id: "f", story: { reply_to: { id: "s" } }, message: "Love it" }),
          told({ id: "g", story: { mention: { id: "s" } } }),
          told({ id: "h", is_unsupported: true }),
          told({ id: "i" }),
        ].reverse(),
      ),
    );
    const messages = read.ok ? (read.chats[0]?.messages ?? []) : [];
    expect(messages.map(({ text }) => text)).toEqual([
      ...["Sent a photo", "Sent a photo: Like this?", "Sent a video", "Sent a voice note", "Shared a post"],
      ...["Answered our story: Love it", "Mentioned us in their story", "Sent something only Instagram can show"],
    ]);
    expect(messages[0]?.photoUrl).toBe("https://lookaside.fbsbx.com/1");
  });

  it("keeps the words beside a photograph with nowhere to read it, and says how many came where more than one did", async () => {
    const at = (n: number) => ({ image_data: { url: `https://lookaside.fbsbx.com/${String(n)}` } });
    const { read } = await reading(
      answer([
        told({ id: "b", message: "Both sides", attachments: { data: [{ mime_type: "x" }, at(1), at(2), at(3)] } }),
        told({ id: "a", message: "Like this?", attachments: { data: [{ image_data: { url: "" } }] } }),
      ]),
    );
    const messages = read.ok ? (read.chats[0]?.messages ?? []) : [];
    expect(messages.map(({ text, photoUrl }) => [text, photoUrl])).toEqual([
      ["Sent a photo: Like this?", null],
      ["Sent 3 photos: Both sides", "https://lookaside.fbsbx.com/1"],
    ]);
  });

  it("counts what it cannot read, a chat or a message, and gives the rest", async () => {
    const body = answer([told({ id: "a", message: "Hello" }), { id: "b", created_time: "yesterday" }]);
    const { read } = await reading({ ...body, data: [...body.data, { id: "t2" }] });
    expect(read).toMatchObject({ ok: true, unread: 1, chats: [{ unread: 1, messages: [{ id: "a" }] }] });
  });

  it("keeps where a photograph is only at Meta's own addresses", async () => {
    const kept = async (url: string) => {
      const { read } = await reading(answer([told({ attachments: { data: [{ image_data: { url } }] } })]));
      return read.ok ? read.chats[0]?.messages[0]?.photoUrl : undefined;
    };
    expect(await kept("https://scontent.cdninstagram.com/v/1.jpg")).toBe("https://scontent.cdninstagram.com/v/1.jpg");
    for (const elsewhere of [
      "http://lookaside.fbsbx.com/1",
      "https://fbsbx.com.example.org/1",
      "https://example.org/1",
    ])
      expect([elsewhere, await kept(elsewhere)]).toEqual([elsewhere, null]);
  });

  it("gives the next page by its cursor, and a refusal in Meta’s words without the token", async () => {
    const cursors = { cursors: { after: "QQ" }, next: "https://graph.facebook.com/next" };
    expect((await reading(answer([], cursors))).read).toMatchObject({ ok: true, after: "QQ" });
    const refused = await reading({ error: { message: "Error validating page-token", code: 190 } }, 401);
    expect(refused.read).toEqual({ ok: false, detail: "401 190 Error validating [token]" });
  });
});

describe("what came on Instagram", () => {
  it("is filed once, from the day our account was linked, under their account’s name", async () => {
    const { provider } = instagram([[chatOf([message("m1", 30), message("m2", 5, { text: "Hello?" })])]]);
    // The first read links the account: nothing sent before it is ever taken.
    expect(await take(provider)).toEqual({ state: "read", filed: 0 });
    await env.DB.prepare("UPDATE instagram_reads SET linked_at = ?1, read_at = ?2")
      .bind(ago(8).toISOString(), ago(1).toISOString())
      .run();
    expect(await take(provider)).toMatchObject({ filed: 1 });
    expect(await take(provider)).toMatchObject({ filed: 0 });
    expect(await said()).toEqual(["in: Hello?"]);
    expect((await thread()).conversation).toMatchObject({
      ...{ person: null, instagram: "rahul.verma", state: "open", waiting_since: ago(5).toISOString() },
    });
  });

  it("waits on us until we answer there, in the console or in Instagram’s own app", async () => {
    await linkedAgo(60);
    const theirs = message("m1", 9);
    await take(instagram([[chatOf([theirs])]]).provider);
    expect((await thread()).conversation.waiting_since).not.toBeNull();
    // One just given may be the console's own, still on its way into the chat: it is taken a little later.
    const ours = message("m2", 1, { ours: true, text: "Yes, you can" });
    const { provider } = instagram([[chatOf([theirs, ours])]]);
    expect(await take(provider)).toMatchObject({ filed: 0 });
    expect(await take(provider, { now: new Date(NOW.getTime() + 2 * MINUTE_MS) })).toMatchObject({ filed: 1 });
    expect((await thread()).conversation).toMatchObject({ state: "waiting", waiting_since: null });
    expect((await thread()).items.at(-1)).toMatchObject({ kind: "out", author: "instagram", text: "Yes, you can" });
  });

  it("opens no chat for a message of ours alone", async () => {
    await linkedAgo(60);
    expect(await take(instagram([[chatOf([message("m1", 5, { ours: true })])]]).provider)).toMatchObject({ filed: 0 });
    expect(await chatId()).toBe("");
  });

  it("holds up no message for one that cannot be filed, which the next run takes", async () => {
    await linkedAgo(60);
    await env.DB.prepare(
      `CREATE TRIGGER one_refused BEFORE INSERT ON chat_messages WHEN NEW.provider_message_id = 'm1'
       BEGIN SELECT RAISE(ABORT, 'refused'); END`,
    ).run();
    const chats = [chatOf([message("m1", 5), message("m2", 4, { text: "And the cost?" })])];
    await expect(take(instagram([chats]).provider)).rejects.toThrow("1 of Instagram's messages could not be filed");
    expect(await said()).toEqual(["in: And the cost?"]);
    await env.DB.prepare("DROP TRIGGER one_refused").run();
    expect(await take(instagram([chats]).provider)).toMatchObject({ state: "read", filed: 1 });
    expect(await said()).toEqual(["in: Can I swim with it?", "in: And the cost?"]);
  });

  it("copies a photograph they sent as a WhatsApp one is", async () => {
    await linkedAgo(60);
    const photo = message("m1", 5, { text: "Sent a photo", photoUrl: "https://lookaside.fbsbx.com/1" });
    await take(instagram([[chatOf([photo])]]).provider);
    const [row] = (await env.DB.prepare("SELECT id, state, source_url FROM chat_photos").all<{ id: string }>()).results;
    expect(row).toMatchObject({ state: "coming", source_url: "https://lookaside.fbsbx.com/1" });
    expect(copied).toEqual([row?.id]);
  });

  it("is the test accounts’ alone where they are named, and nobody’s where Instagram does not answer", async () => {
    await linkedAgo(60);
    const { provider } = instagram([[chatOf([message("m1", 5)])]]);
    expect(await take(provider, { accounts: ["somebody.else"] })).toMatchObject({ filed: 0 });
    const down: InstagramProvider = { ...provider, chats: () => Promise.resolve({ ok: false, detail: "500" }) };
    expect(await take(down)).toEqual({ state: "refused", detail: "500" });
    // Nothing was read, so the next read goes back to where the last one ended.
    expect(await env.DB.prepare("SELECT read_at FROM instagram_reads").first("read_at")).toBe(NOW.toISOString());
  });

  it("is found by their account’s name, and names its task", async () => {
    await linkedAgo(60 * 24);
    await take(instagram([[chatOf([message("m1", 8)])]]).provider);
    const found = async (search: string) =>
      (await (await request(ops(), `/api/conversations?view=all&search=${search}`)).json<{ conversations: object[] }>())
        .conversations.length;
    expect([await found("Rahul.V"), await found("somebody"), await found("901000")]).toEqual([1, 0, 0]);
  });
});

describe("an answer on Instagram", () => {
  const reply = async (body: object, provider: InstagramProvider | null, now = NOW) =>
    posted(`/api/conversations/${await chatId()}/replies`, body, ops(provider, now));

  beforeEach(async () => {
    await linkedAgo(60);
    await take(instagram([[chatOf([message("m1", 5)])]]).provider);
  });

  it("goes to their account, stands in the chat, and is not filed again as it is read back", async () => {
    const { provider, sent } = instagram([]);
    const answered = await reply({ text: "Yes, you can" }, provider);
    expect(answered.status).toBe(200);
    expect(sent).toEqual([{ to: RAHUL, text: "Yes, you can" }]);
    const back = message("ours-1", 4, { ours: true, text: "Yes, you can" });
    expect(await take(instagram([[chatOf([message("m1", 5), back])]]).provider)).toMatchObject({ filed: 0 });
    expect(await said()).toEqual(["in: Can I swim with it?", "out: Yes, you can"]);
  });

  it("is refused a day after they wrote, past Instagram’s length, with a photograph, or with no account linked", async () => {
    const { provider, sent } = instagram([]);
    const refusal = async (answer: Response) => [
      answer.status,
      (await answer.json<{ error: { code: string; fields?: string[] } }>()).error.fields ?? [],
    ];
    const dayOn = new Date(NOW.getTime() + 24 * HOUR_MS);
    expect((await reply({ text: "Hello" }, provider, dayOn)).status).toBe(409);
    // Three bytes to a Hindi letter.
    expect(await refusal(await reply({ text: "अ".repeat(334) }, provider))).toEqual([400, ["text"]]);
    expect((await reply({ text: "अ".repeat(333) }, provider)).status).toBe(200);
    expect((await reply({ text: "", photo_id: crypto.randomUUID() }, provider)).status).toBe(503);
    expect((await reply({ text: "Hello" }, null)).status).toBe(503);
    expect(sent).toHaveLength(1);
  });
});

describe("the account of nobody we know", () => {
  const MOBILE = "+919810000001";
  const client = async (body: object) => posted(`/api/conversations/${await chatId()}/client`, body);
  const row = (sql: string) => env.DB.prepare(sql).first();

  beforeEach(async () => {
    await linkedAgo(60);
    await take(instagram([[chatOf([message("m1", 5)])]]).provider);
  });

  it("is linked to a client once, audited, and their chat keeps no message we sent on WhatsApp", async () => {
    await insertPerson("11111111-1111-4111-8111-111111111111", MOBILE);
    const person = "11111111-1111-4111-8111-111111111111";
    await env.DB.prepare(
      `INSERT INTO outbound_messages (id, person_id, kind, subject_id, state, queued_at, sent_at, created_at, text)
       VALUES ('o1', ?1, 'visit_reminder', 'v1', 'sent', ?2, ?2, ?2, 'Your visit is tomorrow')`,
    )
      .bind(person, NOW.toISOString())
      .run();
    const linked = await client({ person_id: person });
    expect(linked.status).toBe(200);
    expect((await linked.json<Thread>()).conversation.person?.id).toBe(person);
    expect(await said()).toEqual(["in: Can I swim with it?"]);
    expect(await row("SELECT action, detail FROM audit_log WHERE action LIKE 'chat.%'")).toEqual({
      action: "chat.link",
      detail: JSON.stringify({ person }),
    });
    expect((await client({ person_id: person })).status).toBe(409);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM leads").first("n")).toBe(0);
  });

  it("is taken off a client it was linked to by mistake, audited, and linked to the right one", async () => {
    const [wrong, right] = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"] as const;
    await insertPerson(wrong, MOBILE);
    await insertPerson(right, "+919810000002");
    const unlink = async (person: string) =>
      posted(`/api/conversations/${await chatId()}/client/unlink`, { person_id: person });
    // Nobody's yet, then someone else's than the caller read.
    expect((await unlink(wrong)).status).toBe(409);
    await client({ person_id: wrong });
    expect((await unlink(right)).status).toBe(409);
    const taken = await unlink(wrong);
    expect(taken.status).toBe(200);
    expect((await taken.json<Thread>()).conversation).toMatchObject({ person: null, instagram: "rahul.verma" });
    expect(await row("SELECT action, detail FROM audit_log WHERE action = 'chat.unlink'")).toEqual({
      action: "chat.unlink",
      detail: JSON.stringify({ person: wrong }),
    });
    expect((await unlink(wrong)).status).toBe(409);
    expect((await client({ person_id: right })).status).toBe(200);
    expect(await env.DB.prepare("SELECT person_id FROM conversations").first("person_id")).toBe(right);
    expect((await posted(`/api/conversations/${right}/client/unlink`, { person_id: right })).status).toBe(404);
  });

  it("is saved as someone new, a lead from Instagram since they first wrote, and what they said of us kept", async () => {
    const saved = await client({ name: "Rahul Verma", mobile: "98100 00001", heard_from: "friend" });
    expect(await saved.json()).toMatchObject({
      number_known: false,
      conversation: { person: { name: "Rahul Verma" } },
    });
    // A number only told is nobody's proof, so a name given with it proved takes this one's place.
    expect(await row("SELECT mobile_e164, created_at, contactable, name_unproved FROM people")).toMatchObject({
      ...{ mobile_e164: MOBILE, created_at: ago(5).toISOString(), contactable: 0, name_unproved: 1 },
    });
    expect(await row("SELECT source, created_at FROM leads")).toEqual({
      source: "instagram",
      created_at: ago(5).toISOString(),
    });
    expect(await row("SELECT via FROM touches")).toEqual({ via: "instagram" });
    expect(await row("SELECT attributed_channel, heard_from FROM person_attribution")).toEqual({
      ...{ attributed_channel: "organic_social", heard_from: "friend" },
    });
  });

  it("is in a lead’s log as written and answered on Instagram", async () => {
    await client({ name: "Rahul Verma", mobile: "9810000001" });
    const id = await env.DB.prepare("SELECT id FROM people").first<string>("id");
    const ours = message("m2", 3, { ours: true, text: "Yes, you can" });
    await take(instagram([[chatOf([message("m1", 5), ours])]]).provider);
    const { log } = await (
      await request(ops(), `/api/leads/${id ?? ""}`)
    ).json<{
      log: { kind: string; by: string | null; wrote_on: string | null; source: string | null }[];
    }>();
    expect(log.map(({ kind, by, wrote_on: on, source }) => [kind, by, on, source])).toEqual([
      ["replied", "instagram", "instagram", null],
      ["wrote", null, "instagram", null],
      ["reached_us", null, null, "instagram"],
    ]);
  });

  it("is one person's, and one lead, where two save it at once, under two numbers or the same", async () => {
    const saves = (mobile: string) => client({ name: "Rahul Verma", mobile });
    const answers = await Promise.all([saves("9810000001"), saves("9810000002"), saves("9810000001")]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409, 409]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM people").first("n")).toBe(1);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM leads").first("n")).toBe(1);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE 'chat.%'").first("n")).toBe(1);
  });

  it("opens a lead lost again, as the account they wrote from is linked to them and each time they write", async () => {
    await insertPerson("p1", MOBILE);
    const lose = (minutes: number) =>
      env.DB.prepare(
        `INSERT INTO person_attribution (person_id, lost_reason, lost_at, updated_at) VALUES ('p1', 'price', ?1, ?1)
         ON CONFLICT (person_id) DO UPDATE SET lost_reason = 'price', lost_at = excluded.lost_at`,
      )
        .bind(ago(minutes).toISOString())
        .run();
    const lost = () => env.DB.prepare("SELECT lost_reason FROM person_attribution").first<string | null>("lost_reason");
    await lose(4);
    await client({ name: "Somebody", mobile: "9810000001" });
    // Lost after the last they wrote, they stay so until they write again.
    expect(await lost()).toBe("price");
    const ours = message("m2", 3, { ours: true, text: "Are you still there?" });
    await take(instagram([[chatOf([message("m1", 5), ours])]]).provider);
    expect(await lost()).toBe("price");
    await take(instagram([[chatOf([message("m1", 5), ours, message("m3", 1)])]]).provider);
    expect(await lost()).toBeNull();
    await env.DB.prepare("UPDATE conversations SET person_id = NULL").run();
    await lose(2);
    await client({ name: "Somebody", mobile: "9810000001" });
    expect(await lost()).toBeNull();
  });

  it("is linked to whoever has the number given, and nobody is made twice", async () => {
    await insertPerson("p1", MOBILE);
    // Told by the answer, as the name given can be theirs too.
    const saved = await client({ name: "Somebody", mobile: "9810000001" });
    expect(await saved.json()).toMatchObject({ number_known: true, conversation: { person: { id: "p1" } } });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM people").first("n")).toBe(1);
    expect(await row("SELECT person_id FROM conversations WHERE person_id IS NOT NULL")).toEqual({ person_id: "p1" });
  });

  it("is linked to nobody erased since they were found, and the chat keeps its name and words", async () => {
    await insertPerson("11111111-1111-4111-8111-111111111111", MOBILE);
    // Erased between the read that found them and the write.
    const late = new Proxy(env.DB, {
      get: (db, key) => {
        if (key === "batch")
          return async (statements: D1PreparedStatement[]) => {
            await db.prepare("UPDATE people SET erased_at = ?1").bind(NOW.toISOString()).run();
            return db.batch(statements);
          };
        const held: unknown = Reflect.get(db, key);
        return typeof held === "function" ? (held.bind(db) as unknown) : held;
      },
    });
    const change = { conversationId: await chatId(), actor: { kind: "staff", id: "asha@maneman.test" } as const };
    const linked = linkAccount(late, { ...change, requestId: "r", now: NOW }, "11111111-1111-4111-8111-111111111111");
    expect(await linked).toBe("not_found");
    expect(await row("SELECT person_id, instagram_name FROM conversations")).toEqual({
      ...{ person_id: null, instagram_name: "rahul.verma" },
    });
  });

  it.each([
    ["with its archive file", "archive/chats/x.json"],
    ["where it had none", null],
  ])("is kept a year from when it was unlinked, a matter sent from it or not, then goes %s", async (_, archive) => {
    const person = "11111111-1111-4111-8111-111111111111";
    await insertPerson(person, MOBILE);
    await client({ person_id: person });
    const id = await chatId();
    const longAgo = "2025-08-01T06:30:00.000Z";
    await env.DB.batch([
      env.DB.prepare("UPDATE conversations SET state = 'closed', last_message_at = ?1, archive_key = ?2").bind(
        longAgo,
        archive,
      ),
      env.DB.prepare(
        `INSERT INTO city_matters (id, person_id, conversation_id, city, note, raised_by, raised_at)
         VALUES ('cm', ?1, ?2, 'Gurgaon', 'Call them', 'asha@maneman.test', ?3)`,
      ).bind(person, id, longAgo),
    ]);
    if (archive !== null) await env.BACKUPS.put(archive, "[]");
    await posted(`/api/conversations/${id}/client/unlink`, { person_id: person });
    const letGo = async (now: Date) => {
      await dropStrangersArchives(env.DB, env.BACKUPS, now);
      await dropExpired(env.DB, now);
      return [await chatId(), (await env.BACKUPS.head("archive/chats/x.json")) !== null];
    };
    expect(await letGo(new Date(NOW.getTime() + 300 * DAY_MS))).toEqual([id, archive !== null]);
    // Never the row before its file, which nothing would name then.
    await dropExpired(env.DB, new Date(NOW.getTime() + 370 * DAY_MS));
    expect(await chatId()).toBe(archive === null ? "" : id);
    expect(await letGo(new Date(NOW.getTime() + 370 * DAY_MS))).toEqual(["", false]);
    // The matter is the client's still.
    expect(await row("SELECT person_id, conversation_id FROM city_matters")).toEqual({
      ...{ person_id: person, conversation_id: null },
    });
  });

  it("is refused for a chat on WhatsApp, for nobody we have, and for no number", async () => {
    expect((await client({ person_id: crypto.randomUUID() })).status).toBe(404);
    expect((await client({ name: "Rahul", mobile: "12345" })).status).toBe(400);
    await env.DB.prepare("UPDATE conversations SET mobile_e164 = '+919810000009', instagram_name = NULL").run();
    const id = await env.DB.prepare("SELECT id FROM conversations").first<string>("id");
    expect(
      (await posted(`/api/conversations/${id ?? ""}/client`, { name: "Rahul", mobile: "9810000001" })).status,
    ).toBe(404);
  });

  it("goes with its client: the name and the words, and a message after that is nobody’s again", async () => {
    await client({ name: "Rahul Verma", mobile: "9810000001" });
    await eraseByMobile(MOBILE);
    expect(await chatId()).toBe("");
    expect(await row("SELECT instagram_name, state FROM conversations")).toEqual({
      instagram_name: null,
      state: "closed",
    });
    expect(await row("SELECT text FROM chat_messages")).toEqual({ text: null });
    const chats = [chatOf([message("m1", 5), message("m2", 1, { text: "Still there?" })])];
    expect(await take(instagram([chats]).provider)).toMatchObject({ filed: 1 });
    expect(await said()).toEqual(["in: Still there?"]);
    expect((await thread()).conversation.person).toBeNull();
  });
});
