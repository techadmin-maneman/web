// A technician's safety on a visit (docs/decisions/0248-safety.md). From check-in to the close their phone sends where
// they are every two minutes, and the visit keeps the latest alone; the close, a call-off or a move to another
// technician deletes it (migration 0207's trigger), and the hourly sweep any left past POSITION_KEPT_HOURS. An SOS is
// kept until ops mark it handled, its position brought up to date while it is open and blanked once handled. It keeps the
// key of each hold of the button it stands for, so one that comes late, or twice, never calls ops again.

import type { PlacesReached } from "../../policy/access.ts";
import { PAGE_AGAIN_AFTER_MINUTES, POSITION_KEPT_HOURS } from "../../policy/safety.ts";
import { reachBinding, withinReach } from "../clients/places.ts";

/** Where the phone was, and when it read it. */
export interface Position {
  readonly lat: number;
  readonly lng: number;
  readonly accuracy_m: number | null;
  readonly at: string;
}

export type Keeping = "kept" | "not_found" | "not_sharing";

/** The technician's own visit, and whether it is under way: its check-in standing, and not closed. */
async function ownVisit(
  db: D1Database,
  appointmentId: string,
  technicianId: string,
): Promise<{ readonly underWay: boolean } | null> {
  const visit = await db
    .prepare(
      `SELECT a.technician_id, a.status,
              EXISTS (SELECT 1 FROM job_events e
                       WHERE e.appointment_id = a.id AND e.kind = 'check_in' AND e.superseded = 0) AS checked_in
         FROM appointments a
        -- A draft is no technician's yet, whoever it is with (src/domain/booking/allotment-lock.ts).
        WHERE a.id = ?1 AND a.deleted_at IS NULL AND a.technician_draft = 0`,
    )
    .bind(appointmentId)
    .first<{ technician_id: string | null; status: string; checked_in: number }>();
  if (visit?.technician_id !== technicianId) return null;
  const open = visit.status === "dispatched" || visit.status === "in_progress";
  return { underWay: open && visit.checked_in === 1 };
}

/** The visit, where it is the technician's own and under way; null for any other, as an SOS names no other. */
export async function visitUnderWay(
  db: D1Database,
  appointmentId: string,
  technicianId: string,
): Promise<string | null> {
  const visit = await ownVisit(db, appointmentId, technicianId);
  return visit?.underWay === true ? appointmentId : null;
}

/**
 * Keeps the visit's latest position, from its check-in to its close, a later reading in place of an earlier one; and
 * brings the technician's open SOS up to date with it. Refused for a visit not theirs, and outside that time, a
 * check-in set aside by a move among it.
 */
export async function keepPosition(
  db: D1Database,
  input: { appointmentId: string; technicianId: string; position: Position; now: Date },
): Promise<Keeping> {
  const visit = await ownVisit(db, input.appointmentId, input.technicianId);
  if (visit === null) return "not_found";
  if (!visit.underWay) return "not_sharing";
  const { lat, lng, accuracy_m: accuracy, at } = input.position;
  await db.batch([
    db
      .prepare(
        `INSERT INTO visit_positions (appointment_id, technician_id, lat, lng, accuracy_m, at, received_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT (appointment_id) DO UPDATE SET
           lat = excluded.lat, lng = excluded.lng, accuracy_m = excluded.accuracy_m, at = excluded.at,
           received_at = excluded.received_at
         WHERE excluded.at >= visit_positions.at`,
      )
      .bind(input.appointmentId, input.technicianId, lat, lng, accuracy, at, input.now.toISOString()),
    sosPositionStatement(db, input.technicianId, input.position),
  ]);
  return "kept";
}

/** The technician's open SOS brought up to date with a later reading; nothing where none is open. */
function sosPositionStatement(db: D1Database, technicianId: string, position: Position): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE sos_alerts SET lat = ?2, lng = ?3, accuracy_m = ?4, position_at = ?5
        WHERE technician_id = ?1 AND handled_at IS NULL AND (position_at IS NULL OR position_at <= ?5)`,
    )
    .bind(technicianId, position.lat, position.lng, position.accuracy_m, position.at);
}

/** Deletes the positions kept past POSITION_KEPT_HOURS, as a visit whose close never came would leave them. */
export function sweepPositionsStatement(db: D1Database, now: Date): D1PreparedStatement {
  const before = new Date(now.getTime() - POSITION_KEPT_HOURS * 60 * 60 * 1000).toISOString();
  return db.prepare("DELETE FROM visit_positions WHERE received_at < ?1").bind(before);
}

/** The technician's name, as ops know them, for the page. */
export async function technicianNameOf(db: D1Database, technicianId: string): Promise<string> {
  const row = await db
    .prepare("SELECT name FROM technicians WHERE id = ?1")
    .bind(technicianId)
    .first<{ name: string }>();
  return row?.name ?? technicianId;
}

/** An SOS as the technician's phone is told it. */
export interface OwnSos {
  readonly id: string;
  readonly sent_at: string;
  readonly safe: boolean;
  readonly handled: boolean;
  /** The keys of the holds it stands for. */
  readonly holds: readonly string[];
}

/** The newest holds an SOS keeps: one older that comes again raises it again. */
const HOLDS_KEPT = 50;

/** The keys on any SOS of the technician's. */
const HOLDS_OF = "SELECT h.value FROM sos_alerts k, json_each(k.holds) h WHERE k.technician_id = ?1";

/**
 * When one raised at `now` was: later than every one before it, though it was slower to be written than one that came
 * after it, so the later of two times is always the later SOS.
 */
const raisedAt = (now: string): string =>
  `(SELECT MAX(${now}, COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', MAX(t.sent_at), '+0.001 seconds'), ''))
      FROM sos_alerts t WHERE t.technician_id = ?1)`;

/**
 * The technician's SOS not yet handled; null for none. Asked what became of a `hold`: the one ops have open and are not
 * told is safe; else, for a hold that any SOS of theirs stands for, the one said safe that ops have yet to handle, or
 * its own, handled; null where it never reached us.
 */
export async function sosOf(db: D1Database, technicianId: string, hold: string | null): Promise<OwnSos | null> {
  const row = await db
    .prepare(
      `SELECT id, sent_at, safe_at, handled_at, holds FROM sos_alerts
        WHERE technician_id = ?1
          AND ((handled_at IS NULL AND (?2 IS NULL OR safe_at IS NULL OR ?2 IN (${HOLDS_OF})))
               OR EXISTS (SELECT 1 FROM json_each(holds) WHERE value = ?2))
        ORDER BY handled_at IS NULL DESC
        LIMIT 1`,
    )
    .bind(technicianId, hold)
    .first<{ id: string; sent_at: string; safe_at: string | null; handled_at: string | null; holds: string }>();
  if (row === null) return null;
  return {
    id: row.id,
    sent_at: row.sent_at,
    safe: row.safe_at !== null,
    handled: row.handled_at !== null,
    holds: JSON.parse(row.holds) as string[],
  };
}

/**
 * Raises the technician's SOS, on the visit they are on where there is one. A second hold while the first is open is the
 * first, its position brought up to date; one after they said they are safe raises it again, from now, on the visit
 * this one carries, its position brought up to date where it carries a later one. A `hold` that reached us before, or that
 * they said they are safe after, raises nothing. `fresh` says whether this one raised it, so ops are paged for each.
 */
export async function raiseSos(
  db: D1Database,
  input: {
    technicianId: string;
    /** Its key; null from an app that gives none. */
    hold: string | null;
    appointmentId: string | null;
    position: Position | null;
    now: Date;
  },
): Promise<OwnSos & { readonly fresh: boolean }> {
  const { position } = input;
  // Each hold has a key, so an "I'm safe" from before one is told from an "I'm safe" after it.
  const hold = input.hold ?? crypto.randomUUID();
  const results = await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO sos_alerts (technician_id, id, appointment_id, lat, lng, accuracy_m, position_at, sent_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ${raisedAt("?8")} WHERE ?9 NOT IN (${HOLDS_OF})`,
      )
      .bind(
        input.technicianId,
        crypto.randomUUID(),
        input.appointmentId,
        position?.lat ?? null,
        position?.lng ?? null,
        position?.accuracy_m ?? null,
        position?.at ?? null,
        input.now.toISOString(),
        hold,
      ),
    // Said safe, and in need again: it is raised again, from now.
    db
      .prepare(
        `UPDATE sos_alerts SET safe_at = NULL, sent_at = ${raisedAt("?2")}, appointment_id = ?3
          WHERE technician_id = ?1 AND handled_at IS NULL AND safe_at IS NOT NULL AND ?4 NOT IN (${HOLDS_OF})`,
      )
      .bind(input.technicianId, input.now.toISOString(), input.appointmentId, hold),
    db
      .prepare(
        `UPDATE sos_alerts SET holds =
                json_insert(CASE WHEN json_array_length(holds) < ?3 THEN holds ELSE json_remove(holds, '$[0]') END, '$[#]', ?2)
          WHERE technician_id = ?1 AND handled_at IS NULL AND ?2 NOT IN (${HOLDS_OF})`,
      )
      .bind(input.technicianId, hold, HOLDS_KEPT),
    ...(position === null ? [] : [sosPositionStatement(db, input.technicianId, position)]),
  ]);
  const sos = await sosOf(db, input.technicianId, hold);
  if (sos === null) throw new Error("sos_not_kept");
  const changed = (results[0]?.meta.changes ?? 0) + (results[1]?.meta.changes ?? 0);
  return { ...sos, fresh: changed > 0 };
}

/**
 * Whether ops are to be paged now with the SOS, or with its "I'm safe": once, and again only once
 * PAGE_AGAIN_AFTER_MINUTES have passed since the last, which it notes. An SOS raised again after a safe ops were told
 * is paged at once all the same, so ops' last word is never "safe" while it stands.
 */
export async function pageDue(
  db: D1Database,
  input: { id: string; kind: "sos" | "safe"; now: Date },
): Promise<boolean> {
  const before = new Date(input.now.getTime() - PAGE_AGAIN_AFTER_MINUTES * 60_000).toISOString();
  // Each page's note of when it last went, taken only where the last is old enough.
  const noted =
    input.kind === "sos"
      ? db.prepare(
          `UPDATE sos_alerts SET paged_at = ?2
            WHERE id = ?1 AND handled_at IS NULL
              AND (paged_at IS NULL OR paged_at < ?3 OR (safe_paged_at IS NOT NULL AND safe_paged_at >= paged_at))`,
        )
      : db.prepare(
          `UPDATE sos_alerts SET safe_paged_at = ?2
            WHERE id = ?1 AND handled_at IS NULL AND safe_at IS NOT NULL
              AND (safe_paged_at IS NULL OR safe_paged_at < ?3)`,
        );
  const due = await noted.bind(input.id, input.now.toISOString(), before).run();
  return due.meta.changes > 0;
}

/** A closer reading of where the technician is, for their open SOS; it raises nothing again and pages nobody. */
export async function updateSosPosition(
  db: D1Database,
  input: { id: string; technicianId: string; position: Position },
): Promise<"updated" | "not_found"> {
  const open = await sosOf(db, input.technicianId, null);
  if (open?.id !== input.id) return "not_found";
  await sosPositionStatement(db, input.technicianId, input.position).run();
  return "updated";
}

/** What an "I'm safe" was said of: when that SOS was raised, and each hold said by then. */
export interface SaidOf {
  readonly sent_at: string;
  readonly holds: readonly string[];
}

/**
 * The technician says they are safe; their SOS stays open until ops mark it handled. "already" for one said safe
 * before, so ops are told once. It is taken only of the SOS as it was when they said so: raised again since, or held again
 * by a hold it does not name, it is "not_found", and ops go on. Those it names that have not reached us are the SOS's from
 * now on, so none calls ops again as it comes. An app that says not what it was said of is taken at its word.
 */
export async function sayingSafe(
  db: D1Database,
  input: { id: string; technicianId: string; of: SaidOf | null; now: Date },
): Promise<"said" | "already" | "not_found"> {
  const saidOf = `technician_id = ?1 AND id = ?2 AND handled_at IS NULL
    AND (?3 IS NULL OR (sent_at = ?3
         AND NOT EXISTS (SELECT 1 FROM json_each(holds) WHERE value NOT IN (SELECT value FROM json_each(?4)))))`;
  const of = [input.technicianId, input.id, input.of?.sent_at ?? null, JSON.stringify(input.of?.holds ?? [])];
  const [said, named] = await db.batch([
    db
      .prepare(`UPDATE sos_alerts SET safe_at = ?5 WHERE ${saidOf} AND safe_at IS NULL`)
      .bind(...of, input.now.toISOString()),
    db
      .prepare(
        `UPDATE sos_alerts SET holds = (
           SELECT json_group_array(value) FROM (
             SELECT * FROM (
               SELECT value, 0 AS new, key AS place FROM json_each(sos_alerts.holds)
               UNION ALL
               SELECT value, 1, key FROM json_each(?4) WHERE value NOT IN (${HOLDS_OF})
               ORDER BY new DESC, place DESC LIMIT ?5)
             ORDER BY new, place))
          WHERE ${saidOf}`,
      )
      .bind(...of, HOLDS_KEPT),
  ]);
  if ((said?.meta.changes ?? 0) > 0) return "said";
  return (named?.meta.changes ?? 0) > 0 ? "already" : "not_found";
}

/** An SOS as the console's banner shows it, and no more. */
export interface OpenSos {
  readonly id: string;
  readonly technician: { readonly name: string };
  readonly visit: { readonly starts_at: string; readonly client_name: string | null } | null;
  readonly position: { readonly lat: number; readonly lng: number; readonly at: string } | null;
  readonly sent_at: string;
  readonly safe_at: string | null;
}

interface OpenSosRow {
  id: string;
  technician_id: string;
  technician_name: string;
  appointment_id: string | null;
  starts_at: string | null;
  client_name: string | null;
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  position_at: string | null;
  sent_at: string;
  safe_at: string | null;
}

/** Every SOS not yet handled, oldest first, with whose it is, the visit they were on and where they were last. */
export async function openSosList(db: D1Database, reached: PlacesReached): Promise<OpenSos[]> {
  const { results } = await db
    .prepare(
      `SELECT s.id, s.technician_id, t.name AS technician_name, s.appointment_id, a.window_start AS starts_at,
              p.name AS client_name, s.lat, s.lng, s.accuracy_m, s.position_at, s.sent_at, s.safe_at
         FROM sos_alerts s
         JOIN technicians t ON t.id = s.technician_id
         LEFT JOIN appointments a ON a.id = s.appointment_id
         LEFT JOIN people p ON p.id = a.person_id AND p.erased_at IS NULL
        WHERE s.handled_at IS NULL AND ${withinReach("technician", "t", "?1")}
        ORDER BY s.sent_at`,
    )
    .bind(reachBinding(reached))
    .all<OpenSosRow>();
  return results.map((row) => ({
    id: row.id,
    technician: { name: row.technician_name },
    visit: row.starts_at === null ? null : { starts_at: row.starts_at, client_name: row.client_name },
    position:
      row.lat === null || row.lng === null || row.position_at === null
        ? null
        : { lat: row.lat, lng: row.lng, at: row.position_at },
    sent_at: row.sent_at,
    safe_at: row.safe_at,
  }));
}

/** Ops mark an SOS handled: who and when are kept, and where the technician was is blanked. */
export async function handleSos(
  db: D1Database,
  input: { id: string; by: string; now: Date },
): Promise<"handled" | "not_found"> {
  const handled = await db
    .prepare(
      `UPDATE sos_alerts SET handled_at = ?2, handled_by = ?3, lat = NULL, lng = NULL, accuracy_m = NULL,
              position_at = NULL
        WHERE id = ?1 AND handled_at IS NULL`,
    )
    .bind(input.id, input.now.toISOString(), input.by)
    .run();
  return handled.meta.changes > 0 ? "handled" : "not_found";
}
