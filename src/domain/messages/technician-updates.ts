// A technician's word to the client from the job card (docs/decisions/0145-technician-presets.md): on the way, at the
// gate, or running late, sent from our number. Recorded once by the phone's event ID, and sent as a message about the
// visit, unless the client said no to them. Word that reaches us too late to help is kept, unsent; word of a visit that
// is no longer the technician's, at another time or closed is neither, nor is one past how many a visit may have.

import { saidNoToVisitsSql } from "../../lib/asked-not.ts";
import { MINUTE_MS } from "../../lib/durations.ts";
import { firstNameOf } from "../../lib/names.ts";
import type { TemplateName } from "../../config/message-templates.ts";
import { unnamedTechnician } from "../../policy/hindi-messages.ts";
import { saidNoToVisits } from "../privacy/own-visit-messages.ts";
import { NO_VISITS_CONSENT, unlessSaidNo, YOUR_TECHNICIAN, type Composed } from "./visit-message-text.ts";

export const PRESETS = ["on_the_way", "at_gate", "running_late"] as const;
export type Preset = (typeof PRESETS)[number];

const TEMPLATES: Readonly<Record<Preset, TemplateName>> = {
  on_the_way: "technician_on_the_way_v1",
  at_gate: "technician_at_gate_v1",
  running_late: "technician_running_late_v1",
};

/** How long after the phone queued it a word still helps: at the gate for ten minutes, the others for thirty. */
export const STILL_HELPS_MINUTES: Readonly<Record<Preset, number>> = { on_the_way: 30, at_gate: 10, running_late: 30 };

const tooLate = (preset: Preset, writtenAt: Date, now: Date): boolean =>
  now.getTime() - writtenAt.getTime() > STILL_HELPS_MINUTES[preset] * MINUTE_MS;

/** Whether a word written at `writtenAt` still tells the client something at `now`, in the app as on WhatsApp. */
export const stillHelps = (preset: Preset, writtenAt: Date, now: Date): boolean => !tooLate(preset, writtenAt, now);

/** A second tap of the same word for the same visit within this long tells the client nothing new. */
const REPEAT_MINUTES = 10;
const REPEATED = "the same word went to the client just now";

const CLOSED: readonly string[] = ["completed", "cancelled", "terminated"];

/** A message a word went, or is to go, by: neither skipped nor failed. */
const GOES = "m.state NOT IN ('skipped', 'failed')";

/** Whether the visit's start has changed since the word was recorded, by ops' move or the client's own. */
export const startChangedSinceSql = (word: string): string =>
  `(EXISTS (SELECT 1 FROM dispatch_moves c WHERE c.appointment_id = ${word}.appointment_id
      AND c.created_at > ${word}.created_at AND c.now_start IS NOT c.was_start)
    OR EXISTS (SELECT 1 FROM visit_changes c WHERE c.appointment_id = ${word}.appointment_id
      AND c.created_at > ${word}.created_at AND c.now_start IS NOT c.was_start))`;

/** A word as the phone sent it, by its event ID. */
interface Named {
  readonly eventId: string;
  readonly appointmentId: string;
  readonly technicianId: string;
}

/**
 * Whether the client has this very word, from an earlier try of it whose answer the phone never heard: its message gone,
 * or to go to a client who has not said no since; or, where it only repeated one a moment before, that one's.
 */
export async function wentBefore(db: D1Database, word: Named): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 FROM technician_updates u
       JOIN outbound_messages own ON own.subject_kind = 'technician_update' AND own.subject_id = u.id
       JOIN technician_updates w ON w.appointment_id = u.appointment_id AND (w.id = u.id OR (own.last_error = ?4
         AND w.technician_id = u.technician_id AND w.preset = u.preset AND w.minutes IS u.minutes
         AND unixepoch(u.written_at) - unixepoch(w.written_at) BETWEEN 0 AND ?5))
       JOIN outbound_messages m ON m.subject_kind = 'technician_update' AND m.subject_id = w.id
       WHERE u.id = ?1 AND u.appointment_id = ?2 AND u.technician_id = ?3 AND ${GOES}
         AND (m.state = 'sent' OR NOT ${saidNoToVisitsSql("m.person_id")})`,
    )
    .bind(word.eventId, word.appointmentId, word.technicianId, REPEATED, REPEAT_MINUTES * 60)
    .first();
  return row !== null;
}

interface VisitNow {
  readonly technicianId: string;
  readonly status: string;
  readonly windowStart: Date;
}

/**
 * Whether a word is still of the visit as it stands: the technician's own, at the start the phone sent with it, and open.
 * One of any other is neither sent nor kept, as the client's app shows the visit's latest word.
 */
export const isOfVisitNow = (visit: VisitNow, technicianId: string, startsAt: Date | null): boolean =>
  visit.technicianId === technicianId &&
  !CLOSED.includes(visit.status) &&
  (startsAt === null || startsAt.getTime() === visit.windowStart.getTime());

interface Latest {
  readonly technician_id: string;
  readonly preset: Preset;
  readonly minutes: number | null;
  readonly written_at: string;
}

/** The last word the client was told of the visit at its start now, whoever said it. */
const latestTold = (db: D1Database, { eventId, appointmentId }: Named): Promise<Latest | null> =>
  db
    .prepare(
      `SELECT u.technician_id, u.preset, u.minutes, u.written_at FROM technician_updates u
       JOIN outbound_messages m ON m.subject_kind = 'technician_update' AND m.subject_id = u.id
       WHERE u.appointment_id = ?1 AND u.id <> ?2 AND ${GOES} AND NOT ${startChangedSinceSql("u")}
       ORDER BY u.created_at DESC, u.written_at DESC LIMIT 1`,
    )
    .bind(appointmentId, eventId)
    .first<Latest>();

interface Update extends Named {
  readonly personId: string;
  readonly preset: Preset;
  readonly minutes: number | null;
  readonly writtenAt: Date;
  readonly now: Date;
  /** How many words of one visit its client may be told. */
  readonly most: number;
}

/**
 * How many words the client was told of visit ?2 at its start now, but for word ?1. One who said no to messages (?8) is
 * told in their app, so theirs count though the message is skipped.
 */
const TOLD_SQL = `(SELECT COUNT(*) FROM technician_updates w
  JOIN outbound_messages m ON m.subject_kind = 'technician_update' AND m.subject_id = w.id
  WHERE w.appointment_id = ?2 AND w.id <> ?1 AND (${GOES} OR m.last_error = ?8) AND NOT ${startChangedSinceSql("w")})`;

const LATE = "the word reached us too late to tell the client";
const OVERTAKEN = "a later word went to the client first";

/** Why a word tells the client nothing new, by the last one they were told; null where it does. */
function whyNotNew(word: Update, last: Latest | null): string | null {
  if (tooLate(word.preset, word.writtenAt, word.now)) return LATE;
  if (last?.technician_id !== word.technicianId) return null;
  const since = word.writtenAt.getTime() - Date.parse(last.written_at);
  if (since < 0) return OVERTAKEN;
  const isSame = last.preset === word.preset && last.minutes === word.minutes;
  return isSame && since <= REPEAT_MINUTES * MINUTE_MS ? REPEATED : null;
}

/**
 * Records the word and its message, once however often the phone sends it. The message's ID to queue, null where none is
 * to go; and whether the client is told on WhatsApp: by that message, or already, by an earlier try or a tap of the same
 * words. A new word past `most` is not kept: the count is taken as it is written, so two at once never share the last
 * place. For one who said no the message is queued all the same, since their app tells them beside it, and never sent.
 */
export async function recordTechnicianUpdate(
  db: D1Database,
  update: Update,
): Promise<{ readonly messageId: string | null; readonly sent: boolean }> {
  const [last, saidNo] = await Promise.all([latestTold(db, update), saidNoToVisits(db, update.personId)]);
  const why = whyNotNew(update, last);
  const messageId = crypto.randomUUID();
  const at = update.now.toISOString();
  const [recorded] = await db.batch([
    db
      .prepare(
        `INSERT INTO technician_updates (id, appointment_id, technician_id, preset, minutes, written_at, created_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE ?9 IS NULL OR ${TOLD_SQL} < ?9 ON CONFLICT DO NOTHING`,
      )
      .bind(
        update.eventId,
        update.appointmentId,
        update.technicianId,
        update.preset,
        update.minutes,
        update.writtenAt.toISOString(),
        at,
        NO_VISITS_CONSENT,
        why === null ? update.most : null,
      ),
    db
      .prepare(
        `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at,
           last_error)
         SELECT ?1, ?2, ?3, 'technician_update', 'technician_update', ?4, ?5, ?6, ?7
         WHERE NOT EXISTS (SELECT 1 FROM outbound_messages m WHERE m.subject_kind = 'technician_update'
           AND m.subject_id = ?4) AND EXISTS (SELECT 1 FROM technician_updates u WHERE u.id = ?4)`,
      )
      .bind(
        messageId,
        at,
        update.personId,
        update.eventId,
        why === null ? "queued" : "skipped",
        why === null ? at : null,
        why,
      ),
  ]);
  if (why === REPEATED) return { messageId: null, sent: !saidNo };
  if (why === null && (recorded?.meta.changes ?? 0) === 1) return { messageId, sent: !saidNo };
  // Another try of this word may have been recorded since the first look; else it is one too many.
  return { messageId: null, sent: await wentBefore(db, update) };
}

/**
 * The message a word sends, or why none goes, as the visit and the client's consent stand now: one queued is looked at
 * again, as a send that failed is tried again after the visit has gone, or after a later word.
 */
export async function composeTechnicianUpdate(
  db: D1Database,
  updateId: string,
  personId: string,
  now: Date,
): Promise<Composed> {
  const update = await db
    .prepare(
      `SELECT u.preset, u.minutes, u.written_at, a.status, p.name,
         a.technician_id IS u.technician_id AS is_theirs, ${startChangedSinceSql("u")} AS has_moved,
         EXISTS (SELECT 1 FROM technician_updates l
           JOIN outbound_messages m ON m.subject_kind = 'technician_update' AND m.subject_id = l.id
           WHERE l.appointment_id = u.appointment_id AND l.technician_id = u.technician_id
             AND l.written_at > u.written_at AND ${GOES}) AS is_overtaken
       FROM technician_updates u JOIN appointments a ON a.id = u.appointment_id
       JOIN people p ON p.id = a.person_id
       WHERE u.id = ?1 AND a.person_id = ?2`,
    )
    .bind(updateId, personId)
    .first<{
      preset: Preset;
      minutes: number | null;
      written_at: string;
      status: string;
      name: string;
      is_theirs: number;
      has_moved: number;
      is_overtaken: number;
    }>();
  if (update === null) return { skip: "no such word, or not this client's visit" };
  if (CLOSED.includes(update.status)) return { skip: "the visit has closed" };
  if (update.is_theirs === 0) return { skip: "the visit is another technician's now" };
  if (update.has_moved === 1) return { skip: "the visit has moved to another time" };
  if (update.is_overtaken === 1) return { skip: OVERTAKEN };
  if (tooLate(update.preset, new Date(update.written_at), now)) return { skip: "too late to help the client" };
  return unlessSaidNo(db, personId, {
    template: TEMPLATES[update.preset],
    // A visit's params, as the visit messages number them: {{1}} the first name, {{5}} the technician, {{9}} minutes.
    params: [firstNameOf(update.name), "", "", "", YOUR_TECHNICIAN, "", "", "", String(update.minutes ?? "")],
    hindi: unnamedTechnician(5),
  });
}
