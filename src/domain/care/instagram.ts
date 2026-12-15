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
import { CHAT_ARCHIVE_MONTHS, monthsBefore } from "../../policy/retention.ts";
import type { InstagramChat, InstagramMessage, InstagramProvider } from "../../providers/instagram.ts";
import { lostWhoWroteInChat } from "../attribution/lost-again.ts";
import { fileInbound } from "./file-inbound.ts";

/** How far behind the last read the next one looks again: a message can be given late, and one filed is filed once. */
const LOOK_BACK_MS = 10 * MINUTE_MS;
/** How old an answer of ours is before it is filed as one given in Instagram: the console's own is filed as it goes. */
const OURS_AFTER_MS = 2 * MINUTE_MS;
/** How far Instagram's time for a reply of the console's can be from ours. */
const SAME_REPLY_MS = 5 * MINUTE_MS;
/** The most pages one run reads, of 25 chats: half of what the minute's jobs may ask of every vendor. */
const PAGES_PER_RUN = 20;
/** The most messages one run files, the oldest first: each takes up to ten of the thousand statements a run may send. */
const FILED_PER_RUN = 50;
/** The most photographs one run copies as they come; the cron asks for the rest. */
const COPIED_PER_RUN = 2;

interface Context {
  readonly db: D1Database;
  readonly instagram: InstagramProvider;
  readonly accounts: InstagramSettings["accounts"];
  readonly budget: CallBudget;
  readonly now: Date;
  /** Whether the run has read for as long as it may: the minute's other jobs need the rest of its time. */
  readonly isLate: () => boolean;
  readonly copyPhoto: (photoId: string) => Promise<void>;
  readonly log: Logger;
}

type Taken =
  | { readonly state: "read"; readonly filed: number }
  /** More came since the last whole read than one run takes: the next reads back as far, and files what is left. */
  | { readonly state: "behind"; readonly filed: number; readonly since: Date }
  /** The run had no calls left for it: nothing is known of Meta, and the next reads the same. */
  | { readonly state: "no_calls" }
  | { readonly state: "refused"; readonly detail: string };

interface Reads {
  readonly linked_at: string;
  readonly read_at: string;
}

/** When our account was linked, and last read whole; linked now, at the first read. */
async function readsOf(db: D1Database, now: Date): Promise<Reads> {
  const at = now.toISOString();
  const [, row] = await db.batch<Reads>([
    db
      .prepare(
        "INSERT INTO instagram_reads (account_id, linked_at, read_at) VALUES (?1, ?2, ?2) ON CONFLICT DO NOTHING",
      )
      .bind(INSTAGRAM.accountId, at),
    db.prepare("SELECT linked_at, read_at FROM instagram_reads WHERE account_id = ?1").bind(INSTAGRAM.accountId),
  ]);
  return row?.results[0] ?? { linked_at: at, read_at: at };
}

interface Pages {
  readonly chats: readonly InstagramChat[];
  /** How many chats and messages came in an answer we cannot read. */
  readonly unread: number;
  /** Why it stopped short of the instant asked for, with pages still to read; null where it did not. */
  readonly short: "pages" | Extract<Taken, { readonly state: "no_calls" | "refused" }> | null;
}

/**
 * The chats that moved since `since`, the latest first. Each run starts from the latest page: Meta's mark for a page is
 * good for the run that was given it.
 */
async function chatsSince({ instagram, budget, isLate }: Context, since: Date): Promise<Pages> {
  const chats: InstagramChat[] = [];
  let unread = 0;
  let after: string | null = null;
  for (let page = 0; page < PAGES_PER_RUN && !(page > 0 && isLate()); page += 1) {
    if (!budget.spend(1)) return { chats, unread, short: { state: "no_calls" } };
    const read = await instagram.chats(after);
    if (!read.ok) return { chats, unread, short: { state: "refused", detail: read.detail } };
    chats.push(...read.chats);
    const moved = read.chats.filter(({ movedAt }) => movedAt >= since);
    unread += read.unread + moved.reduce((sum, chat) => sum + chat.unread, 0);
    after = read.after;
    const oldest = read.chats.at(-1);
    if (after === null || (oldest !== undefined && oldest.movedAt < since)) return { chats, unread, short: null };
  }
  return { chats, unread, short: "pages" };
}

type Waiting = InstagramMessage & { readonly key: string };
type Photo = { readonly id: string; readonly url: string };

/**
 * The messages of these not in a chat yet, in the order they are filed, the oldest first. One of ours to somebody with no
 * chat goes after the first of theirs, which opens it; and is left out where none of theirs came, as it is in no chat.
 */
async function notFiled(db: D1Database, messages: readonly Waiting[]): Promise<Waiting[]> {
  if (messages.length === 0) return [];
  const [byId, byKey] = await db.batch<{ known: string }>([
    db
      .prepare(
        "SELECT provider_message_id AS known FROM chat_messages WHERE provider_message_id IN (SELECT value FROM json_each(?1))",
      )
      .bind(JSON.stringify(messages.map(({ id }) => id))),
    db
      .prepare("SELECT mobile_e164 AS known FROM conversations WHERE mobile_e164 IN (SELECT value FROM json_each(?1))")
      .bind(JSON.stringify(messages.map(({ key }) => key))),
  ]);
  const filed = new Set(byId?.results.map(({ known }) => known));
  const chats = new Set(byKey?.results.map(({ known }) => known));
  const waiting = messages.filter(({ id }) => !filed.has(id));
  const opens = new Map<string, number>();
  for (const { key, ours, at } of waiting)
    if (!ours) opens.set(key, Math.min(opens.get(key) ?? Infinity, at.getTime()));
  const turnOf = ({ key, ours, at }: Waiting): number =>
    ours && !chats.has(key) ? Math.max(at.getTime(), opens.get(key) ?? Infinity) : at.getTime();
  return waiting
    .filter((message) => turnOf(message) < Infinity)
    .sort((one, other) => turnOf(one) - turnOf(other) || Number(one.ours) - Number(other.ours));
}

/** An answer given in Instagram's own app, in the chat it was given in: nothing waits on us there until they write again. */
async function fileOurs(db: D1Database, message: Waiting): Promise<boolean> {
  const at = message.at.toISOString();
  const within = (ms: number) => new Date(message.at.getTime() + ms).toISOString();
  const [, filed] = await db.batch([
    // One of the console's of that time, whose answer never came: Instagram has it, so it went.
    db
      .prepare(
        `UPDATE chat_messages SET provider_message_id = ?2, delivery = 'sent', failure = NULL
         WHERE id = (SELECT m.id FROM chat_messages m JOIN conversations c ON c.id = m.conversation_id
             WHERE c.mobile_e164 = ?1 AND m.direction = 'out' AND m.failure LIKE '${UNCONFIRMED}%' AND trim(m.text) = ?3
               AND m.sent_at BETWEEN ?4 AND ?5
             ORDER BY m.sent_at LIMIT 1)`,
      )
      .bind(message.key, message.id, message.text, within(-SAME_REPLY_MS), within(SAME_REPLY_MS)),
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

/** Files what came on Instagram since it was last read whole; it is read whole again once all of that is in our chats. */
export async function takeInstagram(context: Context): Promise<Taken> {
  const { db, accounts, now, log } = context;
  const reads = await readsOf(db, now);
  const linked = new Date(reads.linked_at);
  const kept = new Date(monthsBefore(now, CHAT_ARCHIVE_MONTHS));
  const since = new Date(Math.max(linked.getTime(), Date.parse(reads.read_at) - LOOK_BACK_MS));
  const { chats: given, unread, short } = await chatsSince(context, since);
  if (unread > 0) log.warn("instagram_not_understood", { count: unread });
  const chats = given.filter(({ name }) => accounts === "everyone" || accounts.includes(name));
  const ripe = now.getTime() - OURS_AFTER_MS;
  // Ours from the day we were linked: what somebody answers days later was in no chat until then. Not from before a chat
  // is kept here, archived or a stranger's let go (src/policy/retention.ts): that was in one.
  const came = chats.flatMap(({ accountId, messages }) =>
    messages
      .filter(({ at, ours }) => (ours ? at > linked && at > kept && at.getTime() <= ripe : at > since))
      .map((message) => ({ ...message, key: instagramKey(accountId) })),
  );
  const waiting = await notFiled(db, came);
  const { filed, failed } = await fileAll(context, waiting.slice(0, FILED_PER_RUN));
  await namesKept(db, chats).run();
  // Not read whole: the next run reads as far back, what was filed being in its chats already. And the job is failed,
  // which ops are told of as they are of any.
  if (failed > 0) throw new Error(`${String(failed)} of Instagram's messages could not be filed`);
  if (short !== null && short !== "pages" && (short.state === "refused" || given.length === 0)) return short;
  if (short !== null || waiting.length > FILED_PER_RUN) return { state: "behind", filed, since };
  await db
    .prepare("UPDATE instagram_reads SET read_at = ?2 WHERE account_id = ?1")
    .bind(INSTAGRAM.accountId, now.toISOString())
    .run();
  return { state: "read", filed };
}
