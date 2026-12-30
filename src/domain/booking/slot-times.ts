// The times of each day's half-slots, as ops set them in the console (docs/decisions/0102-window-times.md;
// src/policy/slot-times.ts). The table holds a change or two a year, so it is read whole wherever a day's times are
// needed, and each day takes the change in force on it.

import type { BookingWindow } from "../../config/scheduling.ts";
import { indiaDate, indiaInstant, indiaTime } from "../../lib/india-time.ts";
import {
  DEFAULT_SLOT_TIMES,
  earliestAppliesFrom,
  slotTimesProblems,
  windowAt,
  type SlotTimes,
} from "../../policy/slot-times.ts";
import { auditStatementIfWritten, opsEntry, type AuditEntry, type Written } from "../platform/audit.ts";
import { auditIfChanged, putBackAsTaken, type PutBack } from "../platform/put-back.ts";
import { statusIn, VISIT_LIVE } from "../../config/statuses.ts";
import { z } from "zod";
import { storedJson } from "../../lib/stored-json.ts";

/** A change of times, from the day it applies. */
interface SlotTimesChange extends SlotTimes {
  readonly appliesFrom: string;
  readonly setBy: string;
  readonly setAt: string;
}

/** The times in force on each day, and where an instant falls by them. */
export interface SlotSchedule {
  /** Every change ops made, the earliest first. */
  readonly changes: readonly SlotTimesChange[];
  on(date: string): SlotTimes;
  /** The day in India an instant falls on, its time of day there, and its window by that day's times. */
  at(instant: Date | string): { readonly date: string; readonly time: string; readonly window: BookingWindow };
}

/** The schedule these changes make; with none, every day keeps the times in code. */
function scheduleOf(changes: readonly SlotTimesChange[]): SlotSchedule {
  const earliestFirst = [...changes].sort((a, b) => a.appliesFrom.localeCompare(b.appliesFrom));
  const on = (date: string): SlotTimes =>
    earliestFirst.findLast((change) => change.appliesFrom <= date) ?? DEFAULT_SLOT_TIMES;
  return {
    changes: earliestFirst,
    on,
    at(instant) {
      const when = typeof instant === "string" ? new Date(instant) : instant;
      const date = indiaDate(when);
      const time = indiaTime(when);
      return { date, time, window: windowAt(time, on(date)) };
    },
  };
}

interface ChangeRow {
  applies_from: string;
  unit_starts: string;
  day_end: string;
  set_by: string;
  set_at: string;
}

/** The start of each slot of a day, as each change of slot times keeps them. */
const UNIT_STARTS = z.array(z.string());

export async function loadSlotSchedule(db: D1Database): Promise<SlotSchedule> {
  const { results } = await db
    .prepare("SELECT applies_from, unit_starts, day_end, set_by, set_at FROM slot_times ORDER BY applies_from")
    .all<ChangeRow>();
  return scheduleOf(
    results.map((row) => ({
      appliesFrom: row.applies_from,
      unitStarts: storedJson(UNIT_STARTS, row.unit_starts, "slot_times.unit_starts"),
      dayEnd: row.day_end,
      setBy: row.set_by,
      setAt: row.set_at,
    })),
  );
}

/** The last day any client's visit is booked, or held for payment or to be booked, on; null where there is none. */
async function lastBookedDate(db: D1Database): Promise<string | null> {
  const [visit, hold] = await db.batch<{ last: string | null }>([
    db.prepare(
      `SELECT MAX(window_start) AS last FROM appointments
       WHERE deleted_at IS NULL AND ${statusIn("status", VISIT_LIVE)}`,
    ),
    db.prepare("SELECT MAX(date) AS last FROM slot_holds WHERE state = 'held'"),
  ]);
  const visitLast = visit?.results[0]?.last ?? null;
  const dates = [visitLast === null ? null : indiaDate(new Date(visitLast)), hold?.results[0]?.last ?? null];
  return dates.reduce<string | null>(
    (latest, date) => (date !== null && (latest === null || date > latest) ? date : latest),
    null,
  );
}

/** The earliest day a change of times may apply from now (earliestAppliesFrom, src/policy/slot-times.ts). */
export async function earliestChange(db: D1Database, now: Date, horizonDays: number): Promise<string> {
  const schedule = await loadSlotSchedule(db);
  const lastChange = schedule.changes.at(-1)?.appliesFrom ?? null;
  return earliestAppliesFrom(indiaDate(now), horizonDays, await lastBookedDate(db), lastChange);
}

type SlotTimesSet =
  | { readonly kind: "set"; readonly appliesFrom: string }
  | { readonly kind: "invalid"; readonly problems: readonly string[] }
  /** Before the earliest day a change may apply from, which is said; or a visit was booked there meanwhile. */
  | { readonly kind: "too_soon"; readonly earliest: string };

/** No visit is held or booked on a day or later, bound with its first instant in India. */
const nothingFrom = (day: string, instant: string) =>
  `NOT EXISTS (SELECT 1 FROM slot_holds WHERE state = 'held' AND date >= ${day})
           AND NOT EXISTS (
             SELECT 1 FROM appointments WHERE deleted_at IS NULL
               AND ${statusIn("status", VISIT_LIVE)} AND window_start >= ${instant})`;

/** A change of times as it was withdrawn, with the day of the one before it; null for the times in code. */
export interface TimesTaken {
  readonly appliesFrom: string;
  readonly times: SlotTimes;
  readonly before: string | null;
}

const LAST = "SELECT MAX(applies_from) FROM slot_times";
/** A change's own columns, as its row and the entry of its withdrawal both hold them. */
const heldAs = ({ appliesFrom, times }: Omit<TimesTaken, "before">) =>
  [appliesFrom, JSON.stringify(times.unitStarts), times.dayEnd] as const;

/**
 * Withdraws the last change of times, audited in the same batch, and answers what it took: only while no visit is booked
 * or held on its day or later, so nobody was offered its times. Another change set after it is withdrawn first.
 */
export async function withdrawSlotTimes(
  db: D1Database,
  input: Written & { readonly appliesFrom: string },
): Promise<TimesTaken | "not_found" | "in_use"> {
  const { appliesFrom, now } = input;
  const change = await db
    .prepare("SELECT id, unit_starts, day_end FROM slot_times WHERE applies_from = ?1")
    .bind(appliesFrom)
    .first<Pick<ChangeRow, "unit_starts" | "day_end"> & { id: string }>();
  if (change === null) return "not_found";
  const { id, ...times } = change;
  const subject = { kind: "slot_times", id: appliesFrom };
  const entry = opsEntry(input, "slot_times.withdraw", subject, { applies_from: appliesFrom, ...times });
  const [gone, , left] = await db.batch<{ last: string | null; stands: number }>([
    db
      .prepare(
        `DELETE FROM slot_times WHERE id = ?1
           AND NOT EXISTS (SELECT 1 FROM slot_times WHERE applies_from > ?2) AND ${nothingFrom("?2", "?3")}`,
      )
      .bind(id, appliesFrom, indiaInstant(appliesFrom, "00:00").toISOString()),
    auditIfChanged(db, entry, now),
    db.prepare(`SELECT (${LAST}) AS last, EXISTS (SELECT 1 FROM slot_times WHERE id = ?1) AS stands`).bind(id),
  ]);
  const now_ = left?.results[0];
  if (gone?.meta.changes !== 1) return now_?.stands === 1 ? "in_use" : "not_found";
  const unitStarts = storedJson(UNIT_STARTS, times.unit_starts, "slot_times.unit_starts");
  return { appliesFrom, times: { unitStarts, dayEnd: times.day_end }, before: now_?.last ?? null };
}

/**
 * A change withdrawn, set again as it was: while its day is still to come, the last change is the one that was before
 * it, and no visit is booked or held on its day or later. Its day may be nearer than a new change's, so it is one a
 * withdrawal's own entry holds.
 */
export function putBackSlotTimes(db: D1Database, input: Written & { readonly undo: TimesTaken }): Promise<PutBack> {
  const { undo, actor, now } = input;
  const { appliesFrom, before } = undo;
  const held = heldAs(undo);
  return putBackAsTaken(db, {
    update: db
      .prepare(
        `INSERT INTO slot_times (id, applies_from, unit_starts, day_end, set_by, set_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6
         WHERE ?2 > ?7 AND (${LAST}) IS ?8 AND (?8 IS NULL OR ?8 < ?2) AND ${nothingFrom("?2", "?9")}
           AND EXISTS (SELECT 1 FROM audit_log WHERE subject_kind = 'slot_times' AND subject_id = ?2
             AND action = 'slot_times.withdraw' AND detail ->> 'unit_starts' = ?3 AND detail ->> 'day_end' = ?4)`,
      )
      .bind(
        ...[crypto.randomUUID(), ...held, actor.id, now.toISOString()],
        ...[indiaDate(now), before, indiaInstant(appliesFrom, "00:00").toISOString()],
      ),
    stands: db
      .prepare(
        `SELECT EXISTS (SELECT 1 FROM slot_times WHERE applies_from = ?1 AND unit_starts = ?2 AND day_end = ?3) AS same`,
      )
      .bind(...held),
    entry: opsEntry(
      input,
      "slot_times.set",
      { kind: "slot_times", id: appliesFrom },
      { applies_from: appliesFrom, put_back: true },
    ),
    now,
  });
}

/**
 * Adds a change of times from a day, audited in the same batch. It is written only if, as it is written, no change
 * applies from that day or later and no visit is booked or held on that day or later; so two members of staff saving
 * at once, or a visit booked meanwhile, cannot leave a booked visit under times it was not booked by.
 */
export async function setSlotTimes(
  db: D1Database,
  input: {
    readonly times: SlotTimes;
    readonly appliesFrom: string;
    readonly staff: string;
    readonly now: Date;
    readonly horizonDays: number;
    readonly audit: AuditEntry;
  },
): Promise<SlotTimesSet> {
  const problems = slotTimesProblems(input.times);
  if (problems.length > 0) return { kind: "invalid", problems };

  const earliest = await earliestChange(db, input.now, input.horizonDays);
  if (input.appliesFrom < earliest) return { kind: "too_soon", earliest };

  const id = crypto.randomUUID();
  const at = input.now.toISOString();
  const fromInstant = indiaInstant(input.appliesFrom, "00:00").toISOString();
  await db.batch([
    db
      .prepare(
        `INSERT INTO slot_times (id, applies_from, unit_starts, day_end, set_by, set_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6
         WHERE NOT EXISTS (SELECT 1 FROM slot_times WHERE applies_from >= ?2) AND ${nothingFrom("?2", "?7")}`,
      )
      .bind(
        id,
        input.appliesFrom,
        JSON.stringify(input.times.unitStarts),
        input.times.dayEnd,
        input.staff,
        at,
        fromInstant,
      ),
    auditStatementIfWritten(db, input.audit, input.now, { table: "slot_times", id }),
  ]);
  const written = await db.prepare("SELECT 1 FROM slot_times WHERE id = ?1").bind(id).first();
  if (written === null) return { kind: "too_soon", earliest: await earliestChange(db, input.now, input.horizonDays) };
  return { kind: "set", appliesFrom: input.appliesFrom };
}
