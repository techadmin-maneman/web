// The photographs in a Care chat (src/domain/care/chat-photos.ts; docs/decisions/0410-photos-in-the-chat.md): a
// client's copied from WhatsApp's provider as it comes, or by the cron where that failed; one sent with a reply, read by
// WhatsApp behind a signed link; each one staff open logged; and all of them gone with their client or their chat.
// Every name, number and picture here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { Settings } from "../../../src/config/settings.ts";
import { copyDuePhotos, deleteLeftPhotos, keepForReply, photoComes } from "../../../src/domain/care/chat-photos.ts";
import { deleteErasedFiles } from "../../../src/domain/privacy/erasure-files.ts";
import { createLogger } from "../../../src/log.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { indiaDate } from "../../../src/lib/india-time.ts";
import { CHAT_PHOTO_UPLOADS_DAILY } from "../../../src/policy/storage-share.ts";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../../../src/lib/durations.ts";
import type { MessagingProvider, PhotoRead, SendResult } from "../../../src/providers/messaging/index.ts";
import { auditFailsFor } from "../audit-fails.ts";
import {
  appFor,
  captureLogs,
  eraseByMobile,
  fakeDependencies,
  fakeQueue,
  LOCAL_SETTINGS,
  markDatabase,
  NOW,
  request,
} from "../helpers.ts";
import { insertPerson, syntheticJpeg, syntheticPng } from "../tryon-fixtures.ts";

const TOKEN = "an-msg91-webhook-token-of-thirty-two-chars";
const MSG91: NonNullable<Settings["messaging"]["msg91"]> = {
  authKey: "msg91-key",
  integratedNumber: "919800000000",
  webhookToken: TOKEN,
};
const MOBILE = "+919810000001";
const ADDRESS = "https://whatsapp.phone91.com/whatsapp-haptik-media/1/2";
const PICTURE = syntheticJpeg(640, 480);

const store = { db: env.DB, bucket: env.CLIENT_PHOTOS };
const log = createLogger();
/** A run's outside calls: plenty, or as few as given. */
const calls = (left = 40) => createCallBudget(left);
const later = (ms: number): Date => new Date(NOW.getTime() + ms);

/** A provider that answers each photograph it is asked for with `read`, and records each one it sends. */
function provider(read: PhotoRead = { ok: true, bytes: PICTURE }, result?: SendResult) {
  const asked: string[] = [];
  const sent: { to: string; url: string; caption: string }[] = [];
  const messaging: MessagingProvider = {
    send: () => Promise.resolve({ ok: true, providerMessageId: "wa-1" }),
    connection: () => Promise.resolve({ open: true }),
    reply: () => Promise.resolve({ ok: true, providerMessageId: "wa-2" }),
    replyWindowHours: 24,
    readPhoto: (url) => {
      asked.push(url);
      return Promise.resolve(read);
    },
    sendPhoto: (to, photo) => {
      sent.push({ to, ...photo });
      return Promise.resolve(result ?? { ok: true, providerMessageId: `wa-photo-${String(sent.length)}` });
    },
  };
  return { messaging, asked, sent };
}

/** What MSG91's hook reports, one event or a list. */
const reports = (messaging: MessagingProvider, body: object) =>
  request(
    appFor("local", fakeDependencies({ messaging }), {
      messaging: { ...LOCAL_SETTINGS.messaging, msg91: MSG91 },
    }),
    "/api/hooks/msg91",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify(body),
    },
    { MESSAGE_QUEUE: fakeQueue() },
  );

/** The client's photograph on WhatsApp, as the hook reports it. */
const sends = (messaging: MessagingProvider, fields: object = {}) =>
  reports(messaging, {
    direction: "0",
    customerNumber: MOBILE.slice(1),
    uuid: "wamid.one",
    contentType: "image",
    url: ADDRESS,
    ...fields,
  });

const ops = (messaging: MessagingProvider = provider().messaging, now = NOW) =>
  appFor("local", fakeDependencies({ messaging, now: () => now }), {}, "ops");

const chatId = async (): Promise<string> =>
  (await env.DB.prepare("SELECT id FROM conversations WHERE mobile_e164 = ?1").bind(MOBILE).first<string>("id")) ?? "";

interface Item {
  kind: string;
  text: string | null;
  delivery: string | null;
  photo: { id: string; state: string; width: number | null; height: number | null } | null;
}
const itemsOf = async (response: Response): Promise<Item[]> => (await response.json<{ items: Item[] }>()).items;
const thread = async (): Promise<Item[]> => itemsOf(await request(ops(), `/api/conversations/${await chatId()}`));

const upload = async (bytes: Uint8Array, chat?: string) =>
  request(ops(), `/api/conversations/${chat ?? (await chatId())}/photos`, {
    method: "POST",
    headers: { Origin: "https://maneman.test", "Content-Type": "image/jpeg" },
    body: bytes,
  });
const uploaded = async (bytes = PICTURE): Promise<string> => (await (await upload(bytes)).json<{ id: string }>()).id;

const replies = async (messaging: MessagingProvider, body: object, key?: string) =>
  request(ops(messaging), `/api/conversations/${await chatId()}/replies`, {
    method: "POST",
    headers: {
      ...{ Origin: "https://maneman.test", "Content-Type": "application/json" },
      ...(key === undefined ? {} : { "Idempotency-Key": key }),
    },
    body: JSON.stringify(body),
  });

const files = async (): Promise<string[]> =>
  (await env.CLIENT_PHOTOS.list({ prefix: "chats/" })).objects.map(({ key }) => key);
const rows = async () => (await env.DB.prepare("SELECT * FROM chat_photos ORDER BY rowid").all()).results;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await insertPerson("p1", MOBILE);
});

describe("a client's photograph", () => {
  it("is copied as it comes, and shown in the thread with its caption alone", async () => {
    const { messaging, asked } = provider();
    await sends(messaging, { caption: "It lifts here" });
    expect(asked).toEqual([ADDRESS]);

    const [item] = await thread();
    expect(item).toMatchObject({
      kind: "in",
      text: "It lifts here",
      photo: { state: "kept", width: 640, height: 480 },
    });
    // What the provider holds is nobody's business once ours is kept.
    expect((await rows())[0]).toMatchObject({ source_url: null, next_try_at: null });

    const file = await request(ops(), `/api/conversations/${await chatId()}/photos/${item?.photo?.id ?? ""}`);
    expect(file.headers.get("Content-Type")).toBe("image/jpeg");
    expect(file.headers.get("Cache-Control")).toBe("private, no-store");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(PICTURE);
  });

  it("is kept once, however often WhatsApp reports it", async () => {
    const { messaging, asked } = provider();
    await sends(messaging);
    await sends(messaging);
    expect(asked).toHaveLength(1);
    expect(await rows()).toHaveLength(1);
  });

  it("is said to have come while it cannot be copied, and is copied by the cron once it can", async () => {
    await sends(provider({ ok: false, gone: false }).messaging, { caption: "The front" });
    expect((await thread())[0]).toMatchObject({ text: "Sent a photo: The front", photo: { state: "coming" } });

    const now = provider();
    expect(
      await copyDuePhotos(
        store,
        { messaging: now.messaging, instagram: null },
        { now: later(4 * MINUTE_MS), budget: calls(), log },
      ),
    ).toMatchObject({ kept: 0 });
    expect(
      await copyDuePhotos(
        store,
        { messaging: now.messaging, instagram: null },
        { now: later(5 * MINUTE_MS), budget: calls(), log },
      ),
    ).toMatchObject({ kept: 1 });
    expect((await thread())[0]).toMatchObject({ text: "The front", photo: { state: "kept" } });
  });

  it("is asked for over a week, then given up", async () => {
    const down = provider({ ok: false, gone: false });
    await sends(down.messaging);
    for (let day = 0; day <= 9; day += 1) {
      for (const hour of [1, 7, 13, 19]) {
        await copyDuePhotos(
          store,
          { messaging: down.messaging, instagram: null },
          { now: later(day * DAY_MS + hour * HOUR_MS), budget: calls(), log },
        );
      }
    }
    expect(down.asked.length).toBe(8);
    expect((await thread())[0]).toMatchObject({ text: "Sent a photo", photo: { state: "lost" } });
  });

  it.each<[string, PhotoRead]>([
    ["is gone from WhatsApp", { ok: false, gone: true }],
    ["is no picture", { ok: true, bytes: new TextEncoder().encode("<html>") }],
  ])("is lost at once where it %s", async (_why, read) => {
    await sends(provider(read).messaging);
    expect((await thread())[0]).toMatchObject({ text: "Sent a photo", photo: { state: "lost" } });
    expect(await files()).toEqual([]);
  });

  it.each([undefined, "http://files.example.test/one.jpg", "not an address"])(
    "is a line alone where WhatsApp gives no address we can ask: %j",
    async (url) => {
      const { messaging, asked } = provider();
      await sends(messaging, { url });
      expect(asked).toEqual([]);
      expect((await thread())[0]).toMatchObject({ text: "Sent a photo", photo: null });
    },
  );

  it("has its viewing logged once, as a client photograph's is", async () => {
    await sends(provider().messaging);
    const [item] = await thread();
    const path = `/api/conversations/${await chatId()}/photos/${item?.photo?.id ?? ""}`;
    await request(ops(), path);
    await request(ops(), path);
    const { results } = await env.DB.prepare("SELECT subject_id FROM audit_log WHERE action = 'photo.view'").all();
    expect(results).toEqual([{ subject_id: "p1" }]);
  });

  it("is not served where its viewing cannot be logged", async () => {
    await sends(provider().messaging);
    const [item] = await thread();
    const path = `/api/conversations/${await chatId()}/photos/${item?.photo?.id ?? ""}`;
    const answer = await request(ops(), path, {}, { DB: auditFailsFor(env.DB, "photo.view") });
    expect(answer.status).toBe(503);
    expect(await answer.json()).toMatchObject({ error: { code: "unavailable" } });
  });

  it("is found under either name MSG91 gives its address, and only at MSG91's own", async () => {
    const { messaging, asked } = provider();
    await sends(messaging, { url: undefined, content: JSON.stringify({ attachment_url: ADDRESS }) });
    expect(asked).toEqual([ADDRESS]);
    for (const url of ["https://phone91.com.example.test/one.jpg", "http://whatsapp.phone91.com/1/2", "not an address"])
      await sends(messaging, { uuid: `wamid.${url}`, url });
    expect(asked).toEqual([ADDRESS]);
    // The message itself is never lost with its photo.
    expect(await thread()).toMatchObject([
      { photo: { state: "kept" } },
      { photo: null },
      { photo: null },
      { photo: null },
    ]);
  });

  it("is copied two to a report, and the rest by the cron", async () => {
    const { messaging, asked } = provider();
    const one = { direction: "0", customerNumber: MOBILE.slice(1), contentType: "image", url: ADDRESS };
    await reports(
      messaging,
      [1, 2, 3].map((n) => ({ ...one, uuid: `wamid.${String(n)}` })),
    );
    expect(asked).toHaveLength(2);
    expect(
      await copyDuePhotos(store, { messaging: messaging, instagram: null }, { now: NOW, budget: calls(), log }),
    ).toMatchObject({ kept: 1 });
  });

  it("is not read through another chat", async () => {
    await sends(provider().messaging);
    const [item] = await thread();
    const other = "8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d8e";
    expect((await request(ops(), `/api/conversations/${other}/photos/${item?.photo?.id ?? ""}`)).status).toBe(404);
  });
});

describe("a photograph sent with a reply", () => {
  beforeEach(async () => {
    await sends(provider().messaging, { contentType: "text", text: "Hello", url: undefined });
  });

  it("goes by a link WhatsApp can read, its words beneath it, and stands in the thread", async () => {
    const { messaging, sent } = provider();
    const answer = await replies(messaging, { text: "Like this", photo_id: await uploaded() });
    expect(answer.status).toBe(200);
    expect((await itemsOf(answer)).at(-1)).toMatchObject({
      kind: "out",
      text: "Like this",
      delivery: "sent",
      photo: { state: "kept", width: 640, height: 480 },
    });
    expect(sent).toMatchObject([{ to: MOBILE, caption: "Like this" }]);

    const link = new URL(sent[0]?.url ?? "");
    const read = (path: string, now = NOW) => request(appFor("local", fakeDependencies({ now: () => now })), path);
    const opened = await read(link.pathname);
    expect(opened.headers.get("Content-Type")).toBe("image/jpeg");
    expect(new Uint8Array(await opened.arrayBuffer())).toEqual(PICTURE);
    expect((await read(link.pathname, later(2 * HOUR_MS))).status).toBe(404);
    expect((await read(`${link.pathname.slice(0, -4)}AAAA`)).status).toBe(404);
  });

  it("goes with no words, and once only", async () => {
    const { messaging, sent } = provider();
    const photo = await uploaded();
    expect((await replies(messaging, { text: "", photo_id: photo })).status).toBe(200);
    expect((await thread()).at(-1)).toMatchObject({ text: "", photo: { id: photo } });
    expect((await replies(messaging, { text: "", photo_id: photo })).status).toBe(400);
    expect(sent).toHaveLength(1);
  });

  it("is kept as failed where WhatsApp refuses it", async () => {
    const { messaging } = provider(undefined, { ok: false, transient: false, detail: "HTTP 400" });
    const answer = await replies(messaging, { text: "Like this", photo_id: await uploaded() });
    expect((await itemsOf(answer)).at(-1)).toMatchObject({ delivery: "failed", photo: { state: "kept" } });
  });

  it.each([
    ["what became of it could not be kept", "UPDATE ON idempotency", undefined, 0],
    ["it could not be taken for the reply", "UPDATE ON chat_photos", undefined, 0],
    ["WhatsApp refused it and that could not be written", "INSERT ON chat_messages", "HTTP 400", 1],
  ])("is free to go with the same press again where %s", async (_why, write, refusal, asked) => {
    const refused = refusal === undefined ? undefined : ({ ok: false, transient: false, detail: refusal } as const);
    const { messaging, sent } = provider(undefined, refused);
    const reply = { text: "Like this", photo_id: await uploaded() };
    await env.DB.prepare(`CREATE TRIGGER failing BEFORE ${write} BEGIN SELECT RAISE(ABORT, 'failing'); END`).run();
    expect((await replies(messaging, reply, "reply-0000002")).status).toBe(503);
    expect(sent).toHaveLength(asked);
    await env.DB.prepare("DROP TRIGGER failing").run();
    expect(await rows()).toEqual([expect.objectContaining({ message_id: null })]);
    const again = provider().messaging;
    expect((await itemsOf(await replies(again, reply, "reply-0000002"))).at(-1)).toMatchObject({
      delivery: "sent",
      photo: { id: reply.photo_id },
    });
  });

  it("gone with another reply is refused, its key let go, and never kept as one that may have gone", async () => {
    const { messaging, sent } = provider();
    const reply = { text: "Like this", photo_id: await uploaded() };
    await env.DB.prepare("UPDATE chat_photos SET message_id = 'another'").run();
    expect((await replies(messaging, reply, "reply-0000003")).status).toBe(400);
    expect(await rows()).toEqual([expect.objectContaining({ message_id: "another" })]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM idempotency").first("n")).toBe(0);
    expect(sent).toEqual([]);
  });

  it("is refused with nothing to say, too long a caption, or a photograph of another chat", async () => {
    const { messaging, sent } = provider();
    const photo = await uploaded();
    expect((await replies(messaging, { text: " " })).status).toBe(400);
    expect((await replies(messaging, { text: "a".repeat(1025), photo_id: photo })).status).toBe(400);
    await env.DB.prepare("UPDATE chat_photos SET conversation_id = 'another'").run();
    expect((await replies(messaging, { text: "Like this", photo_id: photo })).status).toBe(400);
    expect(sent).toEqual([]);
  });

  it("waits for another reply where the window closed or the provider sends none", async () => {
    const photo = await uploaded();
    const { messaging, sent } = provider();
    const late = await request(ops(messaging, later(25 * HOUR_MS)), `/api/conversations/${await chatId()}/replies`, {
      method: "POST",
      headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
      body: JSON.stringify({ text: "", photo_id: photo }),
    });
    expect(late.status).toBe(409);
    const wordsOnly = provider().messaging;
    delete wordsOnly.sendPhoto;
    expect((await replies(wordsOnly, { text: "", photo_id: photo })).status).toBe(503);
    expect((await replies(messaging, { text: "", photo_id: photo })).status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  it("keeps no file of a client erased as it was stored, and takes none for one erased before", async () => {
    const chat = await chatId();
    /** The bucket, its client erased between the photograph's row and its file. */
    const meanwhile = new Proxy(env.CLIENT_PHOTOS, {
      get: (bucket, name) => {
        const own: unknown = Reflect.get(bucket, name, bucket);
        if (name !== "put") return typeof own === "function" ? (own.bind(bucket) as unknown) : own;
        return async (...put: Parameters<R2Bucket["put"]>) => {
          await eraseByMobile(MOBILE);
          await deleteErasedFiles(env, "p1", NOW);
          return bucket.put(...put);
        };
      },
    });
    const bytes = { conversationId: chat, bytes: PICTURE, now: NOW };
    expect(await keepForReply({ db: env.DB, bucket: meanwhile }, bytes)).toBe("not_found");
    expect(await files()).toEqual([]);
    expect(await keepForReply(store, bytes)).toBe("not_found");
    expect(await files()).toEqual([]);
    expect(await rows()).toEqual([]);
  });

  it("is refused past the day's uploads, whoever's they are, which keeps nothing and tells ops once", async () => {
    await env.DB.prepare(
      "INSERT INTO counters (scope, key, window_start, count) VALUES ('photo_upload:chat', 'messages', ?1, ?2)",
    )
      .bind(indiaDate(NOW), CHAT_PHOTO_UPLOADS_DAILY)
      .run();
    const deps = fakeDependencies({ messaging: provider().messaging, now: () => NOW });
    const past = async () =>
      request(appFor("local", deps, {}, "ops"), `/api/conversations/${await chatId()}/photos`, {
        method: "POST",
        headers: { Origin: "https://maneman.test", "Content-Type": "image/jpeg" },
        body: PICTURE,
      });
    const refused = await past();
    expect(refused.status).toBe(503);
    expect(await refused.json()).toMatchObject({ error: { code: "busy" } });
    await past();
    expect(deps.alerts).toEqual([expect.stringContaining("the photographs sent in chats reached the day's limit")]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM chat_photos").first("n")).toBe(0);
    expect((await env.CLIENT_PHOTOS.list()).objects).toEqual([]);
  });

  it("is taken as a JPEG of at most 2 MB, in a chat there is", async () => {
    expect((await upload(syntheticPng(10, 10))).status).toBe(422);
    expect((await upload(new Uint8Array(2 * 1024 * 1024 + 1).fill(0xff))).status).toBe(422);
    expect((await upload(PICTURE, "8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d8e")).status).toBe(404);
    expect(await files()).toEqual([]);
  });
});

describe("the photographs of a chat", () => {
  it("go with their client, one still on its way included", async () => {
    const down = provider({ ok: false, gone: false });
    await sends(provider().messaging);
    await sends(down.messaging, { uuid: "wamid.two" });
    await uploaded();
    expect(await files()).toHaveLength(2);

    // Erased while the second is being read.
    const meanwhile: MessagingProvider = {
      ...down.messaging,
      readPhoto: async () => {
        await deleteErasedFiles(env, "p1", NOW);
        return { ok: true, bytes: PICTURE };
      },
    };
    await copyDuePhotos(store, { messaging: meanwhile, instagram: null }, { now: later(DAY_MS), budget: calls(), log });
    expect(await files()).toEqual([]);
    expect(await rows()).toEqual([]);
  });

  it("are deleted a day after they came where no reply took them, or their chat was deleted", async () => {
    await sends(provider().messaging);
    const unsent = await uploaded();
    expect(await deleteLeftPhotos(store, later(DAY_MS))).toBe(0);
    expect(await deleteLeftPhotos(store, later(DAY_MS + MINUTE_MS))).toBe(1);
    expect((await rows()).map(({ id }) => id)).not.toContain(unsent);
    expect(await files()).toHaveLength(1);

    await env.DB.prepare("UPDATE chat_photos SET message_id = NULL").run();
    expect(await deleteLeftPhotos(store, later(DAY_MS + MINUTE_MS))).toBe(1);
    expect(await files()).toEqual([]);
    expect(await rows()).toEqual([]);
  });

  it("leave no file behind a row that never named it, as where keeping it failed after it was stored", async () => {
    await sends(provider().messaging);
    await env.DB.prepare(
      "UPDATE chat_photos SET state = 'lost', object_key = NULL, content_type = NULL, message_id = NULL",
    ).run();
    expect(await files()).toHaveLength(1);
    await deleteLeftPhotos(store, later(2 * DAY_MS));
    expect(await files()).toEqual([]);
  });

  it("wait for the next run once one does not come, which holds up none after it", async () => {
    const down = provider({ ok: false, gone: false });
    for (const n of [1, 2, 3]) await sends(down.messaging, { uuid: `wamid.${String(n)}` });
    down.asked.length = 0;
    const at = later(5 * MINUTE_MS);
    expect(
      await copyDuePhotos(store, { messaging: down.messaging, instagram: null }, { now: at, budget: calls(), log }),
    ).toMatchObject({ put_off: 1 });
    expect(down.asked).toHaveLength(1);
    expect(
      await copyDuePhotos(
        store,
        { messaging: provider().messaging, instagram: null },
        { now: at, budget: calls(), log },
      ),
    ).toMatchObject({
      kept: 2,
    });
  });

  it("are asked for no more than a few in a run", async () => {
    await sends(provider().messaging, { contentType: "text", text: "Hello", url: undefined });
    const chat = await chatId();
    const add = env.DB.prepare(
      `INSERT INTO chat_messages (id, conversation_id, direction, author, text, sent_at, created_at)
       VALUES (?1, ?2, 'in', 'client', 'Sent a photo', ?3, ?3)`,
    );
    const at = NOW.toISOString();
    await env.DB.batch(
      Array.from({ length: 7 }, (_, n) => `many-${String(n)}`).flatMap((id) => [
        add.bind(id, chat, at),
        photoComes(env.DB, { id, messageId: id, url: ADDRESS, at }),
      ]),
    );
    const { messaging, asked } = provider();
    expect(
      await copyDuePhotos(store, { messaging: messaging, instagram: null }, { now: NOW, budget: calls(), log }),
    ).toEqual({
      kept: 5,
      lost: 0,
      put_off: 0,
    });
    expect(asked).toHaveLength(5);
    // And none past the calls the run has left for them.
    expect(
      await copyDuePhotos(store, { messaging: messaging, instagram: null }, { now: NOW, budget: calls(1), log }),
    ).toMatchObject({ kept: 1 });
    expect(asked).toHaveLength(6);
  });

  it("are put off where keeping one fails, the next still copied", async () => {
    await sends(provider({ ok: false, gone: false }).messaging);
    await sends(provider({ ok: false, gone: false }).messaging, { uuid: "wamid.two" });
    let first = true;
    const failing: MessagingProvider = {
      ...provider().messaging,
      readPhoto: () => {
        if (!first) return Promise.resolve({ ok: true, bytes: PICTURE });
        first = false;
        return Promise.reject(new Error("the bucket is away"));
      },
    };
    const at = later(5 * MINUTE_MS);
    expect(
      await copyDuePhotos(store, { messaging: failing, instagram: null }, { now: at, budget: calls(), log }),
    ).toEqual({
      kept: 1,
      lost: 0,
      put_off: 1,
    });
    expect(
      await copyDuePhotos(store, { messaging: failing, instagram: null }, { now: at, budget: calls(), log }),
    ).toEqual({
      kept: 0,
      lost: 0,
      put_off: 0,
    });
  });
});
