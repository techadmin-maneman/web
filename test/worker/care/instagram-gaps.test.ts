// What can go wrong between Instagram and Care's chats (docs/decisions/0414-instagram-in-the-inbox.md): a gap longer than
// one run reads, a run with no calls left, Meta refusing, a message nobody had seen when we replied, and a reply whose
// answer never came; and the cron's job over them. Every account, name, number and word is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { copyPhoto } from "../../../src/domain/care/chat-photos.ts";
import { HOUR_MS } from "../../../src/lib/durations.ts";
import { createLogger } from "../../../src/log.ts";
import { CRON_JOBS } from "../../../src/scheduled/cron.ts";
import { runCronJobs } from "../../../src/scheduled/cron-runner.ts";
import { createInstagram, type InstagramProvider } from "../../../src/providers/instagram.ts";
import type { SendResult } from "../../../src/providers/messaging/index.ts";
import { jpegOf } from "../cards.ts";
import { captureLogs, fakeDependencies, LOCAL_CONFIG, markDatabase, NOW, request } from "../helpers.ts";
import { ago, chatId, chatOf, instagram, linkedAgo, message, ops, posted, take, thread } from "./instagram-fixtures.ts";

beforeEach(async () => {
  captureLogs();
  await markDatabase();
});

const readTo = () => env.DB.prepare("SELECT read_at FROM instagram_reads").first<string>("read_at");
const filed = async () => await env.DB.prepare("SELECT COUNT(*) AS n FROM chat_messages").first<number>("n");
/** Someone's chat whose one message came this many minutes ago. */
const other = (n: number, minutes: number) =>
  chatOf([message(`m${String(n)}`, minutes)], { accountId: String(n), name: `a${String(n)}` });

describe("a gap", () => {
  beforeEach(async () => {
    await linkedAgo(6000);
    await env.DB.prepare("UPDATE instagram_reads SET read_at = ?1").bind(ago(3000).toISOString()).run();
  });

  const GAP = ago(3000).toISOString();

  it("is read back to where it began, a page after another, whatever came since", async () => {
    const { provider, read } = instagram([1, 2, 3, 4, 5, 6, 60].map((n) => [other(n, n * 60)]));
    expect(await take(provider)).toEqual({ state: "read", filed: 6 });
    expect(read).toEqual([null, "1", "2", "3", "4", "5", "6"]);
    expect(await readTo()).toBe(NOW.toISOString());
  });

  it("with more in it than one run files is filed the oldest first, and goes on until none is left", async () => {
    const { provider } = instagram([Array.from({ length: 60 }, (_, at) => other(at + 1, at + 1))]);
    expect(await take(provider)).toEqual({ state: "behind", filed: 50, since: ago(3010) });
    expect(await env.DB.prepare("SELECT MAX(sent_at) AS at FROM chat_messages").first("at")).toBe(
      ago(11).toISOString(),
    );
    expect(await readTo()).toBe(GAP);
    expect(await take(provider)).toEqual({ state: "read", filed: 10 });
    expect(await readTo()).toBe(NOW.toISOString());
  });

  it("longer than one run reads is said to be, and what came last is filed", async () => {
    const { provider, read } = instagram(Array.from({ length: 22 }, (_, at) => [other(at + 1, at + 1)]));
    expect(await take(provider)).toEqual({ state: "behind", filed: 20, since: ago(3010) });
    expect(read).toHaveLength(20);
    expect(await readTo()).toBe(GAP);
  });

  it("is read for as long as a run may, and a page at least", async () => {
    const { provider, read } = instagram([1, 2, 3].map((n) => [other(n, n * 60)]));
    expect(await take(provider, { isLate: () => true })).toEqual({ state: "behind", filed: 1, since: ago(3010) });
    read.length = 0;
    expect(await take(provider, { isLate: () => read.length > 1 })).toMatchObject({ state: "behind", filed: 1 });
    expect(await readTo()).toBe(GAP);
  });

  it("is read from its latest again where Meta refused a page of it, with what was read before that filed", async () => {
    const { provider, read } = instagram([1, 2, 3].map((n) => [other(n, n * 60)]));
    const refusing: InstagramProvider = {
      ...provider,
      chats: (after) => (after === "2" ? Promise.resolve({ ok: false, detail: "400 100" }) : provider.chats(after)),
    };
    expect(await take(refusing)).toEqual({ state: "refused", detail: "400 100" });
    expect([await filed(), await readTo()]).toEqual([2, GAP]);
    read.length = 0;
    expect(await take(provider)).toEqual({ state: "read", filed: 1 });
    expect(read[0]).toBeNull();
  });

  it("is left as it was by a run with no calls for it, and read in part by one with too few", async () => {
    const { provider } = instagram([1, 2, 3].map((n) => [other(n, n * 60)]));
    expect(await take(provider, { calls: 0 })).toEqual({ state: "no_calls" });
    expect(await take(provider, { calls: 2 })).toEqual({ state: "behind", filed: 2, since: ago(3010) });
    expect(await readTo()).toBe(GAP);
    expect(await take(provider)).toEqual({ state: "read", filed: 1 });
  });
});

describe("messages of ours", () => {
  const to = (n: number, messages: Parameters<typeof chatOf>[0]) =>
    chatOf(messages, { accountId: String(n), name: `a${String(n)}` });
  const asked = (n: number, minutes: number) =>
    message(`ours-${String(n)}`, minutes, { ours: true, text: "Saw your comment. Want to know more?" });

  beforeEach(() => linkedAgo(60));

  // Sent to everyone who commented on a reel, sixty of them took every place in a run, each run, and were filed nowhere.
  it("to people who never wrote hold up nobody who did", async () => {
    const sent = Array.from({ length: 60 }, (_, at) => to(at + 1, [asked(at + 1, 8)]));
    const { provider } = instagram([[...sent, to(99, [message("theirs", 4)])]]);
    expect(await take(provider)).toEqual({ state: "read", filed: 1 });
  });

  it("are filed once somebody answers, before what they answered with", async () => {
    const sent = Array.from({ length: 60 }, (_, at) =>
      to(at + 1, [asked(at + 1, 8), message(`theirs-${String(at + 1)}`, 5, { text: "Yes" })]),
    );
    const { provider } = instagram([sent]);
    expect(await take(provider)).toMatchObject({ state: "behind", filed: 50 });
    expect(await take(provider)).toMatchObject({ state: "behind", filed: 50 });
    expect(await take(provider)).toEqual({ state: "read", filed: 20 });
    const one = await env.DB.prepare(
      `SELECT m.direction, m.text FROM chat_messages m JOIN conversations c ON c.id = m.conversation_id
       WHERE c.instagram_name = 'a7' ORDER BY m.sent_at`,
    ).all();
    expect(one.results.map(({ direction }) => direction)).toEqual(["out", "in"]);
  });
});

describe("a message of ours answered long after", () => {
  it("is filed above their answer, from the day we were linked, and leaves the chat waiting on us", async () => {
    await linkedAgo(60 * 24 * 3);
    const before = message("before", 60 * 24 * 5, { ours: true, text: "From before we were linked" });
    const sent = message("ours-1", 60 * 24, { ours: true, text: "Saw your comment. Want to know more?" });
    expect(await take(instagram([[chatOf([before, sent])]]).provider)).toEqual({ state: "read", filed: 0 });
    const said = message("theirs-1", 4, { text: "Yes" });
    expect(await take(instagram([[chatOf([before, sent, said])]]).provider)).toEqual({ state: "read", filed: 2 });
    const { conversation, items } = await thread();
    expect(items.map(({ text }) => text)).toEqual(["Saw your comment. Want to know more?", "Yes"]);
    expect(conversation).toMatchObject({ state: "open", waiting_since: ago(4).toISOString() });
  });
});

describe("a chat no longer kept", () => {
  it("is not filled again with what we said in it, archived or let go a year on", async () => {
    await linkedAgo(60 * 24 * 500);
    const old = message("old", 60 * 24 * 400, { ours: true, text: "Come and see us" });
    const recent = message("recent", 60 * 24 * 300, { ours: true, text: "We have moved" });
    const said = message("theirs-1", 4, { text: "Hello again" });
    expect(await take(instagram([[chatOf([old, recent, said])]]).provider)).toMatchObject({ filed: 2 });
    expect((await thread()).items.map(({ text }) => text)).toEqual(["We have moved", "Hello again"]);
  });
});

describe("a message filed after we replied", () => {
  const reply = async (minutes: number) =>
    posted(
      `/api/conversations/${await chatId()}/replies`,
      { text: "Gurgaon, Delhi and Noida." },
      ops(instagram([], { ok: true, providerMessageId: `ours-${String(minutes)}` }).provider, ago(minutes)),
    );
  const waiting = async () => (await thread()).conversation.waiting_since;

  beforeEach(async () => {
    await linkedAgo(60);
    await take(instagram([[chatOf([message("m1", 9)])]]).provider);
  });

  it("waits on us from when it came, though it was sent before the reply, as nobody had seen it", async () => {
    await reply(3);
    expect(await waiting()).toBeNull();
    const unseen = message("m2", 4, { text: "And what does it cost?" });
    await take(instagram([[chatOf([message("m1", 9), unseen])]]).provider);
    expect((await thread()).conversation).toMatchObject({ state: "open", waiting_since: NOW.toISOString() });
    // Answered once it is seen, it waits no more.
    await reply(-1);
    expect(await waiting()).toBeNull();
  });

  // The run reads Meta for a second or more: a reply can go after it began, before what it read is filed.
  it("waits on us where the reply went while it was being read", async () => {
    await reply(-0.5);
    const unseen = message("m2", 1, { text: "And what does it cost?" });
    await take(instagram([[chatOf([message("m1", 9), unseen])]]).provider);
    expect(await waiting()).toBe(new Date(ago(-0.5).getTime() + 1).toISOString());
  });

  it("does not wait where it was answered in Instagram's own app, which showed it", async () => {
    const asked = message("m2", 5, { text: "And what does it cost?" });
    const answered = message("m3", 4, { ours: true, text: "From Rs. 25,000" });
    await take(instagram([[chatOf([message("m1", 9), asked, answered])]]).provider);
    expect((await thread()).conversation).toMatchObject({ state: "waiting", waiting_since: null });
  });

  it("waits from when it was sent where the reply went before it, and not at all where one given there came after", async () => {
    await reply(6);
    const asked = message("m2", 4, { text: "And what does it cost?" });
    await take(instagram([[chatOf([message("m1", 9), asked])]]).provider);
    expect(await waiting()).toBe(ago(4).toISOString());
    const answered = message("m3", 3, { ours: true, text: "From Rs. 25,000" });
    await take(instagram([[chatOf([message("m1", 9), asked, answered])]]).provider);
    expect(await waiting()).toBeNull();
    // Given late by Instagram, after the answer that followed it there.
    const late = message("m4", 3.5, { text: "With the fitting?" });
    await take(instagram([[chatOf([message("m1", 9), asked, late, answered])]]).provider);
    expect(await waiting()).toBeNull();
  });

  it("takes no place from one sent after it, filed before", async () => {
    await env.DB.prepare(
      `CREATE TRIGGER one_refused BEFORE INSERT ON chat_messages WHEN NEW.provider_message_id = 'm2'
       BEGIN SELECT RAISE(ABORT, 'refused'); END`,
    ).run();
    const chats = [[chatOf([message("m1", 9), message("m2", 8), message("m3", 2)])]];
    await expect(take(instagram(chats).provider)).rejects.toThrow("could not be filed");
    expect(await waiting()).toBe(ago(2).toISOString());
    await env.DB.prepare("DROP TRIGGER one_refused").run();
    await take(instagram(chats).provider);
    expect(await waiting()).toBe(ago(2).toISOString());
  });
});

describe("a reply whose answer never came", () => {
  const timedOut: SendResult = { ok: false, transient: true, unconfirmed: true, detail: "no answer in 15 s" };
  const reply = async (text: string) =>
    posted(`/api/conversations/${await chatId()}/replies`, { text }, ops(instagram([], timedOut).provider, ago(5)));
  const replies = async () =>
    (await thread()).items.filter(({ kind }) => kind === "out").map(({ text, delivery }) => [text, delivery]);

  beforeEach(async () => {
    await linkedAgo(60);
    await take(instagram([[chatOf([message("m1", 9)])]]).provider);
  });

  it("may have gone, so the chat says so and waits on us still", async () => {
    expect((await reply("Yes, you can")).status).toBe(200);
    expect(await replies()).toEqual([["Yes, you can", "unconfirmed"]]);
    expect((await thread()).conversation.waiting_since).not.toBeNull();
  });

  it("stands as sent once Instagram gives it back, and once only", async () => {
    await reply("Yes, you can");
    const back = message("ig-1", 5, { ours: true, text: "Yes, you can" });
    await take(instagram([[chatOf([message("m1", 9), back])]]).provider);
    expect(await replies()).toEqual([["Yes, you can", "sent"]]);
    expect((await thread()).conversation.waiting_since).toBeNull();
    // Said again, it is an answer of its own.
    const again = message("ig-2", 4, { ours: true, text: "Yes, you can" });
    await take(instagram([[chatOf([message("m1", 9), back, again])]]).provider);
    expect(await replies()).toHaveLength(2);
  });
});

describe("a reply that never went", () => {
  it("is not the same words sent from Instagram's own app days later", async () => {
    await linkedAgo(60 * 24 * 9);
    await env.DB.prepare("UPDATE instagram_reads SET read_at = linked_at").run();
    const asked = message("m1", 60 * 24 * 4 + 30);
    await take(instagram([[chatOf([asked])]]).provider);
    const lost: SendResult = { ok: false, transient: true, unconfirmed: true, detail: "no answer in 15 s" };
    const then = ago(60 * 24 * 4);
    await posted(
      `/api/conversations/${await chatId()}/replies`,
      { text: "Yes" },
      ops(instagram([], lost).provider, then),
    );
    const there = message("ig-1", 5, { ours: true, text: "Yes" });
    await take(instagram([[chatOf([asked, there])]]).provider);
    const ours = (await thread()).items.filter(({ kind }) => kind === "out");
    expect(ours.map(({ author, delivery }) => [author, delivery])).toEqual([
      [expect.any(String), "unconfirmed"],
      ["instagram", "sent"],
    ]);
  });
});

describe("the cron's job", () => {
  const job = CRON_JOBS.filter(({ name }) => name === "instagram");
  const run = async (provider: InstagramProvider, calls = 40, now = () => NOW) => {
    const deps = fakeDependencies({ instagram: provider, now });
    const config = {
      ...LOCAL_CONFIG,
      settings: { ...LOCAL_CONFIG.settings, instagram: { token: "page-token", accounts: "everyone" as const } },
    };
    await runCronJobs(job, { env, deps, config, log: createLogger(), calls });
    return deps.alerts;
  };
  const open = () =>
    env.DB.prepare("SELECT COUNT(*) AS n FROM alerts WHERE key = 'instagram_unread' AND resolved_at IS NULL").first(
      "n",
    );
  const down: InstagramProvider = {
    ...instagram([]).provider,
    chats: () => Promise.resolve({ ok: false, detail: "401 190" }),
  };

  it("tells ops once ten reads in a row are refused, which a run with no calls neither counts nor ends", async () => {
    for (let times = 0; times < 9; times += 1) expect(await run(down)).toEqual([]);
    expect(await run(down, 0)).toEqual([]);
    expect(await run(down)).toEqual([expect.stringContaining("401 190") as string]);
    await run(down, 0);
    expect(await open()).toBe(1);
    await run(instagram([[]]).provider);
    expect(await open()).toBe(0);
  });

  it("reads for half of the run's time at most, the other jobs' calls waiting on it", async () => {
    await linkedAgo(6000);
    await env.DB.prepare("UPDATE instagram_reads SET read_at = linked_at").run();
    let seconds = 0;
    const { provider, read } = instagram(Array.from({ length: 12 }, (_, at) => [other(at + 1, at + 1)]));
    const slow: InstagramProvider = {
      ...provider,
      chats: (after) => {
        seconds += 6;
        return provider.chats(after);
      },
    };
    await run(slow, 40, () => new Date(NOW.getTime() + seconds * 1000));
    expect(read).toHaveLength(3);
  });

  it("tells ops too where ten reads in a row leave some of what came unfiled, until one leaves none", async () => {
    await linkedAgo(60);
    await env.DB.prepare("UPDATE instagram_reads SET read_at = linked_at").run();
    const chats = Array.from({ length: 22 }, (_, at) => [other(at + 1, at + 1)]);
    for (let times = 0; times < 9; times += 1) expect(await run(instagram(chats).provider)).toEqual([]);
    expect(await run(instagram(chats).provider)).toEqual([expect.stringContaining("still filing what came since")]);
    await run(instagram(chats.slice(0, 5)).provider);
    expect(await open()).toBe(0);
  });
});

describe("a photograph on Instagram", () => {
  const JPEG = jpegOf(800, 600);
  const givenBy = (hops: Readonly<Record<string, string>>) => {
    const asked: string[] = [];
    const fetch = (url: string) => {
      asked.push(url);
      const onTo = hops[url];
      return Promise.resolve(
        onTo === undefined ? new Response(JPEG) : new Response(null, { status: 302, headers: { Location: onTo } }),
      );
    };
    const deps = { fetch: fetch as unknown as typeof globalThis.fetch, log: createLogger() };
    return { provider: createInstagram("page-token", deps), asked };
  };
  const FIRST = "https://lookaside.fbsbx.com/1";

  it("is followed from one of Meta's hosts to another, and to nobody else's", async () => {
    const onward = givenBy({ [FIRST]: "https://scontent.cdninstagram.com/1.jpg" });
    expect(await onward.provider.readPhoto(FIRST)).toMatchObject({ ok: true });
    const away = givenBy({ [FIRST]: "https://example.org/1.jpg" });
    expect(await away.provider.readPhoto(FIRST)).toEqual({ ok: false, gone: true });
    expect(away.asked).toEqual([FIRST]);
  });

  it("is copied by Instagram's own reader, never WhatsApp's", async () => {
    await linkedAgo(60);
    await take(instagram([[chatOf([message("m1", 5, { text: "Sent a photo", photoUrl: FIRST })])]]).provider);
    const id = await env.DB.prepare("SELECT id FROM chat_photos").first<string>("id");
    const { provider, asked } = givenBy({});
    const givers = fakeDependencies({ instagram: provider });
    await copyPhoto({ db: env.DB, bucket: env.CLIENT_PHOTOS }, givers, id ?? "", NOW);
    expect(asked).toEqual([FIRST]);
    expect(await env.DB.prepare("SELECT state FROM chat_photos").first("state")).toBe("kept");
  });
});

describe("an account with no name", () => {
  it("is given as one on Care's board, never by the key its chat is kept under", async () => {
    await linkedAgo(60 * 24);
    await take(instagram([[chatOf([message("m1", 8)], { name: "" })]]).provider);
    const board = await (
      await request(ops(instagram([]).provider, new Date(NOW.getTime() + 5 * HOUR_MS)), "/api/tasks")
    ).json<{ groups: { group: string; tasks: { facts: object }[] }[] }>();
    expect(board.groups.find(({ group }) => group === "unanswered_chat")?.tasks[0]?.facts).toMatchObject({
      instagram: "",
    });
  });
});
