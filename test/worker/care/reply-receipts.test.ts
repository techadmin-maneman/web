// A Care reply as WhatsApp reports it (docs/decisions/0276-a-message-whatsapp-refuses.md, point 8): MSG91's reports
// tick it delivered and read, and a refusal marks it failed with WhatsApp's code, putting the chat back to waiting on
// us so Care tell the client another way. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { Settings } from "../../../src/config/settings.ts";
import { outstandingTasks } from "../../../src/domain/ops/tasks.ts";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import { TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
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
import { insertPerson } from "../tryon-fixtures.ts";

const TOKEN = "an-msg91-webhook-token-of-thirty-two-chars";
const MSG91: NonNullable<Settings["messaging"]["msg91"]> = {
  authKey: "msg91-key",
  integratedNumber: "919800000000",
  webhookToken: TOKEN,
};
const THREAD = "5b2c8e1f-3a4d-4e6f-9a8b-7c6d5e4f3a2b";
const WROTE = "2026-09-21T04:30:00.000Z";
const REPLIED = "2026-09-21T04:40:00.000Z";
const LATER = "2026-09-21T04:50:00.000Z";
const AGAIN = "131047: Re-engagement message";

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await insertPerson("p1", "+919810000001", "Arjun Mehta");
  await env.DB.prepare(
    `INSERT INTO conversations (id, person_id, mobile_e164, state, opened_at, last_message_at, last_inbound_at,
       created_at, updated_at)
     VALUES (?1, 'p1', '+919810000001', 'waiting', ?2, ?3, ?2, ?2, ?3)`,
  )
    .bind(THREAD, WROTE, REPLIED)
    .run();
  await env.DB.prepare(
    `INSERT INTO chat_messages (id, conversation_id, direction, author, text, sent_at, created_at)
     VALUES ('in-1', ?1, 'in', 'client', 'Can I move my visit?', ?2, ?2)`,
  )
    .bind(THREAD, WROTE)
    .run();
});

/** Our reply in the thread, as the send leaves it, under the ID MSG91 answered. */
const replied = (requestId: string, at = REPLIED, author = "care@maneman.test") =>
  env.DB.prepare(
    `INSERT INTO chat_messages (id, conversation_id, direction, author, text, provider_message_id, sent_at, created_at,
       delivery)
     VALUES (?1, ?2, 'out', ?3, 'Yes, 6 pm works.', ?1, ?4, ?4, 'sent')`,
  )
    .bind(requestId, THREAD, author, at)
    .run();

/** MSG91's outbound report for a request, with the reason it gives a failure. */
const report = (requestId: string, eventName: string, reason?: string) => ({
  customerNumber: "919810000001",
  requestId,
  eventName,
  reason,
  integratedNumber: "919800000000",
  direction: "1",
});

const post = (body: unknown) =>
  request(
    appFor("local", fakeDependencies(), { messaging: { ...LOCAL_SETTINGS.messaging, msg91: MSG91 } }),
    "/api/hooks/msg91",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify(body),
    },
    { MESSAGE_QUEUE: fakeQueue() },
  );

interface Thread {
  conversation: { state: string; waiting_since: string | null };
  items: {
    kind: string;
    delivery: string | null;
    delivered_at: string | null;
    read_at: string | null;
    refusal: { code: string | null } | null;
  }[];
}

const thread = async () =>
  (await request(appFor("local", fakeDependencies(), {}, "ops"), `/api/conversations/${THREAD}`)).json<Thread>();

const reply = (id: string) =>
  env.DB.prepare("SELECT delivery, failure, delivered_at, read_at FROM chat_messages WHERE id = ?1").bind(id).first();

const waitingChats = async () =>
  (await outstandingTasks(env.DB, NOW, TASK_SLA_HOURS)).tasks.filter((task) => task.group === "unanswered_chat");

describe("a Care reply's receipts", () => {
  it("tick it delivered, then read, in the thread", async () => {
    await replied("req-1");
    expect((await post(report("req-1", "delivered"))).status).toBe(204);
    expect((await post(report("req-1", "read"))).status).toBe(204);

    const { items } = await thread();
    expect(items.at(-1)).toEqual(
      expect.objectContaining({
        kind: "out",
        delivery: "sent",
        delivered_at: NOW.toISOString(),
        read_at: NOW.toISOString(),
      }),
    );
    expect(items[0]).toEqual(expect.objectContaining({ kind: "in", delivered_at: null, read_at: null }));
  });
});

describe("a Care reply WhatsApp refused", () => {
  it("is marked failed with WhatsApp's code, and the chat waits on us again, on the Tasks board", async () => {
    await replied("req-1");
    expect(await waitingChats()).toEqual([]);

    expect((await post(report("req-1", "failed", AGAIN))).status).toBe(204);
    expect(await reply("req-1")).toEqual({
      delivery: "failed",
      failure: "refused 131047",
      delivered_at: null,
      read_at: null,
    });
    const { conversation, items } = await thread();
    expect(items.at(-1)).toEqual(expect.objectContaining({ kind: "out", refusal: { code: "131047" } }));
    expect(conversation).toEqual(expect.objectContaining({ state: "open", waiting_since: WROTE }));
    expect(await waitingChats()).toEqual([expect.objectContaining({ group: "unanswered_chat", id: THREAD })]);
  });

  it("opens a chat Care closed meanwhile, and leaves one where Care have written since as it is", async () => {
    await replied("req-0");
    await env.DB.prepare(
      "UPDATE conversations SET state = 'closed', closed_at = ?2, closed_by = 'care@maneman.test' WHERE id = ?1",
    )
      .bind(THREAD, REPLIED)
      .run();
    await post(report("req-0", "failed", AGAIN));
    expect(
      await env.DB.prepare("SELECT state, closed_at, closed_by FROM conversations WHERE id = ?1").bind(THREAD).first(),
    ).toEqual({ state: "open", closed_at: null, closed_by: null });
  });

  it("leaves the chat as it is where Care have written since", async () => {
    await replied("req-1");
    await replied("req-2", LATER);
    await post(report("req-1", "failed", AGAIN));
    expect(await reply("req-1")).toEqual(expect.objectContaining({ delivery: "failed" }));
    expect((await thread()).conversation.state).toBe("waiting");
  });

  it("leaves closed the chat of a client erased meanwhile", async () => {
    await replied("req-1");
    await eraseByMobile("+919810000001");
    await post(report("req-1", "failed", AGAIN));
    expect((await thread()).conversation.state).toBe("closed");
  });

  it("changes nothing once it was delivered", async () => {
    await replied("req-1");
    await post(report("req-1", "delivered"));
    await post(report("req-1", "failed", AGAIN));
    expect(await reply("req-1")).toEqual(expect.objectContaining({ delivery: "sent", failure: null }));
    expect((await thread()).conversation.state).toBe("waiting");
  });
});

describe("the client's data export", () => {
  it("carries when our reply reached them and when they read it", async () => {
    await replied("req-1");
    await post(report("req-1", "read"));
    const held = (await readPersonData(env.DB, env.BACKUPS, "p1")) as { chats: Record<string, unknown>[] };
    expect(held.chats).toEqual([
      expect.objectContaining({ direction: "in", delivered_at: null, read_at: null }),
      expect.objectContaining({ direction: "out", delivered_at: NOW.toISOString(), read_at: NOW.toISOString() }),
    ]);
  });
});

describe("a reply that failed at the send", () => {
  it("leaves the chat listed as waiting on us since the client wrote", async () => {
    await env.DB.prepare("UPDATE conversations SET state = 'open' WHERE id = ?1").bind(THREAD).run();
    await replied("req-1");
    await env.DB.prepare("UPDATE chat_messages SET delivery = 'failed', failure = 'HTTP 400' WHERE id = 'req-1'").run();
    const listed = await (
      await request(appFor("local", fakeDependencies(), {}, "ops"), "/api/conversations?view=open")
    ).json<{ conversations: { id: string; waiting_since: string | null }[] }>();
    expect(listed.conversations).toEqual([expect.objectContaining({ id: THREAD, waiting_since: WROTE })]);
    expect((await thread()).items.at(-1)).toEqual(expect.objectContaining({ delivery: "failed", refusal: null }));
  });
});

describe("the after-hours answer WhatsApp refused", () => {
  it("is marked failed, and the chat, already waiting on us, is left so", async () => {
    await env.DB.prepare("UPDATE conversations SET state = 'open' WHERE id = ?1").bind(THREAD).run();
    await replied("req-auto", REPLIED, "auto");
    await post(report("req-auto", "failed", AGAIN));
    expect(await reply("req-auto")).toEqual(expect.objectContaining({ delivery: "failed", failure: "refused 131047" }));
    expect((await thread()).conversation).toEqual(expect.objectContaining({ state: "open", waiting_since: WROTE }));
  });
});
