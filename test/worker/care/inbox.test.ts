// The Care inbox (src/domain/care/inbox.ts, src/routes/ops/conversations.ts, src/routes/hooks/evolution.ts;
// docs/decisions/0129-the-care-inbox.md): what a client writes to our number lands in their thread, once, beside our
// automatic messages to them. Every name, number and message here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { Settings } from "../../../src/config/settings.ts";
import type { App } from "../../../src/http/context.ts";
import { aChat, aChatMessage, anAddress } from "../fixtures/index.ts";
import { appFor, captureLogs, fakeDependencies, fakeQueue, LOCAL_SETTINGS, markDatabase, request } from "../helpers.ts";
import { insertPerson } from "../tryon-fixtures.ts";

const TOKEN = "a-webhook-token-of-at-least-thirty-two-chars";
const EVOLUTION: NonNullable<Settings["messaging"]["evolution"]> = {
  baseUrl: "https://bridge.example",
  apiKey: "evolution-instance-key",
  instance: "maneman",
  webhookToken: TOKEN,
};

let ops: App;

/** A message to our number, as the bridge posts it. */
function written(text: string, from = "919810000001", id = crypto.randomUUID()) {
  return {
    event: "messages.upsert",
    instance: "maneman",
    data: {
      key: { remoteJid: `${from}@s.whatsapp.net`, fromMe: false, id },
      pushName: "Arjun",
      message: { conversation: text },
      messageType: "conversation",
    },
  };
}

const post = (body: unknown) =>
  request(
    appFor("local", fakeDependencies(), { messaging: { ...LOCAL_SETTINGS.messaging, evolution: EVOLUTION } }),
    "/api/hooks/evolution",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify(body),
    },
    { MESSAGE_QUEUE: fakeQueue() },
  );

interface Listed {
  conversations: {
    id: string;
    person: { name: string } | null;
    mobile: string;
    last_line: string | null;
    waiting_since: string | null;
    reply_by: string | null;
  }[];
}

const listed = async (view = "open") =>
  (await (await request(ops, `/api/conversations?view=${view}`)).json<Listed>()).conversations;

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  ops = appFor("local", fakeDependencies(), {}, "ops");
  await insertPerson("p1", "+919810000001", "Arjun Mehta");
  await env.DB.prepare(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_id, state, provider_message_id, queued_at,
       sent_at, delivered_at)
     VALUES ('m1', '2026-09-20T04:00:00Z', 'p1', 'visit_reminder', 'a1', 'sent', 'wa-1', '2026-09-20T04:00:00Z',
       '2026-09-20T04:00:01Z', '2026-09-20T04:00:05Z')`,
  ).run();
});

describe("the Care inbox", () => {
  it("files what a client writes in their thread, beside our automatic messages to them", async () => {
    expect((await post(written("Can I move tomorrow's visit to the evening?"))).status).toBe(204);
    const [thread] = await listed();
    expect(thread).toMatchObject({
      person: { name: "Arjun Mehta" },
      mobile: "+919810000001",
      last_line: "Can I move tomorrow's visit to the evening?",
      waiting_since: expect.any(String) as string,
    });
    // Written at noon, in the Care hours, it is due within the hour.
    expect(Date.parse(thread?.reply_by ?? "") - Date.parse(thread?.waiting_since ?? "")).toBe(60 * 60 * 1000);

    const opened = await (
      await request(ops, `/api/conversations/${thread?.id ?? ""}`)
    ).json<{
      items: { kind: string; text?: string; message?: string; delivered_at?: string | null }[];
    }>();
    expect(opened.items).toEqual([
      expect.objectContaining({ kind: "auto", message: "visit_reminder", delivered_at: "2026-09-20T04:00:05Z" }),
      expect.objectContaining({ kind: "in", text: "Can I move tomorrow's visit to the evening?" }),
    ]);
  });

  // A message WhatsApp refused after it was sent is one the client never got, and Care see it, marked not delivered
  // (docs/decisions/0276-a-message-whatsapp-refuses.md); one that failed before it was sent never left us.
  it("lists a message WhatsApp refused in the thread, and not one that failed before it was sent", async () => {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_id, state, provider_message_id,
           queued_at, sent_at, last_error)
         VALUES ('m2', '2026-09-20T05:00:00Z', 'p1', 'visit_cancelled', 'a2', 'failed', 'wa-2',
           '2026-09-20T05:00:00Z', '2026-09-20T05:00:01Z', 'refused 131049')`,
      ),
      env.DB.prepare(
        `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_id, state, queued_at, last_error)
         VALUES ('m3', '2026-09-20T06:00:00Z', 'p1', 'booking_refunded', 'h3', 'failed', '2026-09-20T06:00:00Z',
           'not sent within a day')`,
      ),
    ]);
    await post(written("Did you cancel my visit?"));
    const [thread] = await listed();
    const opened = await (
      await request(ops, `/api/conversations/${thread?.id ?? ""}`)
    ).json<{ items: { kind: string; message?: string; state?: string }[] }>();
    const autos = opened.items.filter((item) => item.kind === "auto").map(({ message, state }) => ({ message, state }));
    expect(autos).toEqual([
      { message: "visit_reminder", state: "sent" },
      { message: "visit_cancelled", state: "failed" },
    ]);
  });

  it("files a message the bridge reports twice once, and keeps one thread a number", async () => {
    const same = written("Hello", "919810000001", "3EB0SAME");
    await post(same);
    await post(same);
    await post(written("Are you there?"));
    expect(await listed()).toHaveLength(1);
    const { results } = await env.DB.prepare("SELECT text FROM chat_messages ORDER BY sent_at").all();
    expect(results).toEqual([{ text: "Hello" }, { text: "Are you there?" }]);
  });

  it("keeps someone new's message in a thread of their own, under their WhatsApp name", async () => {
    await post(written("Do you come to Noida?", "919811112222"));
    expect(await listed()).toMatchObject([{ person: { name: "Arjun" }, mobile: "+919811112222" }]);
  });

  it("reopens a closed thread when the client writes again", async () => {
    await post(written("Thanks!"));
    await env.DB.prepare("UPDATE conversations SET state = 'closed', closed_at = '2026-09-21T06:00:00Z'").run();
    expect(await listed()).toEqual([]);
    expect(await listed("closed")).toHaveLength(1);
    await post(written("One more thing"));
    expect(await listed()).toMatchObject([{ last_line: "One more thing" }]);
  });

  it("still stops our messages on a STOP, and files it too", async () => {
    await post(written("STOP"));
    expect(await listed()).toMatchObject([{ last_line: "STOP" }]);
  });

  it("knows no thread it does not have", async () => {
    expect((await request(ops, `/api/conversations/${crypto.randomUUID()}`)).status).toBe(404);
  });
});

describe("the Care inbox's list, a page at a time", () => {
  interface Page {
    conversations: { mobile: string; person: { name: string } | null; priority: string | null }[];
    next_cursor: string | null;
    counts: { open: number; mine: number; waiting: number };
  }

  // The threads below have nobody's words in them, so are asked for as a client's page asks.
  const page = async (query: string) =>
    (await (await request(ops, `/api/conversations?view=all&ours=include&${query}`)).json<Page>()) satisfies Page;

  /** Sixty threads, each a minute later than the one before; the last is Arjun's. */
  async function sixtyThreads(): Promise<void> {
    await env.DB.batch(
      Array.from({ length: 60 }, (_, index) => {
        const at = new Date(Date.parse("2026-09-20T04:00:00Z") + index * 60_000).toISOString();
        const mobile = index === 59 ? "+919810000001" : `+91981100${String(index).padStart(4, "0")}`;
        return env.DB.prepare(
          `INSERT INTO conversations (id, person_id, mobile_e164, state, opened_at, last_message_at, created_at, updated_at)
           VALUES (?1, (SELECT id FROM people WHERE mobile_e164 = ?2), ?2, 'open', ?3, ?3, ?3, ?3)`,
        ).bind(crypto.randomUUID(), mobile, at);
      }),
    );
  }

  it("lists the latest fifty, then the rest from where the page ended, each once", async () => {
    await sixtyThreads();
    const first = await page("");
    expect(first.conversations).toHaveLength(50);
    expect(first.conversations[0]?.mobile).toBe("+919810000001");
    expect(first.next_cursor).not.toBeNull();

    const rest = await page(`cursor=${first.next_cursor ?? ""}`);
    expect(rest.conversations).toHaveLength(10);
    expect(rest.next_cursor).toBeNull();
    const all = [...first.conversations, ...rest.conversations].map((each) => each.mobile);
    expect(new Set(all).size).toBe(60);
    expect(all.at(-1)).toBe("+919811000000");
  });

  it("puts every chat waiting on us first, priority ones at the top, longest waiting first, and on no later page", async () => {
    await sixtyThreads();
    const waiting = (mobile: string, at: string, asked = false) =>
      env.DB.prepare(
        "UPDATE conversations SET last_inbound_at = ?2, asked_for_person_at = ?3 WHERE mobile_e164 = ?1",
      ).bind(mobile, at, asked ? at : null);
    // One of them moved last of all, and the others long before the latest fifty.
    await env.DB.batch([
      waiting("+919811000002", "2026-09-21T05:00:00.000Z"),
      waiting("+919811000001", "2026-09-21T06:00:00.000Z", true),
      waiting("+919810000001", "2026-09-21T04:00:00.000Z"),
      waiting("+919811000000", "2026-09-21T05:30:00.000Z", true),
    ]);
    const first = await page("");
    expect(first.conversations.slice(0, 5).map(({ mobile, priority }) => [mobile, priority])).toEqual([
      ["+919811000000", "asked_for_person"],
      ["+919811000001", "asked_for_person"],
      ["+919810000001", null],
      ["+919811000002", null],
      ["+919811000058", null],
    ]);
    expect(first.conversations).toHaveLength(54);
    const rest = await page(`cursor=${first.next_cursor ?? ""}`);
    const all = [...first.conversations, ...rest.conversations].map((each) => each.mobile);
    expect(all).toHaveLength(60);
    expect(new Set(all).size).toBe(60);
  });

  // The chips count every thread, not only the page listed (docs/decisions/0332-the-rest-as-drawn.md).
  it("counts the threads waiting on us and on the client, past the page listed, as the search narrows them", async () => {
    await sixtyThreads();
    await env.DB.prepare(
      "UPDATE conversations SET state = 'waiting' WHERE mobile_e164 IN ('+919811000001', '+919811000002')",
    ).run();
    await env.DB.prepare("UPDATE conversations SET state = 'closed' WHERE mobile_e164 = '+919811000003'").run();
    expect((await page("")).counts).toEqual({ open: 57, mine: 0, waiting: 2 });
    expect((await page("search=arjun")).counts).toEqual({ open: 1, mine: 0, waiting: 0 });
  });

  it("counts the caller's own, and narrows the counts to a city's clients as the list is", async () => {
    await sixtyThreads();
    // Arjun is the caller's, and lives in Gurgaon; every other thread is a number we don't know.
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO care_owners (person_id, email, since, assigned_by)
         VALUES ('p1', 'ops@localhost', '2026-09-01T06:00:00.000Z', 'system')`,
      ),
      env.DB.prepare(
        "INSERT INTO serviceable_pincodes (pincode, area, city, served) VALUES ('122018', 'Sector 65', 'Gurgaon', 1)",
      ),
    ]);
    await anAddress("p1");
    expect((await page("")).counts).toEqual({ open: 60, mine: 1, waiting: 0 });
    expect((await page("city=Gurgaon")).counts).toEqual({ open: 1, mine: 1, waiting: 0 });
    expect((await page("city=Delhi")).counts).toEqual({ open: 0, mine: 0, waiting: 0 });
  });

  it("finds a chat by the client's name, or by part of a number", async () => {
    await sixtyThreads();
    expect((await page("search=arjun")).conversations).toEqual([
      expect.objectContaining({ person: { id: "p1", name: "Arjun Mehta" } }),
    ]);
    expect((await page("search=11000%20042")).conversations.map((each) => each.mobile)).toEqual(["+919811000042"]);
    expect((await page("search=nobody")).conversations).toEqual([]);
  });

  it("gives one client's chats alone, one whose number is theirs no more included", async () => {
    const kabir = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
    await insertPerson(kabir, "+919811000007", "Kabir Anand");
    await sixtyThreads();
    const { id = "" } = await aChat({ person_id: kabir, mobile_e164: "released:kabir", state: "closed" });
    await aChatMessage({ conversation_id: id, direction: "in" });
    const theirs = await page(`person=${kabir}`);
    expect(theirs.conversations.map((each) => each.mobile).sort()).toEqual(["+919811000007", "released:kabir"]);
    expect(theirs.counts).toEqual({ open: 1, mine: 0, waiting: 0 });
  });
});
