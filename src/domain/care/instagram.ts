// Our Instagram account's messages in Care's chats (docs/decisions/0414-instagram-in-the-inbox.md): read from Instagram
// each minute, filed as a WhatsApp message is, once each, and only those sent since our account was linked. An answer
// given in Instagram's own app is ours, and takes the chat off those waiting on us. Whoever writes there has given no
// number, so Care link the account to a client or save it as someone new (./instagram-client.ts).

import { INSTAGRAM, type InstagramSettings } from "../../config/instagram.ts";
import type { CallBudget } from "../../lib/call-budget.ts";
import { MINUTE_MS } from "../../lib/durations.ts";
import type { Logger } from "../../log.ts";
import { instagramKey } from "../../lib/instagram-account.ts";
import { IN_INSTAGRAM } from "../../policy/instagram.ts";
import { UNCONFIRMED } from "../../policy/message-refusals.ts";
import type { InstagramChat, InstagramMessage, InstagramProvider } from "../../providers/instagram.ts";
import { lostWhoWroteInChat } from "../attribution/lost-again.ts";
import { fileInbound } from "./file-inbound.ts";

/** How far behind the last read the next one looks again: a message can be given late, and one filed is filed once. */
const LOOK_BACK_MS = 10 * MINUTE_MS;
/** How old an answer of ours is before it is filed as one given in Instagram: the console's own is filed as it goes. */
const OURS_AFTER_MS = 2 * MINUTE_MS;
/** The most pages one run reads: what a gap leaves past them, the next goes on with. */
const PAGES_PER_RUN = 4;
/** The most photographs one run copies as they come; the cron asks for the rest. */
const COPIED_PER_RUN = 2;

interface Context {
  readonly db: D1Database;
  readonly instagram: InstagramProvider;
  readonly accounts: InstagramSettings["accounts"];
  readonly budget: CallBudget;
  readonly now: Date;
  readonly copyPhoto: (photoId: string) => Promise<void>;
  readonly log: Logger;
}

type Taken =
  /** `rest` says that more came after a gap than one run reads: the next goes on with it. */
  | { readonly state: "read"; readonly filed: number; readonly rest: boolean }
  /** The run had no calls left for it: nothing is known of Meta, and the next reads the same. */
  | { readonly state: "no_calls" }
  | { readonly state: "refused"; readonly detail: string };

interface Reads {
  readonly linked_at: string;
  readonly read_at: string;
  readonly rest_after: string | null;
  readonly rest_since: string | null;
}

/** When our account was linked and last read, and what a gap left to read; linked now, at the first read. */
async function readsOf(db: D1Database, now: Date): Promise<Reads> {
  const at = now.toISOString();
  const [, row] = await db.batch<Reads>([
    db
      .prepare(
        "INSERT INTO instagram_reads (account_id, linked_at, read_at) VALUES (?1, ?2, ?2) ON CONFLICT DO NOTHING",
      )
      .bind(INSTAGRAM.accountId, at),
    db
      .prepare("SELECT linked_at, read_at, rest_after, rest_since FROM instagram_reads WHERE account_id = ?1")
      .bind(INSTAGRAM.accountId),
  ]);
  return row?.results[0] ?? { linked_at: at, read_at: at, rest_after: null, rest_since: null };
}

interface Pages {
  readonly chats: readonly InstagramChat[];
  readonly pages: number;
  /** How many chats and messages came in an answer we cannot read. */
  readonly unread: number;
  /** The page to go on from; null once they are read back to the instant asked for. */
  readonly after: string | null;
  /** Why it stopped short of that, where it was not for the pages one run reads. */
  readonly stopped: Exclude<Taken, { readonly state: "read" }> | null;
}

/** The chats that moved since `since`, the latest first, from the page after `from`; at most `most` pages of them. */
async function pagesBack(
  { instagram, budget }: Context,
  { from, since, most }: { readonly from: string | null; readonly since: Date; readonly most: number },
): Promise<Pages> {
  const chats: InstagramChat[] = [];
  let unread = 0;
  let after = from;
  for (let page = 0; page < most; page += 1) {
    const soFar = { chats, unread, pages: page, after };
    if (!budget.spend(1)) return { ...soFar, stopped: { state: "no_calls" } };
    const read = await instagram.chats(after);
    if (!read.ok) return { ...soFar, stopped: { state: "refused", detail: read.detail } };
    chats.push(...read.chats);
    const moved = read.chats.filter(({ movedAt }) => movedAt >= since);
    unread += read.unread + moved.reduce((sum, chat) => sum + chat.unread, 0);
    after = read.after;
    const oldest = read.chats.at(-1);
    if (after === null || (oldest !== undefined && oldest.movedAt < since))
      return { chats, unread, pages: page + 1, after: null, stopped: null };
  }
  return { chats, unread, pages: most, after, stopped: null };
}

/** What is left to read after a gap: the page to go on from, and how far back. */
interface Rest {
  readonly after: string;
  readonly since: string;
}

/**
 * What came since `since`, then what an earlier run left. One gap on another is read again from the newer one's page, as
 * far back as the older went. Meta refusing the rest alone may be its mark gone stale, so `again` is said: the next run
 * starts from the latest, back to where the rest went.
 */
async function newAndRest(context: Context, since: Date, left: Rest | null) {
  const fresh = await pagesBack(context, { from: null, since, most: PAGES_PER_RUN });
  if (fresh.pages === 0) return { ...fresh, rest: left, again: false };
  if (fresh.after !== null)
    return { ...fresh, rest: { after: fresh.after, since: left?.since ?? since.toISOString() }, again: false };
  if (left === null) return { ...fresh, rest: null, again: false };
  const room = { from: left.after, since: new Date(left.since), most: PAGES_PER_RUN - fresh.pages };
  const older = await pagesBack(context, room);
  return {
    chats: [...fresh.chats, ...older.chats],
    unread: fresh.unread + older.unread,
    pages: fresh.pages + older.pages,
    rest: older.after === null ? null : { after: older.after, since: left.since },
    again: older.stopped?.state === "refused",
    stopped: older.stopped,
  };
}

type Waiting = InstagramMessage & { readonly key: string };
type Photo = { readonly id: string; readonly url: string };

/** The messages of these not in a chat yet, the oldest first. */
async function notFiled(db: D1Database, messages: readonly Waiting[]): Promise<Waiting[]> {
  if (messages.length === 0) return [];
  const { results } = await db
    .prepare(
      "SELECT provider_message_id AS id FROM chat_messages WHERE provider_message_id IN (SELECT value FROM json_each(?1))",
    )
    .bind(JSON.stringify(messages.map(({ id }) => id)))
    .all<{ id: string }>();
  const filed = new Set(results.map(({ id }) => id));
  return messages.filter(({ id }) => !filed.has(id)).sort((one, other) => one.at.getTime() - other.at.getTime());
}

/** An answer given in Instagram's own app, in the chat it was given in: nothing waits on us there until they write again. */
async function fileOurs(db: D1Database, message: Waiting): Promise<boolean> {
  const at = message.at.toISOString();
  const [, filed] = await db.batch([
    // One of the console's whose answer never came: Instagram has it, so it went.
    db
      .prepare(
        `UPDATE chat_messages SET provider_message_id = ?2, delivery = 'sent', failure = NULL
         WHERE id = (SELECT m.id FROM chat_messages m JOIN conversations c ON c.id = m.conversation_id
             WHERE c.mobile_e164 = ?1 AND m.direction = 'out' AND m.failure LIKE '${UNCONFIRMED}%' AND trim(m.text) = ?3
             ORDER BY m.sent_at LIMIT 1)
           AND NOT EXISTS (SELECT 1 FROM chat_messages had WHERE had.provider_message_id = ?2)`,
      )
      .bind(message.key, message.id, message.text),
    db
      .prepare(
        `INSERT INTO chat_messages (id, conversation_id, direction, author, text, provider_message_id, sent_at,
           created_at, delivery)
         SELECT ?1, id, 'out', ?3, ?4, ?5, ?6, ?6, 'sent' FROM conversations WHERE mobile_e164 = ?2
         ON CONFLICT DO NOTHING`,
      )
      .bind(crypto.randomUUID(), message.key, IN_INSTAGRAM, message.text, message.id, at),
    db
      .prepare(
        `UPDATE conversations SET last_message_at = MAX(last_message_at, ?2), updated_at = ?2,
           state = CASE WHEN state = 'open' AND COALESCE(last_inbound_at, '') <= ?2 THEN 'waiting' ELSE state END
         WHERE mobile_e164 = ?1`,
      )
      .bind(message.key, at),
  ]);
  return filed?.meta.changes === 1;
}

/** Their accounts' names as they are now, on the chats we have with them. */
const namesKept = (db: D1Database, chats: readonly InstagramChat[]): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE conversations SET instagram_name = n.name
       FROM (SELECT json_extract(value, '$.key') AS key, json_extract(value, '$.name') AS name FROM json_each(?1)) n
       WHERE conversations.mobile_e164 = n.key AND n.name <> '' AND conversations.instagram_name IS NOT n.name`,
    )
    .bind(JSON.stringify(chats.map(({ accountId, name }) => ({ key: instagramKey(accountId), name }))));

/** One message filed in its chat, whoever wrote a lead again where they were lost; false for one filed before. */
async function fileOne({ db, now }: Context, message: Waiting, photo: Photo | null): Promise<boolean> {
  if (message.ours) return fileOurs(db, message);
  const { key: mobileE164, text, id: providerMessageId, at } = message;
  if (!(await fileInbound(db, { mobileE164, text, providerMessageId, at, photo, filedAt: now }))) return false;
  await lostWhoWroteInChat(db, mobileE164, now.toISOString()).run();
  return true;
}

/** Each message in turn, one that fails holding up none after it; the first few photographs copied as they come. */
async function fileAll(context: Context, messages: readonly Waiting[]) {
  let [filed, failed, copied] = [0, 0, 0];
  for (const message of messages) {
    const photo = message.ours || message.photoUrl === null ? null : { id: crypto.randomUUID(), url: message.photoUrl };
    try {
      if (!(await fileOne(context, message, photo))) continue;
    } catch (error) {
      failed += 1;
      context.log.warn("instagram_message_not_filed", { reason: error instanceof Error ? error.name : "unknown" });
      continue;
    }
    filed += 1;
    if (photo === null || copied >= COPIED_PER_RUN || !context.budget.spend(1)) continue;
    copied += 1;
    await context.copyPhoto(photo.id);
  }
  return { filed, failed };
}

/** Files what came on Instagram since the last read, and goes on with what a gap left. */
export async function takeInstagram(context: Context): Promise<Taken> {
  const { db, accounts, now, log } = context;
  const reads = await readsOf(db, now);
  const since = new Date(Math.max(Date.parse(reads.linked_at), Date.parse(reads.read_at) - LOOK_BACK_MS));
  const { rest_after: after, rest_since: restSince } = reads;
  const left = after === null || restSince === null ? null : { after, since: restSince };
  const read = await newAndRest(context, since, left);
  // Nothing was read: the marks stay where they were.
  if (read.pages === 0) return read.stopped ?? { state: "read", filed: 0, rest: left !== null };
  if (read.unread > 0) log.warn("instagram_not_understood", { count: read.unread });
  const chats = read.chats.filter(({ name }) => accounts === "everyone" || accounts.includes(name));
  const ripe = now.getTime() - OURS_AFTER_MS;
  const from = new Date(Math.min(since.getTime(), Date.parse(left?.since ?? since.toISOString())));
  const came = chats.flatMap(({ accountId, messages }) =>
    messages
      .filter(({ at, ours }) => at > from && (!ours || at.getTime() <= ripe))
      .map((message) => ({ ...message, key: instagramKey(accountId) })),
  );
  const { filed, failed } = await fileAll(context, await notFiled(db, came));
  await namesKept(db, chats).run();
  // The marks left where they were, the next run reads those again, the rest being in their chats already; and the job is
  // failed, which ops are told of as they are of any.
  if (failed > 0) throw new Error(`${String(failed)} of Instagram's messages could not be filed`);
  const rest = read.again ? null : read.rest;
  await db
    .prepare("UPDATE instagram_reads SET read_at = ?2, rest_after = ?3, rest_since = ?4 WHERE account_id = ?1")
    .bind(
      INSTAGRAM.accountId,
      read.again && left !== null ? left.since : now.toISOString(),
      rest?.after ?? null,
      rest?.since ?? null,
    )
    .run();
  return read.stopped?.state === "refused" ? read.stopped : { state: "read", filed, rest: read.rest !== null };
}
