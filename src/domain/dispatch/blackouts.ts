// Blackout days: the days no visit is offered on, set by ops in Settings
// (visit_blackouts; docs/decisions/0088-every-policy-in-the-console.md).
//
// A day blacked out is offered to nobody and held for nobody, in the app or from
// the site (loadBlackouts, src/domain/booking/occupancy.ts; docs/decisions/0068-a-paid-hold-is-kept.md).
// It moves no visit already booked on it: ops are told how many there are, and
// move them on the dispatch board. Each change is written in one batch with its
// audit entry (ADR 0031), which keeps the days, and each day the change replaced
// or took away with the Access identity that had set it. Never the reason: it is
// text ops type, and the log holds IDs, counts and codes only and is never
// blanked, so the reason lives in visit_blackouts alone.
//
// A day may be closed everywhere (visit_blackouts) or in one city alone (city_blackouts), where a local holiday
// closes nowhere else (docs/decisions/0119-blackouts-by-city-and-trained-fitters.md).

import { addDays } from "../../lib/india-time.ts";
import { isBlackoutReason } from "../../policy/blackouts.ts";
import { auditStatement, auditStatementOver, opsEntry, type AuditActor } from "../platform/audit.ts";
import { putBackAsTaken, type PutBack } from "../platform/put-back.ts";
import { statusIn, VISIT_NOT_BEGUN } from "../../config/statuses.ts";

/** The most days one press blacks out: a month, so a typed year cannot close the diary. */
export const BLACKOUT_MAX_DAYS = 31;

interface Blackout {
  readonly date: string;
  /** The city it is closed in; null for every city. */
  readonly city: string | null;
  readonly reason: string;
  /** Null for a day written by the runbook's SQL before the console had a screen for it. */
  readonly set_by: string | null;
  readonly set_at: string | null;
  /** Visits still booked on the day, which the blackout did not move. */
  readonly booked: number;
}

/**
 * Each blacked-out day from `today` on, with the visits still booked on it: those whose start falls on the day in
 * India, from its midnight (18:30 the day before in UTC) to the next.
 */
export async function blackoutsFrom(db: D1Database, today: string): Promise<Blackout[]> {
  const { results } = await db
    .prepare(
      `SELECT b.date, NULL AS city, b.reason, b.set_by, b.set_at, ${bookedOn("1 = 1")} AS booked
       FROM visit_blackouts b WHERE b.date >= ?1
       UNION ALL
       SELECT b.date, b.city, b.reason, b.set_by, b.set_at, ${bookedOn("a.service_city = b.city")} AS booked
       FROM city_blackouts b WHERE b.date >= ?1
       ORDER BY 2, 1`,
    )
    .bind(today)
    .all<Blackout>();
  return results;
}

/** The visits still booked on blackout `b`'s day, in India, from its midnight to the next, that `where` keeps. */
const bookedOn = (where: string) => `(SELECT COUNT(*) FROM appointments a
  WHERE a.deleted_at IS NULL AND ${statusIn("a.status", VISIT_NOT_BEGUN)} AND ${where}
    AND a.window_start >= strftime('%Y-%m-%dT%H:%M:%fZ', b.date, '-330 minutes')
    AND a.window_start < strftime('%Y-%m-%dT%H:%M:%fZ', b.date, '+1 day', '-330 minutes'))`;

/**
 * The visits still booked from `from` to `to` in India, in one city or, with null, every city: what closing those days
 * would leave for ops to move, said before they are closed.
 */
export async function bookedBetween(
  db: D1Database,
  period: { readonly from: string; readonly to: string; readonly city: string | null },
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS booked FROM appointments a
       WHERE a.deleted_at IS NULL AND ${statusIn("a.status", VISIT_NOT_BEGUN)}
         AND (?3 IS NULL OR a.service_city = ?3)
         AND a.window_start >= strftime('%Y-%m-%dT%H:%M:%fZ', ?1, '-330 minutes')
         AND a.window_start < strftime('%Y-%m-%dT%H:%M:%fZ', ?2, '+1 day', '-330 minutes')`,
    )
    .bind(period.from, period.to, period.city)
    .first<{ booked: number }>();
  return row?.booked ?? 0;
}

/** Every date from `from` to `to`, both ends included. */
function datesBetween(from: string, to: string): string[] {
  const dates: string[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) dates.push(date);
  return dates;
}

/** Why a period was refused: the field that is wrong. */
type PeriodRefusal = "from" | "to";

/**
 * A period ops may offer again: from today on, and the right way round. Any length, since it only takes back days
 * already held, and the list runs held days together into one period.
 */
export function periodRefusal(period: { from: string; to: string }, today: string): PeriodRefusal | null {
  if (period.from < today) return "from";
  if (period.to < period.from) return "to";
  return null;
}

/**
 * A period ops may black out: as above, and a month at most. The length is judged by its last day before any day is
 * listed, so a year typed wrong costs nothing to refuse.
 */
export function additionRefusal(period: { from: string; to: string }, today: string): PeriodRefusal | null {
  const refused = periodRefusal(period, today);
  if (refused !== null) return refused;
  return period.to > addDays(period.from, BLACKOUT_MAX_DAYS - 1) ? "to" : null;
}

/** A day as the audit log keeps it, once a change has replaced or taken it away: the day, and who had set it. */
interface HeldDay {
  readonly date: string;
  readonly set_by: string | null;
}

const heldBetween = async (db: D1Database, change: Change): Promise<HeldDay[]> => {
  const held =
    change.city === null
      ? db.prepare("SELECT date, set_by FROM visit_blackouts WHERE date BETWEEN ?1 AND ?2 ORDER BY date")
      : db.prepare("SELECT date, set_by FROM city_blackouts WHERE date BETWEEN ?1 AND ?2 AND city = ?3 ORDER BY date");
  const bound =
    change.city === null ? held.bind(change.from, change.to) : held.bind(change.from, change.to, change.city);
  return (await bound.all<HeldDay>()).results;
};

interface Change {
  readonly from: string;
  readonly to: string;
  /** The one city it closes or opens; null for every city. */
  readonly city: string | null;
  readonly actor: AuditActor;
  readonly requestId: string;
  readonly now: Date;
}

/**
 * Blacks out every day from `from` to `to`. A day already blacked out takes the reason given now, and the audit entry
 * names it and who had set it. The period has passed additionRefusal.
 */
export async function addBlackouts(db: D1Database, change: Change & { readonly reason: string }): Promise<void> {
  const dates = datesBetween(change.from, change.to);
  const replaced = await heldBetween(db, change);
  const at = change.now.toISOString();
  const close = (date: string) =>
    change.city === null
      ? db
          .prepare(
            `INSERT INTO visit_blackouts (date, reason, set_by, set_at) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT (date) DO UPDATE SET reason = excluded.reason, set_by = excluded.set_by, set_at = excluded.set_at`,
          )
          .bind(date, change.reason, change.actor.id, at)
      : db
          .prepare(
            `INSERT INTO city_blackouts (date, city, reason, set_by, set_at) VALUES (?1, ?5, ?2, ?3, ?4)
             ON CONFLICT (date, city) DO UPDATE
               SET reason = excluded.reason, set_by = excluded.set_by, set_at = excluded.set_at`,
          )
          .bind(date, change.reason, change.actor.id, at, change.city);
  await db.batch([
    ...dates.map(close),
    auditStatement(
      db,
      {
        surface: "ops",
        actor: change.actor,
        action: "blackout.add",
        subject: { kind: "blackout", id: change.from },
        requestId: change.requestId,
        detail: {
          from: change.from,
          to: change.to,
          city: change.city,
          days: dates.length,
          replaced: JSON.stringify(replaced),
        },
      },
      change.now,
    ),
  ]);
}

/** The days a removal took away, each with its reason: the first day asked, and the one city, or null for every city. */
export interface DaysTaken {
  readonly from: string;
  readonly city: string | null;
  readonly days: readonly { readonly date: string; readonly reason: string }[];
}

/** Where a city's closed days are, and every city's; `city` is bound either way, so each statement counts the same. */
const closedIn = (city: string | null, bound: string) =>
  city === null
    ? { table: "visit_blackouts", isIts: `${bound} IS NULL` }
    : { table: "city_blackouts", isIts: `city = ${bound}` };

/**
 * Offers the blacked-out days from `from` to `to` again, and answers what it took. "not_found" when none of them is
 * blacked out, and then nothing is recorded. The audit entry is written from the days themselves, ahead of the delete:
 * it names each one taken away and who had set it. The period has passed periodRefusal.
 */
export async function removeBlackouts(db: D1Database, change: Change): Promise<DaysTaken | "not_found"> {
  const { from, to, city, now } = change;
  const { table, isIts } = closedIn(city, "?3");
  const entry = opsEntry(change, "blackout.remove", { kind: "blackout", id: from }, { from, to, city, days: 0 });
  const [, opened] = await db.batch<{ date: string; reason: string }>([
    auditStatementOver(db, entry, now, {
      rows: `SELECT date, set_by FROM ${table} WHERE date BETWEEN ?10 AND ?11 AND ${closedIn(city, "?12").isIts} ORDER BY date`,
      detail: `'$.days', COUNT(*), '$.removed', json_group_array(json_object('date', date, 'set_by', set_by)) || ''`,
      binds: [from, to, city],
    }),
    db
      .prepare(`DELETE FROM ${table} WHERE date BETWEEN ?1 AND ?2 AND ${isIts} RETURNING date, reason`)
      .bind(from, to, city),
  ]);
  const days = (opened?.results ?? []).sort((one, other) => one.date.localeCompare(other.date));
  return days.length === 0 ? "not_found" : { from, city, days };
}

/** Whether every reason is one that may be given today, so that the days can be closed again as they were. */
export const mayGoBack = ({ days }: DaysTaken): boolean => days.every(({ reason }) => isBlackoutReason(reason));

/**
 * The days a removal took away closed again, each for its own reason: those still to come, not closed since, and named
 * by that removal's own entry. They are back where every day still to come is closed, and one at least as it was. The
 * audit entry names the days this wrote, never the rest of the run.
 */
export function putBackBlackouts(
  db: D1Database,
  back: Omit<Change, "from" | "to" | "city"> & { readonly undo: DaysTaken; readonly today: string },
): Promise<PutBack> {
  const { undo, today, actor, now } = back;
  const { from, city } = undo;
  const { table, isIts } = closedIn(city, "?2");
  const days = JSON.stringify(undo.days);
  return putBackAsTaken(db, {
    update: db
      .prepare(
        `INSERT INTO ${table} (date, reason, set_by, set_at${city === null ? "" : ", city"})
         SELECT day.value ->> 'date', day.value ->> 'reason', ?5, ?6${city === null ? "" : ", ?2"}
           FROM json_each(?1) day
          WHERE day.value ->> 'date' >= ?3 AND ?2 IS ?2 AND EXISTS (
            SELECT 1 FROM audit_log removal, json_each(removal.detail ->> 'removed') gone
             WHERE removal.subject_kind = 'blackout' AND removal.subject_id = ?4 AND removal.action = 'blackout.remove'
               AND removal.detail ->> 'city' IS ?2 AND gone.value ->> 'date' = day.value ->> 'date')
         ON CONFLICT DO NOTHING`,
      )
      .bind(days, city, today, from, actor.id, now.toISOString()),
    stands: db
      .prepare(
        `SELECT COUNT(*) = COUNT(closed.date) AND TOTAL(closed.reason = day.value ->> 'reason') > 0 AS same
           FROM json_each(?1) day LEFT JOIN ${table} closed ON closed.date = day.value ->> 'date' AND ${isIts}
          WHERE day.value ->> 'date' >= ?3`,
      )
      .bind(days, city, today),
    entry: auditStatementOver(
      db,
      opsEntry(back, "blackout.add", { kind: "blackout", id: from }, { from, to: from, city, put_back: true }),
      now,
      {
        rows: `SELECT date FROM ${table} WHERE changes() > 0 AND ${closedIn(city, "?10").isIts} AND set_by = ?4 AND set_at = ?1
                  AND EXISTS (SELECT 1 FROM json_each(?11) WHERE value ->> 'date' = date AND value ->> 'reason' = reason) ORDER BY date`,
        detail: `'$.from', MIN(date), '$.to', MAX(date), '$.days', COUNT(*), '$.closed', json_group_array(date) || ''`,
        binds: [city, days],
      },
    ),
    now,
  });
}
