// A client's referral card (design/phase2/Referral and Waitlist, A1 and A2; docs/decisions/0048-referrals.md): a
// 1200 x 630 JPEG the API makes from their first fit's front photographs, before and after, with no name and no
// words on it (src/providers/cards.ts). Nothing the client sends becomes a card. It needs their consent to
// photographs on referral cards. Each new card or revoke is a new version, since WhatsApp caches a link's preview by
// its URL: a revoke only reaches new shares.

import { CARD_HEIGHT, CARD_WIDTH, cardsOf } from "../../config/referral-cards.ts";
import { inspectImage } from "../../lib/image-bytes.ts";
import type { CardComposer } from "../../providers/cards.ts";
import { consentGiven } from "../privacy/consents.ts";
import { deleteCounted, putCounted } from "../platform/storage-meter.ts";

/** WhatsApp's preview wants an image under 300 KB. */
const MAX_CARD_BYTES = 300 * 1024;

/** A key of its own for each card made, so two made at once never delete one another's file. */
const cardKey = (code: string, version: number) =>
  `${cardsOf(code)}v${String(version)}-${crypto.randomUUID().slice(0, 8)}.jpg`;

/** Whether the client's latest consent to photographs on referral cards is given. */
const cardConsent = (db: D1Database, personId: string): Promise<boolean> =>
  consentGiven(db, personId, "photos_referral_cards");

type Made = { readonly version: number } | { readonly problem: "no_consent" | "not_photographed" | "not_made" };

/** The R2 keys of the front photographs before and after the client's latest completed first fit; null without both. */
async function firstFitFronts(db: D1Database, personId: string): Promise<{ before: string; after: string } | null> {
  const { results } = await db
    .prepare(
      `SELECT s.phase, p.r2_key FROM appointments a
       JOIN photo_sets s ON s.appointment_id = a.id JOIN photos p ON p.photo_set_id = s.id AND p.angle = 'front'
       WHERE a.person_id = ?1 AND a.type = 'first_fit' AND a.status = 'completed' AND a.deleted_at IS NULL
       ORDER BY a.window_start DESC`,
    )
    .bind(personId)
    .all<{ phase: "before" | "after"; r2_key: string }>();
  const before = results.find((row) => row.phase === "before")?.r2_key;
  const after = results.find((row) => row.phase === "after")?.r2_key;
  return before === undefined || after === undefined ? null : { before, after };
}

interface CardStores {
  /** Where the client's photographs are. */
  readonly photos: R2Bucket;
  /** Where their cards are kept. */
  readonly cards: R2Bucket;
}

interface Asked {
  readonly personId: string;
  readonly code: string;
  readonly now: Date;
}

/**
 * Makes the client's card from their first fit's photographs, and stores it as their code's next version. The version is
 * read before the consent, so a no, a take-down or an erasure that comes while it is made is always seen as it is stored.
 */
export async function makeCard(
  db: D1Database,
  stores: CardStores,
  composer: CardComposer,
  input: Asked,
): Promise<Made> {
  const was = await cardRow(db, input);
  if (!(await cardConsent(db, input.personId))) return { problem: "no_consent" };
  const fronts = await firstFitFronts(db, input.personId);
  if (fronts === null) return { problem: "not_photographed" };
  const [before, after] = await Promise.all([stores.photos.get(fronts.before), stores.photos.get(fronts.after)]);
  if (before === null || after === null) return { problem: "not_photographed" };
  const bytes = await composer.compose({ before: await before.bytes(), after: await after.bytes() });
  const info = inspectImage(bytes);
  if (info?.width !== CARD_WIDTH || info.height !== CARD_HEIGHT || bytes.byteLength > MAX_CARD_BYTES) {
    return { problem: "not_made" };
  }
  return storeVersion(db, stores.cards, { ...input, bytes, was });
}

interface CardRow {
  readonly card_state: "house" | "personal";
  readonly card_version: number;
  readonly card_key: string | null;
}

async function cardRow(db: D1Database, { code, personId }: Asked): Promise<CardRow> {
  const row = await db
    .prepare("SELECT card_state, card_version, card_key FROM referral_codes WHERE code = ?1 AND person_id = ?2")
    .bind(code, personId)
    .first<CardRow>();
  if (row === null) throw new Error("the client has no code");
  return row;
}

/**
 * Stores the card as the version after the one it `was` asked for on, and deletes the one it replaces. Where anything
 * came since, it is not kept: the answer is the card that stands now, if one does.
 */
async function storeVersion(
  db: D1Database,
  bucket: R2Bucket,
  input: Asked & { readonly bytes: Uint8Array; readonly was: CardRow },
): Promise<Made> {
  const { code, was } = input;
  const version = was.card_version + 1;
  const key = cardKey(code, version);
  await putCounted({ db, bucket, key, bytes: input.bytes, contentType: "image/jpeg" });
  const { meta } = await db
    .prepare(
      `UPDATE referral_codes SET card_state = 'personal', card_version = ?2, card_key = ?3, updated_at = ?4
       WHERE code = ?1 AND card_version = ?5`,
    )
    .bind(code, version, key, input.now.toISOString(), was.card_version)
    .run()
    .catch(async (error: unknown) => {
      // The write may have landed all the same. Where the row cannot be read, the daily pass finds the file
      // (./left-cards.ts).
      const stands = await cardRow(db, input).catch(() => null);
      if (stands !== null && stands.card_key !== key) await deleteCounted(db, bucket, [key]);
      throw error;
    });
  if (meta.changes > 0) {
    if (was.card_key !== null) await deleteCounted(db, bucket, [was.card_key]);
    return { version };
  }
  await deleteCounted(db, bucket, [key]);
  const now = await cardRow(db, input);
  return now.card_state === "personal" ? { version: now.card_version } : { problem: "not_made" };
}

/**
 * The client's card down: the house card shows on new opens, under a new version. The version rises whether or not a card
 * stands, which is what ends one still being made.
 */
export function cardDownStatement(db: D1Database, personId: string, at: string): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE referral_codes SET card_state = 'house', card_version = card_version + 1, updated_at = ?2
       WHERE person_id = ?1`,
    )
    .bind(personId, at);
}

/** Takes the client's card down, and deletes its file. */
export async function revokeCard(db: D1Database, bucket: R2Bucket, personId: string, now: Date): Promise<void> {
  await cardDownStatement(db, personId, now.toISOString()).run();
  await deleteDownedCard(db, bucket, personId);
}

/**
 * Deletes the file of a card that is down. Its key is let go last, so asked again after its deletion failed, this
 * deletes it.
 */
export async function deleteDownedCard(db: D1Database, bucket: R2Bucket, personId: string): Promise<void> {
  const taken = await db
    .prepare(
      "SELECT code, card_key FROM referral_codes WHERE person_id = ?1 AND card_state = 'house' AND card_key IS NOT NULL",
    )
    .bind(personId)
    .first<{ code: string; card_key: string }>();
  if (taken === null) return;
  await deleteCounted(db, bucket, [taken.card_key]);
  // Not the key of a card made meanwhile.
  await db
    .prepare("UPDATE referral_codes SET card_key = NULL WHERE code = ?1 AND card_key = ?2")
    .bind(taken.code, taken.card_key)
    .run();
}

/** The same where a card stands or its file is left, and nothing where neither is, for a pass that runs again and again. */
export async function revokeCardLeft(db: D1Database, bucket: R2Bucket, personId: string, now: Date): Promise<void> {
  const left = await db
    .prepare("SELECT 1 FROM referral_codes WHERE person_id = ?1 AND (card_state = 'personal' OR card_key IS NOT NULL)")
    .bind(personId)
    .first();
  if (left !== null) await revokeCard(db, bucket, personId, now);
}

/** The same where their last word on photographs on cards is no, as one given on another record of theirs can be. */
export async function revokeUnconsentedCard(
  db: D1Database,
  bucket: R2Bucket,
  personId: string,
  now: Date,
): Promise<void> {
  if (!(await cardConsent(db, personId))) await revokeCardLeft(db, bucket, personId, now);
}

/** The personal card to show for a code, if it has one still live; otherwise the house card is shown. */
export async function liveCard(db: D1Database, bucket: R2Bucket, code: string): Promise<R2ObjectBody | null> {
  const row = await db
    .prepare(
      `SELECT r.person_id, r.card_key FROM referral_codes r JOIN people p ON p.id = r.person_id
       WHERE r.code = ?1 AND r.card_state = 'personal' AND p.erased_at IS NULL`,
    )
    .bind(code)
    .first<{ person_id: string; card_key: string | null }>();
  const key = row?.card_key ?? null;
  if (row === null || key === null || !(await cardConsent(db, row.person_id))) return null;
  return bucket.get(key);
}
