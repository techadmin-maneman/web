// Answering in the Care inbox (src/domain/care/replies.ts, src/routes/ops/conversations.ts;
// docs/decisions/0130-replies-from-the-care-inbox.md): a reply sent from our number and kept whether it went or not,
// a note never sent, and a thread closed with what it was about. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { MessagingProvider, SendResult } from "../../../src/providers/messaging/index.ts";
import type { Settings } from "../../../src/config/settings.ts";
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
import { FROM_APP } from "../../../src/domain/care/chat-opened.ts";
import { insertPerson } from "../tryon-fixtures.ts";

const THREAD = "8c1d9f4b-5e6a-4b7c-9d8e-3f4a5b6c7d8e";

interface Thread {
  conversation: { state: string };
  items: { kind: string; text?: string | null; delivery?: string | null }[];
}

/** A provider that records each reply, answering `result`; without `reply` at all where `replies` is false. */
function provider(result: SendResult = { ok: true, providerMessageId: "wa-9" }, replies = true) {
  const sent: { to: string; text: string }[] = [];
  const messaging: MessagingProvider = {
    send: () => Promise.resolve({ ok: true, providerMessageId: "wa-1" }),
    connection: () => Promise.resolve({ open: true }),
    ...(replies
      ? {
          reply: (to: string, text: string) => {
            sent.push({ to, text });
            return Promise.resolve(result);
          },
        }
      : {}),
  };
  return { messaging, sent };
}

let crmQueue: ReturnType<typeof fakeQueue>;

const signedInAs = (email: string) => ({
  verify: () => Promise.resolve({ ok: true as const, identity: { kind: "staff" as const, email } }),
});

const post = (
  messaging: MessagingProvider,
  path: string,
  body: unknown,
  settings: Partial<Settings["messaging"]> = {},
  key?: string,
  by?: string,
) =>
  request(
    appFor(
      "local",
      fakeDependencies({ messaging, ...(by === undefined ? {} : { access: signedInAs(by) }) }),
      { messaging: { ...LOCAL_SETTINGS.messaging, ...settings } },
      "ops",
    ),
    path,
    {
      method: "POST",
      headers: {
        Origin: "https://maneman.test",
        "Content-Type": "application/json",
        ...(key === undefined ? {} : { "Idempotency-Key": key }),
      },
      body: JSON.stringify(body),
    },
    { CRM_QUEUE: crmQueue },
  );

beforeEach(async () => {
  captureLogs();
  crmQueue = fakeQueue();
  await markDatabase();
  await insertPerson("p1", "+919810000001", "Arjun Mehta");
  await env.DB.prepare(
    `INSERT INTO conversations (id, person_id, mobile_e164, state, opened_at, last_message_at, last_inbound_at,
       created_at, updated_at)
     VALUES (?1, 'p1', '+919810000001', 'open', ?2, ?2, ?2, ?2, ?2)`,
  )
    .bind(THREAD, NOW.toISOString())
    .run();
});

describe("a reply", () => {
  it("goes from our number, is kept in the thread as sent, and leaves the thread waiting on the client", async () => {
    const { messaging, sent } = provider();
    const answer = await post(messaging, `/api/conversations/${THREAD}/replies`, { text: "Yes, 6 pm works. Booked." });
    expect(answer.status).toBe(200);
    expect(sent).toEqual([{ to: "+919810000001", text: "Yes, 6 pm works. Booked." }]);
    const thread = await answer.json<Thread>();
    expect(thread.conversation.state).toBe("waiting");
    expect(thread.items).toEqual([
      expect.objectContaining({ kind: "out", text: "Yes, 6 pm works. Booked.", delivery: "sent" }),
    ]);
  });

  it("is kept as failed, with why, when WhatsApp refuses it, and the thread still waits on us", async () => {
    const { messaging } = provider({ ok: false, transient: false, detail: "HTTP 400 not on WhatsApp" });
    const thread = await (
      await post(messaging, `/api/conversations/${THREAD}/replies`, { text: "Hello" })
    ).json<Thread>();
    expect(thread.conversation.state).toBe("open");
    expect(thread.items).toEqual([expect.objectContaining({ kind: "out", delivery: "failed" })]);
    const row = await env.DB.prepare("SELECT failure FROM chat_messages").first();
    expect(row).toEqual({ failure: "HTTP 400 not on WhatsApp" });
  });

  it("sent again by one key from two windows, the first still with the provider, goes once, and each hears how", async () => {
    const { messaging, sent } = provider();
    const reached = Promise.withResolvers<undefined>();
    const letGo = Promise.withResolvers<undefined>();
    const slow: MessagingProvider = {
      ...messaging,
      reply: async (to, text) => {
        sent.push({ to, text });
        reached.resolve(undefined);
        await letGo.promise;
        return { ok: false, transient: false, detail: "HTTP 400 not on WhatsApp" };
      },
    };
    const again = () =>
      post(slow, `/api/conversations/${THREAD}/replies`, { text: "Hello" }, {}, `again-${THREAD}-${NOW.toISOString()}`);
    const first = again();
    await reached.promise;
    const second = await again();
    expect(second.status).toBe(504);
    expect(await second.json()).toMatchObject({ error: { code: "unconfirmed" } });
    letGo.resolve(undefined);
    expect((await first).status).toBe(200);
    // Failed again, it is a new message in the chat; the same key is only told so.
    const third = await (await again()).json<Thread>();
    expect(third.items).toEqual([expect.objectContaining({ kind: "out", delivery: "failed" })]);
    expect(sent).toHaveLength(1);
  });

  it("sent again by two people goes once, and the second is told so, and finds it in the chat", async () => {
    const { messaging, sent } = provider();
    const path = `/api/conversations/${THREAD}`;
    const again = (by: string) =>
      post(messaging, `${path}/replies`, { text: "Hello" }, {}, `again-${THREAD}-${NOW.toISOString()}`, by);
    expect((await again("meera@maneman.test")).status).toBe(200);
    const second = await again("kabir@maneman.test");
    expect(second.status).toBe(422);
    expect(await second.json()).toMatchObject({ error: { code: "idempotency_key_reused" } });
    expect(sent).toHaveLength(1);
    const read = await request(appFor("local", fakeDependencies({ messaging }), {}, "ops"), path);
    expect((await read.json<Thread>()).items).toEqual([expect.objectContaining({ kind: "out", delivery: "sent" })]);
  });

  describe("that something fails around", () => {
    const KEY = "reply-0000001";
    const press = (messaging: MessagingProvider) =>
      post(messaging, `/api/conversations/${THREAD}/replies`, { text: "Hello" }, {}, KEY);
    const refuseWrites = (what: string) =>
      env.DB.prepare(`CREATE TRIGGER failing BEFORE ${what} BEGIN SELECT RAISE(ABORT, 'failing'); END`).run();
    const mend = () => env.DB.prepare("DROP TRIGGER failing").run();
    /** The key as it would be found once the two minutes a dead request keeps it have passed. */
    const minutesPass = () =>
      env.DB.prepare("UPDATE idempotency SET created_at = ?1")
        .bind(new Date(NOW.getTime() - 3 * 60_000).toISOString())
        .run();
    const code = async (answer: Response) => (await answer.json<{ error?: { code: string } }>()).error?.code;

    it("goes once and is never said to have failed, though it could not be written in the thread", async () => {
      const { messaging, sent } = provider();
      await refuseWrites("INSERT ON chat_messages");
      expect(await code(await press(messaging))).toBe("unconfirmed");
      await mend();
      expect(await code(await press(messaging))).toBe("unconfirmed");
      await minutesPass();
      expect(await code(await press(messaging))).toBe("unconfirmed");
      expect(sent).toHaveLength(1);
    });

    it("goes once though its thread could not be read after it", async () => {
      const { messaging, sent } = provider();
      const breaking: MessagingProvider = {
        ...messaging,
        reply: async (to, text) => {
          sent.push({ to, text });
          await env.DB.prepare("ALTER TABLE outbound_messages RENAME TO outbound_gone").run();
          return { ok: true, providerMessageId: "wa-9" };
        },
      };
      expect(await code(await press(breaking))).toBe("unconfirmed");
      await env.DB.prepare("ALTER TABLE outbound_gone RENAME TO outbound_messages").run();
      expect(await code(await press(messaging))).toBe("unconfirmed");
      expect(sent).toHaveLength(1);
    });

    it("goes once though its key was kept with no word of who sent it, each press told it may have gone", async () => {
      const { messaging, sent } = provider();
      expect((await press(messaging)).status).toBe(200);
      await env.DB.prepare("UPDATE idempotency SET response_json = json_remove(response_json, '$.by')").run();
      for (const by of [undefined, "kabir@maneman.test", undefined]) {
        const answer = await post(messaging, `/api/conversations/${THREAD}/replies`, { text: "Hello" }, {}, KEY, by);
        expect(answer.status).toBe(504);
        const told = await answer.json<{ error: { code: string } }>();
        expect([Object.keys(told), told.error.code]).toEqual([["error"], "unconfirmed"]);
      }
      expect(sent).toHaveLength(1);
    });

    it("is not sent where what became of it could not be kept, and goes when pressed again", async () => {
      const { messaging, sent } = provider();
      await refuseWrites("UPDATE ON idempotency");
      expect(await code(await press(messaging))).toBe("internal_error");
      expect(sent).toHaveLength(0);
      await mend();
      expect((await press(messaging)).status).toBe(200);
      expect(sent).toHaveLength(1);
    });

    it("is kept by its words alone, with who sent it beside its answer", async () => {
      const { messaging } = provider();
      expect((await press(messaging)).status).toBe(200);
      const kept = await env.DB.prepare(
        `SELECT request_hash, json_extract(response_json, '$.status') AS status,
           length(json_extract(response_json, '$.by')) AS by_digits FROM idempotency`,
      ).first();
      const words = new TextEncoder().encode(JSON.stringify({ text: "Hello" }));
      const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", words))];
      expect(kept).toEqual({
        request_hash: hash.map((byte) => byte.toString(16).padStart(2, "0")).join(""),
        status: 200,
        by_digits: 64,
      });
    });

    it("is not sent where another request holds its key by now, and leaves that one's key alone", async () => {
      const { messaging, sent } = provider();
      const taken = "UPDATE idempotency SET created_at = 'another' WHERE key = NEW.key";
      await env.DB.prepare(`CREATE TRIGGER taking AFTER INSERT ON idempotency BEGIN ${taken}; END`).run();
      expect(await code(await press(messaging))).toBe("internal_error");
      expect(sent).toHaveLength(0);
      expect(await env.DB.prepare("SELECT created_at FROM idempotency").first()).toEqual({ created_at: "another" });
    });

    it("refused by WhatsApp and not written, goes again when pressed again, as the client has nothing", async () => {
      const { messaging, sent } = provider({ ok: false, transient: false, detail: "HTTP 400" });
      await refuseWrites("INSERT ON chat_messages");
      expect(await code(await press(messaging))).toBe("internal_error");
      await mend();
      expect((await press(messaging)).status).toBe(200);
      expect(sent).toHaveLength(2);
    });
  });

  // MSG91 holds a reply in our own words to WhatsApp's window: 24 hours from the client's last WhatsApp message.
  it("is refused, and neither sent nor kept, once the provider's window from the client's last message has passed", async () => {
    const { messaging, sent } = provider();
    const held = { ...messaging, replyWindowHours: 24 };
    const wroteAt = (hoursAgo: number, author = "client") =>
      env.DB.prepare(
        `INSERT INTO chat_messages (id, conversation_id, direction, author, text, sent_at, created_at)
         VALUES (?1, ?2, 'in', ?3, 'Hello?', ?4, ?4)`,
      )
        .bind(crypto.randomUUID(), THREAD, author, new Date(NOW.getTime() - hoursAgo * 60 * 60 * 1000).toISOString())
        .run();

    await wroteAt(25);
    // Their words from the app since count for Care's reply clock, never for WhatsApp's window.
    await wroteAt(1, FROM_APP);
    const late = await post(held, `/api/conversations/${THREAD}/replies`, { text: "Sorry for the wait." });
    expect(late.status).toBe(409);
    expect(await late.json()).toMatchObject({ error: { code: "window_closed" } });
    expect(sent).toEqual([]);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM chat_messages WHERE direction = 'out'").first()).toEqual({
      n: 0,
    });

    await wroteAt(23);
    expect((await post(held, `/api/conversations/${THREAD}/replies`, { text: "Sorry for the wait." })).status).toBe(
      200,
    );
    expect(sent).toHaveLength(1);
  });

  it("is kept unsent, with why, while messaging is off", async () => {
    const { messaging, sent } = provider();
    await post(messaging, `/api/conversations/${THREAD}/replies`, { text: "Hello" }, { enabled: false });
    expect(sent).toEqual([]);
    const row = await env.DB.prepare("SELECT delivery, failure FROM chat_messages").first();
    expect(row).toEqual({ delivery: "failed", failure: "Not sent: messaging is off." });
  });

  it("is held back to a test record off staging's allowlist, and goes to one on it", async () => {
    await env.DB.prepare("UPDATE people SET test_record = 1 WHERE id = 'p1'").run();
    const { messaging, sent } = provider();
    await post(messaging, `/api/conversations/${THREAD}/replies`, { text: "Hello" }, { allowlist: ["+919810000099"] });
    expect(sent).toEqual([]);
    await post(
      messaging,
      `/api/conversations/${THREAD}/replies`,
      { text: "Hello again" },
      { allowlist: ["+919810000001"] },
    );
    expect(sent).toEqual([{ to: "+919810000001", text: "Hello again" }]);
  });

  it("cannot go where the provider sends no free text, or to an erased client's thread", async () => {
    expect(
      (await post(provider(undefined, false).messaging, `/api/conversations/${THREAD}/replies`, { text: "Hi" })).status,
    ).toBe(503);
    await env.DB.prepare("UPDATE conversations SET mobile_e164 = 'erased:' || id").run();
    const { messaging, sent } = provider();
    expect((await post(messaging, `/api/conversations/${THREAD}/replies`, { text: "Hi" })).status).toBe(404);
    expect(sent).toEqual([]);
  });
});

describe("the chat's task on Tasks", () => {
  const exits = () =>
    env.DB.prepare(
      "SELECT task_group, subject_id, how, reason, person_id, closed_by IS NOT NULL AS named FROM task_exits",
    )
      .all()
      .then(({ results }) => results);
  beforeEach(async () => {
    const written = new Date(NOW.getTime() - 3 * 60 * 60_000).toISOString();
    await env.DB.prepare("UPDATE conversations SET last_inbound_at = ?1, opened_at = ?1").bind(written).run();
  });

  it("leaves with a reply, as replied, by whoever wrote it", async () => {
    const { messaging } = provider();
    expect((await post(messaging, `/api/conversations/${THREAD}/replies`, { text: "Calling you now." })).status).toBe(
      200,
    );
    expect(await exits()).toEqual([
      {
        task_group: "unanswered_chat",
        subject_id: THREAD,
        how: "chat_replied",
        reason: null,
        person_id: "p1",
        named: 1,
      },
    ]);
  });

  it("leaves with the chat closed, as closed by hand with why", async () => {
    const { messaging } = provider();
    await post(messaging, `/api/conversations/${THREAD}/close`, { reason: "move_or_cancel" });
    expect(await exits()).toEqual([
      {
        ...{ task_group: "unanswered_chat", subject_id: THREAD, how: "closed", reason: "move_or_cancel" },
        ...{ person_id: "p1", named: 1 },
      },
    ]);
  });
});

describe("a note and closing", () => {
  it("keeps a note for staff, never sending it", async () => {
    const { messaging, sent } = provider();
    const thread = await (
      await post(messaging, `/api/conversations/${THREAD}/notes`, { text: "Prefers calls after 6" })
    ).json<Thread>();
    expect(thread.items).toEqual([expect.objectContaining({ kind: "note", text: "Prefers calls after 6" })]);
    expect(sent).toEqual([]);
  });

  it("closes the thread with what it was about, audited by the thread alone", async () => {
    const { messaging } = provider();
    const thread = await (
      await post(messaging, `/api/conversations/${THREAD}/close`, { reason: "move_or_cancel" })
    ).json<Thread>();
    expect(thread.conversation.state).toBe("closed");
    const row = await env.DB.prepare("SELECT close_reason FROM conversations").first();
    expect(row).toEqual({ close_reason: "move_or_cancel" });
    const { results } = await env.DB.prepare(
      "SELECT action, subject_id, detail FROM audit_log WHERE action LIKE 'chat.%'",
    ).all();
    expect(results).toEqual([
      { action: "chat.close", subject_id: THREAD, detail: JSON.stringify({ reason: "move_or_cancel" }) },
    ]);
    // The client's CRM lead is told when they were last in touch, and what about (ADR 0137).
    expect(crmQueue.sent).toMatchObject([{ update_person_id: "p1" }]);
  });

  it("knows no thread it does not have", async () => {
    const { messaging } = provider();
    expect((await post(messaging, `/api/conversations/${crypto.randomUUID()}/notes`, { text: "x" })).status).toBe(404);
    expect((await post(messaging, `/api/conversations/${crypto.randomUUID()}/close`, { reason: "other" })).status).toBe(
      404,
    );
  });
});
