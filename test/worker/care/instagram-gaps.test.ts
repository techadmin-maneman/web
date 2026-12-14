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

const reads = () => env.DB.prepare("SELECT read_at, rest_after, rest_since FROM instagram_reads").first();
const filed = async () => await env.DB.prepare("SELECT COUNT(*) AS n FROM chat_messages").first<number>("n");
/** Someone's chat whose one message came this many minutes ago. */
const other = (n: number, minutes: number) =>
  chatOf([message(`m${String(n)}`, minutes)], { accountId: String(n), name: `a${String(n)}` });

describe("a gap", () => {
  beforeEach(async () => {
    await linkedAgo(6000);
    await env.DB.prepare("UPDATE instagram_reads SET read_at = ?1").bind(ago(3000).toISOString()).run();
  });

  it("longer than one run reads is gone on with by the next, what came since read first", async () => {
    const pages = [1, 2, 3, 4, 5, 6, 60].map((n) => [other(n, n * 60)]);
    const { provider, read } = instagram(pages);
    expect(await take(provider)).toEqual({ state: "read", filed: 4, rest: true });
    expect(await reads()).toEqual({ read_at: NOW.toISOString(), rest_after: "4", rest_since: ago(3010).toISOString() });
    read.length = 0;
    expect(await take(provider)).toEqual({ state: "read", filed: 2, rest: false });
    // The latest page first, which the last run read to; then on from where it stopped, back to the gap's own start.
    expect(read).toEqual([null, "4", "5", "6"]);
    expect(await reads()).toEqual({ read_at: NOW.toISOString(), rest_after: null, rest_since: null });
    expect(await filed()).toBe(6);
  });

  it("on top of another is gone on with from the newer's page, as far back as the older went, four pages a run", async () => {
    const { provider, read } = instagram([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 60].map((n) => [other(n, n * 60)]));
    await take(provider);
    // Down again for five hours before the rest was read.
    await env.DB.prepare("UPDATE instagram_reads SET read_at = ?1").bind(ago(290).toISOString()).run();
    expect(await take(provider)).toMatchObject({ rest: true });
    expect(await reads()).toEqual({ read_at: NOW.toISOString(), rest_after: "4", rest_since: ago(3010).toISOString() });
    read.length = 0;
    expect(await take(provider)).toEqual({ state: "read", filed: 3, rest: true });
    expect(read).toEqual([null, "4", "5", "6"]);
    expect(await take(provider)).toEqual({ state: "read", filed: 3, rest: true });
    expect(await take(provider)).toEqual({ state: "read", filed: 0, rest: false });
    expect(await filed()).toBe(10);
  });

  it("is gone on with from the latest again where Meta refuses the rest, whose mark may have gone stale", async () => {
    const pages = [1, 2, 3, 4, 5].map((n) => [other(n, n * 60)]);
    const { provider } = instagram(pages);
    await take(provider);
    const stale: InstagramProvider = {
      ...provider,
      chats: (after) => (after === null ? provider.chats(null) : Promise.resolve({ ok: false, detail: "400 100" })),
    };
    expect(await take(stale)).toEqual({ state: "refused", detail: "400 100" });
    expect(await reads()).toEqual({ read_at: ago(3010).toISOString(), rest_after: null, rest_since: null });
    expect(await take(provider)).toMatchObject({ filed: 0, rest: true });
    expect(await take(provider)).toMatchObject({ filed: 1, rest: false });
    expect(await filed()).toBe(5);
  });

  it("is left as it was by a run with no calls for it, and gone on with by one with a few", async () => {
    const { provider } = instagram([1, 2, 3].map((n) => [other(n, n * 60)]));
    const before = await reads();
    expect(await take(provider, { calls: 0 })).toEqual({ state: "no_calls" });
    expect(await reads()).toEqual(before);
    expect(await take(provider, { calls: 2 })).toEqual({ state: "read", filed: 2, rest: true });
    expect(await take(provider)).toEqual({ state: "read", filed: 1, rest: false });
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

describe("the cron's job", () => {
  const job = CRON_JOBS.filter(({ name }) => name === "instagram");
  const run = async (provider: InstagramProvider, calls = 40) => {
    const deps = fakeDependencies({ instagram: provider });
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
