// The photographs in a Care chat (docs/decisions/0410-photos-in-the-chat.md), in the client photos bucket under their
// chat. One a client sends on WhatsApp is copied from the provider as it comes, and asked for again by the cron where
// that failed; one staff send is uploaded first, then goes with a reply, WhatsApp reading it by a signed link.

import type { CallBudget } from "../../lib/call-budget.ts";
import { inspectImage, type ImageType } from "../../lib/image-bytes.ts";
import { hasNumberSql } from "../../lib/mobile.ts";
import { read, type Read } from "../../lib/read-all.ts";
import { signToken, verifyToken, type SigningSecret } from "../../lib/signed-token.ts";
import type { Logger } from "../../log.ts";
import { nextTryAt, PHOTO_LINK_MS, UNSENT_PHOTO_MS } from "../../policy/chat-photos.ts";
import type { MessagingProvider, PhotoRead } from "../../providers/messaging/index.ts";
import type { InstagramProvider } from "../../providers/instagram.ts";
import { onInstagramSql } from "../../lib/instagram-account.ts";
import { deleteCounted, deleteUnder, putCounted } from "../platform/storage-meter.ts";

/** Where a chat's photographs are kept, which an erasure deletes with them. */
const photosOfChat = (conversationId: string): string => `chats/${conversationId}/`;

const keyOf = (conversationId: string, photoId: string, type: ImageType): string =>
  `${photosOfChat(conversationId)}${photoId}.${type === "image/png" ? "png" : "jpg"}`;

const IMAGE_TYPES: readonly ImageType[] = ["image/jpeg", "image/png"];

export interface PhotoStore {
  readonly db: D1Database;
  readonly bucket: R2Bucket;
}

/** A photograph as its message shows it: ours to show, still coming from the provider, or not to be had. */
export interface PhotoShown {
  readonly id: string;
  readonly state: "coming" | "kept" | "lost";
  /** Its size, where its file says; null for one not kept, or with a damaged header. */
  readonly width: number | null;
  readonly height: number | null;
}

/** The statement that files a client's photograph beside its message, where the message was filed; asked for at once. */
export const photoComes = (
  db: D1Database,
  photo: { readonly id: string; readonly messageId: string; readonly url: string; readonly at: string },
): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO chat_photos (id, conversation_id, message_id, state, source_url, next_try_at, created_at)
       SELECT ?1, conversation_id, id, 'coming', ?3, ?4, ?4 FROM chat_messages WHERE id = ?2`,
    )
    .bind(photo.id, photo.messageId, photo.url, photo.at);

/** Who gives a photograph: WhatsApp's provider, or Instagram's for one sent there. */
interface PhotoGivers {
  readonly messaging: MessagingProvider;
  readonly instagram: InstagramProvider | null;
}

interface ComingPhoto {
  readonly id: string;
  readonly on_instagram: number;
  readonly conversation_id: string;
  readonly source_url: string;
  readonly tries: number;
}

/** Put off until its next try, or lost: past the last one, or where the provider gave something that is no picture. */
async function putOff(db: D1Database, photo: ComingPhoto, now: Date, hopeless: boolean): Promise<void> {
  const tries = photo.tries + 1;
  const next = hopeless ? null : nextTryAt(tries, now);
  await db
    .prepare(
      `UPDATE chat_photos SET tries = ?2, next_try_at = ?3, state = CASE WHEN ?3 IS NULL THEN 'lost' ELSE state END,
         source_url = CASE WHEN ?3 IS NULL THEN NULL ELSE source_url END
       WHERE id = ?1 AND state = 'coming'`,
    )
    .bind(photo.id, tries, next?.toISOString() ?? null)
    .run();
}

/** Whether a photograph's row still stands, once its file is written: an erasure may have taken it meanwhile. */
const stillHeld = async (db: D1Database, id: string): Promise<boolean> =>
  (await db.prepare("SELECT 1 FROM chat_photos WHERE id = ?1").bind(id).first()) !== null;

/**
 * Copies a client's photograph from the provider. Its row is written last, and only if it still waits: one erased while
 * its file was on the way keeps no file.
 */
async function copyOne(
  { db, bucket }: PhotoStore,
  { messaging, instagram }: PhotoGivers,
  photo: ComingPhoto,
  now: Date,
): Promise<"kept" | "put_off" | "lost"> {
  const giver = photo.on_instagram === 1 ? instagram : messaging;
  const got: PhotoRead = (await giver?.readPhoto?.(photo.source_url)) ?? { ok: false, gone: true };
  if (!got.ok) {
    await putOff(db, photo, now, got.gone);
    return got.gone ? "lost" : "put_off";
  }
  const image = inspectImage(got.bytes);
  if (image === null) {
    await putOff(db, photo, now, true);
    return "lost";
  }
  const key = keyOf(photo.conversation_id, photo.id, image.type);
  await putCounted({ db, bucket, key, bytes: got.bytes, contentType: image.type });
  const kept = await db
    .prepare(
      `UPDATE chat_photos SET state = 'kept', source_url = NULL, next_try_at = NULL, tries = tries + 1, object_key = ?2,
         content_type = ?3, width = ?4, height = ?5
       WHERE id = ?1 AND state = 'coming'`,
    )
    .bind(photo.id, key, image.type, image.width, image.height)
    .run();
  if (kept.meta.changes === 1) return "kept";
  // Copied by another run meanwhile, under the same key, or erased: only an erased one's file goes.
  if (await stillHeld(db, photo.id)) return "kept";
  await deleteCounted(db, bucket, [key]);
  return "lost";
}

const COMING = `id, conversation_id, source_url, tries, EXISTS (SELECT 1 FROM conversations c
  WHERE c.id = chat_photos.conversation_id AND ${onInstagramSql("c.mobile_e164")}) AS on_instagram`;

/** The photograph that just came, copied as its message is answered; the cron's, where this does not manage it. */
export async function copyPhoto(store: PhotoStore, givers: PhotoGivers, id: string, now: Date): Promise<void> {
  const photo = await store.db
    .prepare(`SELECT ${COMING} FROM chat_photos WHERE id = ?1 AND state = 'coming'`)
    .bind(id)
    .first<ComingPhoto>();
  if (photo !== null) await copyOne(store, givers, photo, now);
}

/** How many the cron asks for in a run, each counted as one call; where its address sends us on, up to three more go with it. */
const COPIED_PER_RUN = 5;

/**
 * The photographs still to come whose next try is due, the longest due first, as far as the run's calls go. One the
 * provider does not give ends the run, as the next would wait as long for nothing.
 */
export async function copyDuePhotos(
  store: PhotoStore,
  givers: PhotoGivers,
  { now, log, budget }: { readonly now: Date; readonly log: Logger; readonly budget: CallBudget },
): Promise<{ kept: number; lost: number; put_off: number }> {
  const { results } = await store.db
    .prepare(
      `SELECT ${COMING} FROM chat_photos INDEXED BY chat_photos_coming WHERE state = 'coming' AND next_try_at <= ?1
       ORDER BY next_try_at LIMIT ?2`,
    )
    .bind(now.toISOString(), COPIED_PER_RUN)
    .all<ComingPhoto>();
  const done = { kept: 0, lost: 0, put_off: 0 };
  for (const photo of results) {
    if (!budget.spend(1)) break;
    try {
      const came = await copyOne(store, givers, photo, now);
      done[came] += 1;
      if (came === "put_off") break;
    } catch (error) {
      // Put off as one the provider did not give is, so it never stands before those after it.
      log.warn("chat_photo_not_copied", { photo_id: photo.id, error });
      await putOff(store.db, photo, now, false);
      done.put_off += 1;
    }
  }
  return done;
}

type PhotoOfMessage = PhotoShown & { readonly message_id: string };

/** The photographs of a chat's messages, for a thread's batch of reads. */
export const photosOfMessages = (db: D1Database, conversationId: string): Read<PhotoOfMessage> =>
  read(
    db
      .prepare(
        "SELECT id, message_id, state, width, height FROM chat_photos WHERE conversation_id = ?1 AND message_id IS NOT NULL",
      )
      .bind(conversationId),
  );

/** The same, by message. */
export const photosByMessage = (rows: readonly PhotoOfMessage[]): ReadonlyMap<string, PhotoShown> =>
  new Map(rows.map(({ message_id, ...photo }) => [message_id, photo]));

/** A photograph's file, where the chat named holds it, and whose chat it is. */
export async function photoInChat(
  db: D1Database,
  asked: { readonly conversationId: string; readonly photoId: string },
): Promise<{ readonly key: string; readonly type: ImageType; readonly personId: string | null } | null> {
  const row = await db
    .prepare(
      `SELECT p.object_key, p.content_type, c.person_id FROM chat_photos p JOIN conversations c ON c.id = p.conversation_id
       WHERE p.id = ?1 AND p.conversation_id = ?2 AND p.state = 'kept'`,
    )
    .bind(asked.photoId, asked.conversationId)
    .first<{ object_key: string; content_type: ImageType; person_id: string | null }>();
  return row === null ? null : { key: row.object_key, type: row.content_type, personId: row.person_id };
}

/**
 * Keeps a photograph staff picked for a reply, a JPEG, until it goes with one; "not_found" where the chat is not there,
 * or nobody's number is in it, its client erased.
 */
export async function keepForReply(
  { db, bucket }: PhotoStore,
  photo: { readonly conversationId: string; readonly bytes: Uint8Array; readonly now: Date },
): Promise<{ readonly id: string } | "not_a_jpeg" | "not_found"> {
  const image = inspectImage(photo.bytes);
  if (image?.type !== "image/jpeg") return "not_a_jpeg";
  const id = crypto.randomUUID();
  const key = keyOf(photo.conversationId, id, image.type);
  // Its row first, which the hourly job finds it by where no reply takes it.
  const written = await db
    .prepare(
      `INSERT INTO chat_photos (id, conversation_id, state, object_key, content_type, width, height, created_at)
       SELECT ?1, id, 'kept', ?3, ?4, ?5, ?6, ?7 FROM conversations WHERE id = ?2 AND ${hasNumberSql("mobile_e164")}`,
    )
    .bind(id, photo.conversationId, key, image.type, image.width, image.height, photo.now.toISOString())
    .run();
  if (written.meta.changes === 0) return "not_found";
  await putCounted({ db, bucket, key, bytes: photo.bytes, contentType: image.type });
  if (await stillHeld(db, id)) return { id };
  // Its client erased as the file was on its way: it goes with the rest of theirs.
  await deleteCounted(db, bucket, [key]);
  return "not_found";
}

/**
 * Puts a photograph picked in this chat with the reply about to go: once, so two sends at once do not both take it.
 * False where it is not this chat's, or has gone with another.
 */
export async function takePhoto(
  db: D1Database,
  photo: { readonly id: string; readonly conversationId: string; readonly messageId: string },
): Promise<boolean> {
  const taken = await db
    .prepare("UPDATE chat_photos SET message_id = ?3 WHERE id = ?1 AND conversation_id = ?2 AND message_id IS NULL")
    .bind(photo.id, photo.conversationId, photo.messageId)
    .run();
  return taken.meta.changes === 1;
}

/** Leaves a photograph free for the next reply: only where this one took it, never where another did. */
export async function givePhotoBack(
  db: D1Database,
  photo: { readonly id: string; readonly messageId: string },
): Promise<void> {
  await db
    .prepare("UPDATE chat_photos SET message_id = NULL WHERE id = ?1 AND message_id = ?2")
    .bind(photo.id, photo.messageId)
    .run();
}

/** The path of the link WhatsApp reads a photograph by, under `/api/result/`, which alone Access lets it reach on staging. */
export async function photoLink(secret: SigningSecret, photoId: string, now: Date): Promise<string> {
  const token = await signToken(secret, "chat_photo", photoId, new Date(now.getTime() + PHOTO_LINK_MS));
  return `/api/result/chat/${token}`;
}

/** The photograph a link is for: none for one forged, expired, or whose photograph has gone. */
export async function linkedPhoto(
  db: D1Database,
  secret: SigningSecret,
  token: string,
  now: Date,
): Promise<{ readonly key: string; readonly type: ImageType } | null> {
  const id = await verifyToken(secret, "chat_photo", token, now);
  if (id === null) return null;
  const row = await db
    .prepare("SELECT object_key, content_type FROM chat_photos WHERE id = ?1 AND state = 'kept'")
    .bind(id)
    .first<{ object_key: string; content_type: ImageType }>();
  return row === null ? null : { key: row.object_key, type: row.content_type };
}

/** An erased person's: every file under each of their chats, then the rows. */
export async function deletePhotosOfPerson({ db, bucket }: PhotoStore, personId: string): Promise<void> {
  const { results } = await db
    .prepare("SELECT id FROM conversations WHERE person_id = ?1")
    .bind(personId)
    .all<{ id: string }>();
  if (results.length === 0) return;
  // The rows first, so one still on its way finds none and keeps no file (copyOne), then every file there.
  await db
    .prepare("DELETE FROM chat_photos WHERE conversation_id IN (SELECT id FROM conversations WHERE person_id = ?1)")
    .bind(personId)
    .run();
  await deleteUnder(
    db,
    bucket,
    results.map(({ id }) => photosOfChat(id)),
  );
}

/** How many left photographs the hourly job deletes in a run. */
const LEFT_PER_RUN = 50;

/**
 * Deletes the photographs with no message, a day after they came: those no reply took, and those of a chat since
 * deleted (../privacy/retention.ts). Each file, then its row.
 */
export async function deleteLeftPhotos({ db, bucket }: PhotoStore, now: Date): Promise<number> {
  const { results } = await db
    .prepare(
      `SELECT id, conversation_id FROM chat_photos INDEXED BY chat_photos_unsent WHERE message_id IS NULL AND created_at < ?1
       ORDER BY created_at LIMIT ?2`,
    )
    .bind(new Date(now.getTime() - UNSENT_PHOTO_MS).toISOString(), LEFT_PER_RUN)
    .all<{ id: string; conversation_id: string }>();
  if (results.length === 0) return 0;
  // Under either type's key: a file kept as its row was not says nothing of which it has.
  await deleteCounted(
    db,
    bucket,
    results.flatMap(({ id, conversation_id: chat }) => IMAGE_TYPES.map((type) => keyOf(chat, id, type))),
  );
  await db
    .prepare("DELETE FROM chat_photos WHERE id IN (SELECT value FROM json_each(?1))")
    .bind(JSON.stringify(results.map(({ id }) => id)))
    .run();
  return results.length;
}
