// Our automatic messages in a client's chat (src/domain/care/automatic-messages.ts, src/domain/care/chat-thread.ts;
// docs/decisions/0388-every-message-in-the-chat.md): each is kept in the words it went in, a client who has never
// written has a chat to read them in, a login code shows that it went and never the code, and the chat goes with the
// client to a new number. Every name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { approvedTemplate } from "../../../src/config/approved-templates.ts";
import { chatsFollowNumber } from "../../../src/domain/care/automatic-messages.ts";
import { fileInbound } from "../../../src/domain/care/file-inbound.ts";
import { readPersonData } from "../../../src/domain/privacy/data-export.ts";
import type { App } from "../../../src/http/context.ts";
import { createLogger } from "../../../src/log.ts";
import type { MessagingProvider } from "../../../src/providers/messaging/index.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { build, lastCode, start, useClock } from "../app/client-auth-fixtures.ts";
import { aVisit, markTemplate } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import {
  appFor,
  captureLogs,
  eraseByMobile,
  fakeDependencies,
  fakeQueue,
  LOCAL_CONFIG,
  markDatabase,
  NOW,
  request,
} from "../helpers.ts";
import { insertJob, insertPerson } from "../tryon-fixtures.ts";

const VIVEK = "+919810000001";
const NEW_NUMBER = "+919810000007";
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

interface Listed {
  readonly id: string;
  readonly person: { readonly id: string; readonly name: string } | null;
  readonly mobile: string;
  readonly state: string;
  readonly never_wrote: boolean;
  readonly last_line: string | null;
  readonly last_message: string | null;
  readonly last_message_at: string;
  readonly waiting_since: string | null;
}

let ops: App;

/** A view's chats; those of our own messages alone too, as a client's page asks, unless `ours` says otherwise. */
const listed = async (view = "all", ours = true) =>
  (
    await (
      await request(ops, `/api/conversations?view=${view}${ours ? "&ours=include" : ""}`)
    ).json<{ conversations: Listed[] }>()
  ).conversations;

const opened = async (id: string) =>
  (await (await request(ops, `/api/conversations/${id}`)).json<{ items: Record<string, unknown>[] }>()).items;

/** A try-on's result, queued and sent at `at` as the queue's consumer sends it; `during` happens as it goes. */
async function sendResult(id: string, at = NOW, during: () => Promise<unknown> = () => Promise.resolve()) {
  await insertJob({ id: `job-${id}`, state: "ready", result_key: "results/job.png" });
  await env.DB.prepare(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_id, state, queued_at)
     VALUES (?1, ?2, 'p1', 'tryon_result', ?3, 'queued', ?2)`,
  )
    .bind(id, at.toISOString(), `job-${id}`)
    .run();
  const messaging: MessagingProvider = {
    send: async () => {
      await during();
      return { ok: true, providerMessageId: `wa-${id}` };
    },
    connection: () => Promise.resolve({ open: true }),
  };
  const deps = fakeDependencies({ now: () => at, messaging });
  await sendMessage({ db: env.DB, config: LOCAL_CONFIG, deps, log: createLogger(), messageId: id });
}

const writes = (text: string, at: Date, mobileE164 = VIVEK) =>
  fileInbound(env.DB, { mobileE164, text, providerMessageId: null, at });

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  ops = appFor("local", fakeDependencies(), {}, "ops");
  await insertPerson("p1", VIVEK, "Vivek Nair");
});

describe("a client who has never written to us", () => {
  it("has a chat, closed, with each message of ours in full and its buttons, and waits on nobody", async () => {
    // The version before the look's newest, which has a button.
    await markTemplate("awaiting", "tryon_result_v3");
    await sendResult("m1");
    const [chat] = await listed();
    expect(chat).toMatchObject({
      person: { id: "p1", name: "Vivek Nair" },
      mobile: VIVEK,
      state: "closed",
      never_wrote: true,
      waiting_since: null,
    });
    expect(await listed("open")).toEqual([]);
    // Closed and All leave it out unless asked for it, as Chats asks.
    expect(await listed("all", false)).toEqual([]);
    expect(await listed("closed", false)).toEqual([]);
    expect(await listed("closed")).toHaveLength(1);

    const [item] = await opened(chat?.id ?? "");
    expect(item).toMatchObject({ kind: "auto", message: "tryon_result", state: "sent" });
    expect(item?.text).toEqual(expect.stringContaining("Vivek"));
    expect(item?.text).not.toContain("{{");
    expect(chat?.last_line).toBe(item?.text);
    const labels = (approvedTemplate("tryon_result_v2")?.buttons ?? []).flatMap((button) =>
      "label" in button ? [button.label] : [],
    );
    expect(item?.buttons).toEqual(labels);
  });

  it("moves up the list with each message, and once they write is like any other", async () => {
    await sendResult("m1");
    await sendResult("m2", later(5));
    expect(await listed()).toMatchObject([{ last_message_at: later(5).toISOString() }]);

    await writes("Can I book again?", later(10));
    expect(await listed("open")).toMatchObject([
      { state: "open", never_wrote: false, last_line: "Can I book again?", waiting_since: later(10).toISOString() },
    ]);
    // A message of ours after theirs leaves the chat where their words put it.
    await sendResult("m3", later(20));
    expect(await listed()).toMatchObject([
      {
        last_message_at: later(10).toISOString(),
        last_line: "Can I book again?",
        waiting_since: later(10).toISOString(),
      },
    ]);
  });

  it("is named by its kind where the words were not kept", async () => {
    await sendResult("m1");
    await env.DB.prepare("UPDATE outbound_messages SET text = NULL, buttons = NULL").run();
    const [chat] = await listed();
    expect(chat).toMatchObject({ last_line: null, last_message: "tryon_result" });
    expect(await opened(chat?.id ?? "")).toMatchObject([{ message: "tryon_result", text: null, buttons: [] }]);
  });

  it("leaves the list, and their messages their words, with their erasure", async () => {
    await sendResult("m1");
    await eraseByMobile(VIVEK);
    expect(await listed()).toEqual([]);
    expect(await env.DB.prepare("SELECT text, buttons FROM outbound_messages").first()).toEqual({
      text: null,
      buttons: null,
    });
  });

  it("keeps no words of one that went as they were erased", async () => {
    await sendResult("m1", NOW, () => eraseByMobile(VIVEK));
    expect(await env.DB.prepare("SELECT state, text, buttons FROM outbound_messages").first()).toEqual({
      state: "sent",
      text: null,
      buttons: null,
    });
    expect(await listed()).toEqual([]);
  });

  it("is given what each said with their data, and no chat of their own", async () => {
    await sendResult("m1");
    const held = (await readPersonData(env.DB, env.BACKUPS, "p1")) as Record<"messages" | "chats", { text: string }[]>;
    expect(held.messages).toMatchObject([{ kind: "tryon_result", text: expect.stringContaining("Vivek") as string }]);
    expect(held.chats).toEqual([]);
  });
});

describe("a login code", () => {
  const items = async () => {
    const [chat] = await listed();
    return chat === undefined ? [] : opened(chat.id);
  };

  beforeEach(async () => {
    useClock(NOW);
    build();
    // Only someone who has booked is sent one.
    await aVisit({ person_id: "p1" });
  });

  it("shows in the chat that it went, and never the code", async () => {
    await start("98100 00001");
    expect(lastCode()).toMatch(/^\d{6}$/);
    expect(await items()).toMatchObject([
      { kind: "auto", message: "login_code", text: "Login code sent", buttons: [] },
    ]);
    const { results } = await env.DB.prepare("SELECT * FROM chat_messages").all();
    expect(JSON.stringify(results)).not.toContain(lastCode());
    expect(await listed()).toMatchObject([{ never_wrote: true, last_line: "Login code sent" }]);
  });

  it("leaves nothing for a number of no client's", async () => {
    await start("98100 00007");
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM conversations").first()).toEqual({ n: 0 });
  });

  it("is no word of ours that answers the client", async () => {
    await writes("Where is my technician?", later(-30));
    await start("98100 00001");
    expect(lastCode()).not.toBe("");
    expect(await listed("open")).toMatchObject([
      { last_line: "Where is my technician?", waiting_since: later(-30).toISOString() },
    ]);
  });
});

describe("a change of number", () => {
  const confirmed = async () => {
    await env.DB.prepare(
      `INSERT INTO number_change_requests (id, person_id, created_at, new_mobile_e164, state, old_verified_at,
         new_verified_at)
       VALUES ('9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d', 'p1', ?1, ?2, 'awaiting_ops', ?1, ?1)`,
    )
      .bind(NOW.toISOString(), NEW_NUMBER)
      .run();
    const answer = await request(
      ops,
      "/api/number-changes/9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d/decision",
      {
        method: "POST",
        headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "confirm", reason: null }),
      },
      { CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() },
    );
    expect(answer.status).toBe(200);
  };

  it("takes a chat they never wrote in to the new number", async () => {
    await sendResult("m1");
    await confirmed();
    expect(await listed()).toMatchObject([{ mobile: NEW_NUMBER, person: { id: "p1" }, never_wrote: true }]);
  });

  it("leaves what they wrote on the old number, our next message opening their new one's", async () => {
    await writes("Hello", later(-30));
    await confirmed();
    expect(await listed()).toMatchObject([{ mobile: VIVEK, never_wrote: false }]);
    await sendResult("m1", later(5));
    expect((await listed()).map((chat) => [chat.mobile, chat.never_wrote])).toEqual([
      [VIVEK, false],
      [NEW_NUMBER, true],
    ]);
  });

  it("makes theirs a chat at the new number that was nobody's, and leaves the old number to whoever has it next", async () => {
    await env.DB.prepare(
      `INSERT INTO conversations (id, mobile_e164, state, opened_at, last_message_at, last_inbound_at, created_at,
         updated_at) VALUES ('cv-new', ?1, 'open', ?2, ?2, ?2, ?2, ?2)`,
    )
      .bind(NEW_NUMBER, later(-30).toISOString())
      .run();
    await sendResult("m1");
    await confirmed();
    expect(await listed()).toMatchObject([{ id: "cv-new", mobile: NEW_NUMBER, person: { id: "p1" } }]);

    await insertPerson("p3", VIVEK, "Rohan Das");
    await writes("Do you come to Noida?", later(60));
    const theirs = (await listed("open")).find((chat) => chat.mobile === VIVEK);
    expect(theirs).toMatchObject({ person: { id: "p3" }, last_line: "Do you come to Noida?" });
  });

  it("makes theirs a chat waiting at the new number that nobody wrote in", async () => {
    await insertPerson("p2", NEW_NUMBER, "Vivek");
    await env.DB.prepare(
      `INSERT INTO conversations (id, person_id, mobile_e164, state, opened_at, last_message_at, created_at, updated_at)
       VALUES ('cv-new', 'p2', ?1, 'closed', ?2, ?2, ?2, ?2)`,
    )
      .bind(NEW_NUMBER, NOW.toISOString())
      .run();
    await sendResult("m1");
    await confirmed();
    expect(await listed()).toMatchObject([{ id: "cv-new", mobile: NEW_NUMBER, person: { id: "p1" } }]);
  });

  const days = (n: number) => later(-n * 24 * 60);

  it("makes theirs what they wrote from it before, saved as someone new, and it still waits on us", async () => {
    await insertPerson("p2", NEW_NUMBER, "Vivek N");
    await writes("This is my new number", days(2), NEW_NUMBER);
    await sendResult("m1");
    await confirmed();
    expect(await listed()).toMatchObject([
      { mobile: NEW_NUMBER, person: { id: "p1" }, last_line: "This is my new number", state: "open" },
    ]);
    expect((await listed())[0]?.waiting_since).toBe(days(2).toISOString());
    expect((await opened((await listed())[0]?.id ?? "")).map((item) => item.kind)).toEqual(["in", "auto"]);
  });

  it("leaves their chat where it is, confirmed twice", async () => {
    await sendResult("m1");
    await confirmed();
    await env.DB.batch(chatsFollowNumber(env.DB, { personId: "p1", newMobileE164: NEW_NUMBER }, NOW));
    expect(await listed()).toMatchObject([{ mobile: NEW_NUMBER, person: { id: "p1" }, never_wrote: true }]);
  });

  it("keeps the chat there that Care have linked to them, alone", async () => {
    await writes("This is my new number", days(2), NEW_NUMBER);
    await env.DB.prepare("UPDATE conversations SET person_id = 'p1'").run();
    await sendResult("m1");
    await confirmed();
    expect(await listed()).toMatchObject([{ mobile: NEW_NUMBER, person: { id: "p1" }, state: "open" }]);
  });

  it.each([
    ["by a record that gave the number up, longer ago than a number rests", "p2", NEW_NUMBER, 100],
    ["by another client, who has since left the number", "p3", "+919810000009", 2],
  ])("keeps to whoever wrote it a chat there %s, and gives the client theirs", async (_, id, theirNumber, ago) => {
    await insertPerson(id, theirNumber, "Rohan Das");
    await writes("What does it cost?", days(ago), NEW_NUMBER);
    // Its task left the board while the chat was nobody's, and kept the number it came from.
    const chat = await env.DB.prepare("SELECT id FROM conversations WHERE mobile_e164 = ?1")
      .bind(NEW_NUMBER)
      .first("id");
    await writeRow(
      "task_exits",
      { id: "x1", task_group: "unanswered_chat", subject_id: String(chat), episode: "", how: "chat_replied" },
      { subject: NEW_NUMBER, facts: JSON.stringify({ mobile: NEW_NUMBER }), closed_at: days(ago).toISOString() },
    );
    await env.DB.prepare("UPDATE conversations SET person_id = ?1").bind(id).run();
    await sendResult("m1");
    await confirmed();
    expect(await env.DB.prepare("SELECT subject, facts FROM task_exits").first()).toEqual({
      subject: null,
      facts: null,
    });
    expect(await listed("open")).toEqual([]);
    expect(await listed()).toMatchObject([
      { mobile: NEW_NUMBER, person: { id: "p1" }, never_wrote: true },
      { person: { id }, state: "closed", last_line: "What does it cost?", waiting_since: null },
    ]);

    await writes("Hello", later(5), NEW_NUMBER);
    expect(await listed("open")).toMatchObject([{ person: { id: "p1" }, last_line: "Hello" }]);
  });

  it("starts a new chat for whoever writes from the number they left, and keeps theirs with them", async () => {
    await writes("What does it cost?", days(2));
    await confirmed();

    await writes("Who is this?", later(5));

    const [theirs, stranger] = [await listed("closed"), await listed("open")];
    expect(theirs).toMatchObject([{ person: { id: "p1" }, last_line: "What does it cost?", waiting_since: null }]);
    expect(stranger).toMatchObject([{ mobile: VIVEK, person: null, last_line: "Who is this?", state: "open" }]);
  });

  it("goes on in the same chat when they write from a second number of theirs", async () => {
    await writes("What does it cost?", days(2));
    await confirmed();
    await env.DB.prepare("INSERT INTO second_numbers (mobile_e164, person_id, added_at) VALUES (?1, 'p1', ?2)")
      .bind(VIVEK, NOW.toISOString())
      .run();

    await writes("Still me", later(5));

    expect(await listed("open")).toMatchObject([{ mobile: VIVEK, person: { id: "p1" }, last_line: "Still me" }]);
    expect(await listed("closed")).toEqual([]);
  });
});
