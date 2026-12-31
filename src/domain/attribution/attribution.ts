// Each person's attribution (docs/decisions/0288-attribution-and-conversions.md): their first touch, set once and never
// moved; their last, the latest a campaign put something in; their channel, the first touch's unless a code of ours
// reached us before their first consultation was booked; and, kept apart, what they told ops when asked, and the
// campaign link ops tagged them to, whose channel then stands over theirs (./link-tag.ts).

import { audienceLeaveStatement } from "./audiences.ts";
import { reachedAtSql } from "./person-link.ts";
import { signalsLetGoStatements } from "./retarget-signals.ts";
import { clientChannel, type ChannelCode, type TouchCode, type TouchVia } from "../../policy/channels.ts";
import type { HeardFrom } from "../../policy/heard-from.ts";
import { WRONG_NUMBER } from "../../policy/leads.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";

interface TouchRow {
  readonly id: string;
  readonly at: string;
  readonly channel: ChannelCode;
}

/** The person's first touch: the one kept, else their earliest, ties going to the one written first. */
const FIRST_TOUCH = `SELECT id, at, channel FROM touches WHERE id = COALESCE(
    (SELECT first_touch_id FROM person_attribution WHERE person_id = ?1),
    (SELECT id FROM touches WHERE person_id = ?1 ORDER BY at, rowid LIMIT 1))`;
const LAST_TOUCH = `SELECT id, at, channel FROM touches WHERE person_id = ?1 AND campaign_signal = 1
  ORDER BY at DESC, rowid DESC LIMIT 1`;
/**
 * When the person's first consultation was booked: kept once their attribution has a row, else as recorded, for one
 * booked before it had; never yet, until it is.
 */
const SETTLED = `COALESCE((SELECT settled_at FROM person_attribution WHERE person_id = ?1),
    (SELECT MIN(occurred_at) FROM conversions WHERE person_id = ?1 AND event = 'consult_booked'), '9999')`;
/** The codes that reached us for the person before their first consultation was booked, or ever until it is. */
const CODES_BEFORE = `SELECT code_kind AS code FROM touches WHERE person_id = ?1 AND code_kind IS NOT NULL
    AND at <= ${SETTLED}
  UNION SELECT 'friend' FROM referral_attributions WHERE referred_person_id = ?1 AND first_touch_at <= ${SETTLED}
  UNION SELECT 'partner' FROM channel_attributions WHERE referred_person_id = ?1 AND first_touch_at <= ${SETTLED}`;

/**
 * Runs `writes`, then brings the person's attribution up to date with their touches as the writes left them: made with
 * their earliest touch as the first where they have none, the last touch and the channels worked out again. Two round
 * trips: the writes with the reads after them in one batch, then the attribution. A person with no touch has none.
 */
export async function withAttribution(
  db: D1Database,
  personId: string,
  writes: readonly D1PreparedStatement[],
  now: Date,
): Promise<void> {
  const reads = await db.batch([
    ...writes,
    db.prepare(FIRST_TOUCH).bind(personId),
    db.prepare(LAST_TOUCH).bind(personId),
    db.prepare(CODES_BEFORE).bind(personId),
  ]);
  const [firstRead, lastRead, codesRead] = reads.slice(writes.length);
  const first = (firstRead?.results[0] as TouchRow | undefined) ?? null;
  if (first === null) return;
  const last = (lastRead?.results[0] as TouchRow | undefined) ?? first;
  const codes = new Set((codesRead?.results ?? []).map((row) => (row as { code: TouchCode }).code));
  await db
    .prepare(
      `INSERT INTO person_attribution (person_id, first_touch_id, last_touch_id, attributed_channel,
         last_touch_channel, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT (person_id) DO UPDATE SET
         first_touch_id = COALESCE(person_attribution.first_touch_id, excluded.first_touch_id),
         last_touch_id = excluded.last_touch_id, attributed_channel = excluded.attributed_channel,
         last_touch_channel = excluded.last_touch_channel, updated_at = excluded.updated_at`,
    )
    .bind(personId, first.id, last.id, clientChannel(first.channel, codes), last.channel, now.toISOString())
    .run();
}

/** Brings a person's attribution up to date with their touches. */
export const refreshAttribution = (db: D1Database, personId: string, now: Date): Promise<void> =>
  withAttribution(db, personId, [], now);

/** Records what the client told ops of how they heard of us, audited, beside their channel or before they have one. */
export async function setHeardFrom(
  db: D1Database,
  change: {
    readonly personId: string;
    readonly heardFrom: HeardFrom;
    readonly other: string | null;
    readonly actor: AuditActor;
    readonly requestId: string;
    readonly now: Date;
  },
): Promise<void> {
  const at = change.now.toISOString();
  const other = change.heardFrom === "other" ? change.other : null;
  await db.batch([
    db
      .prepare(
        `INSERT INTO person_attribution (person_id, heard_from, heard_from_other, heard_from_by, heard_from_at,
           updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?5)
         ON CONFLICT (person_id) DO UPDATE SET heard_from = excluded.heard_from,
           heard_from_other = excluded.heard_from_other, heard_from_by = excluded.heard_from_by,
           heard_from_at = excluded.heard_from_at, updated_at = excluded.updated_at`,
      )
      .bind(change.personId, change.heardFrom, other, change.actor.id, at),
    auditStatement(
      db,
      {
        surface: "ops",
        actor: change.actor,
        action: "client.heard_from",
        subject: { kind: "person", id: change.personId },
        requestId: change.requestId,
        detail: { heard_from: change.heardFrom },
      },
      change.now,
    ),
  ]);
}

/** Each platform's waiting sends of one client, let go. */
const LET_GO_META = `UPDATE conversions SET meta_state = 'skipped', meta_error = 'sharing_stopped',
    meta_next_at = NULL
  WHERE person_id = ?1 AND meta_state = 'pending'`;
const LET_GO_GOOGLE = `UPDATE conversions SET google_state = 'skipped', google_error = 'sharing_stopped',
    google_next_at = NULL
  WHERE person_id = ?1 AND google_state = 'pending'`;

/**
 * Stops anything more of the client's going to Google or Meta, as they asked: recorded with who took the request, and
 * each conversion of theirs still waiting let go. Audited.
 */
export async function stopSharing(
  db: D1Database,
  change: { readonly personId: string; readonly actor: AuditActor; readonly requestId: string; readonly now: Date },
): Promise<void> {
  const at = change.now.toISOString();
  const letGo = (platform: "meta" | "google") =>
    (platform === "meta" ? db.prepare(LET_GO_META) : db.prepare(LET_GO_GOOGLE)).bind(change.personId);
  await db.batch([
    db
      .prepare(
        `INSERT INTO person_attribution (person_id, sharing_stopped_at, sharing_stopped_by, updated_at)
         VALUES (?1, ?2, ?3, ?2)
         ON CONFLICT (person_id) DO UPDATE SET sharing_stopped_at = COALESCE(person_attribution.sharing_stopped_at,
           excluded.sharing_stopped_at), sharing_stopped_by = COALESCE(person_attribution.sharing_stopped_by,
           excluded.sharing_stopped_by), updated_at = excluded.updated_at`,
      )
      .bind(change.personId, at, change.actor.id),
    letGo("meta"),
    letGo("google"),
    ...signalsLetGoStatements(db, change.personId),
    audienceLeaveStatement(db, change.personId, "sharing_stopped"),
    auditStatement(
      db,
      {
        surface: "ops",
        actor: change.actor,
        action: "client.sharing_stop",
        subject: { kind: "person", id: change.personId },
        requestId: change.requestId,
      },
      change.now,
    ),
  ]);
}

/** A touch as the client's page shows it. */
interface TouchShown {
  readonly at: string;
  readonly via: TouchVia;
  readonly channel: ChannelCode;
  readonly utm_source: string | null;
  readonly utm_medium: string | null;
  readonly utm_campaign: string | null;
  readonly landing_path: string | null;
  readonly referrer: string | null;
  readonly link_name: string | null;
}

/** The campaign link ops tagged the client to, as their page shows it. */
interface TagShown {
  readonly link_id: string;
  readonly link_name: string;
  /** The link's channel, which is theirs while they are tagged. */
  readonly channel: ChannelCode;
  readonly by: string;
  readonly at: string;
  /** The day they count on: when they first reached us, never when they were tagged. */
  readonly reached_at: string;
}

export interface ClientAttribution {
  /** The one their touches gave, whatever link they are tagged to: the tag has its own. */
  readonly attributed_channel: ChannelCode | null;
  readonly last_touch_channel: ChannelCode | null;
  readonly first_touch: TouchShown | null;
  readonly last_touch: TouchShown | null;
  readonly touches: number;
  readonly tag: TagShown | null;
  readonly heard_from: HeardFrom | null;
  readonly heard_from_other: string | null;
  readonly heard_from_at: string | null;
  readonly sharing_stopped_at: string | null;
  readonly lost_reason: string | null;
  readonly lost_objection: string | null;
  readonly lost_at: string | null;
  /** When staff noted their number as somebody else's; null where their lead is lost for it, which says so itself. */
  readonly number_wrong_at: string | null;
}

const SHOWN = `SELECT t.at, t.via, t.channel, t.utm_source, t.utm_medium, t.utm_campaign, t.landing_path, t.referrer,
    (SELECT l.name FROM campaign_links l WHERE l.id = t.link_id) AS link_name
  FROM touches t WHERE t.id = ?1`;

/** How the client found us, as their page shows it: null for a client we hold nothing of. */
export async function clientAttribution(db: D1Database, personId: string): Promise<ClientAttribution | null> {
  const row = await db
    .prepare(
      `SELECT pa.first_touch_id, pa.last_touch_id, pa.attributed_channel,
         pa.last_touch_channel, pa.heard_from, pa.heard_from_other, pa.heard_from_at, pa.sharing_stopped_at,
         pa.lost_reason, pa.lost_objection, pa.lost_at,
         iif(pa.lost_reason IS '${WRONG_NUMBER}', NULL, pa.number_wrong_at) AS number_wrong_at,
         (SELECT COUNT(*) FROM touches t WHERE t.person_id = ?1) AS touches,
         (SELECT json_object('link_id', l.id, 'link_name', l.name, 'channel', pa.tagged_channel,
            'by', pa.tagged_by, 'at', pa.tagged_at, 'reached_at', ${reachedAtSql("p", "pa")}) FROM campaign_links l WHERE l.id = pa.tagged_link_id) AS tag
       FROM person_attribution pa JOIN people p ON p.id = pa.person_id WHERE pa.person_id = ?1`,
    )
    .bind(personId)
    .first<
      Omit<ClientAttribution, "first_touch" | "last_touch" | "tag"> & {
        tag: string | null;
        first_touch_id: string | null;
        last_touch_id: string | null;
      }
    >();
  if (row === null) return null;
  const touchOf = (id: string | null) =>
    id === null ? Promise.resolve(null) : db.prepare(SHOWN).bind(id).first<TouchShown>();
  const [first, last] = await Promise.all([touchOf(row.first_touch_id), touchOf(row.last_touch_id)]);
  const { first_touch_id: _first, last_touch_id: _last, tag, ...rest } = row;
  const tagged = tag === null ? null : (JSON.parse(tag) as TagShown);
  return { ...rest, tag: tagged, first_touch: first, last_touch: last };
}
