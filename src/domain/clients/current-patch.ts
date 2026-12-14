// The hair patch a person wears that we did not supply (docs/decisions/0407-the-patch-they-wear.md), as Care record it on
// their page or a technician at a visit. Each time it is recorded is a row of its own, the last standing; nothing is
// asked or shown of one once we have fitted them, as they then wear ours.

import type { PatchKind } from "../../config/patch-kinds.ts";
import { callUpDay, endsMonth, monthsWorn, type MonthsWorn, type PatchRule } from "../../policy/current-patch.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { auditStatement, type AuditEntry } from "../platform/audit.ts";
import { FITTED } from "./fitted.ts";
import { askedNotSql } from "../../lib/asked-not.ts";

/** A patch as it is recorded: its type, and the months it was fitted and ends. */
interface PatchWorn {
  readonly kind: PatchKind;
  readonly fitted_month: string | null;
  readonly ends_month: string | null;
}

/** The patch on record, null until one is, and whether they asked not to be called about it. */
interface CurrentPatch {
  readonly patch: PatchWorn | null;
  readonly calls_stopped: boolean;
  /** Whether they asked us not to contact them at all, which is no patch's to say. */
  readonly no_contact: boolean;
  /** When it was recorded; null before one is. */
  readonly recorded_at: string | null;
}

/** What Care see of it: also the day they call, and how long each type is worn, for the end of another. */
export interface PatchForCare extends Omit<CurrentPatch, "recorded_at"> {
  /** India's day the call comes up; null with no end to call before, or once they asked not to be called. */
  readonly call_on: string | null;
  readonly months_worn: MonthsWorn;
}

export function patchForCare(current: CurrentPatch | null, rule: PatchRule): PatchForCare | null {
  if (current === null) return null;
  const { recorded_at: recordedAt, ...shown } = current;
  const ends = shown.calls_stopped || shown.no_contact ? null : (shown.patch?.ends_month ?? null);
  const recordedOn = recordedAt === null ? "" : indiaDate(new Date(recordedAt));
  const callOn = ends === null ? null : callUpDay(ends, rule.call_days, recordedOn);
  return { ...shown, call_on: callOn, months_worn: monthsWorn(rule) };
}

/** A patch as a technician asks of it: never when it ends, which is worked out, nor whether Care may call. */
export type PatchSeen = Pick<PatchWorn, "kind" | "fitted_month">;

export const patchSeen = (current: CurrentPatch | null): PatchSeen | null => {
  const patch = current?.patch ?? null;
  if (patch === null) return null;
  const { kind, fitted_month } = patch;
  return { kind, fitted_month };
};

interface PatchRow extends PatchWorn {
  readonly id: string;
  readonly calls_stopped_at: string | null;
  readonly recorded_at: string;
}

const PATCH_ROW = "id, kind, fitted_month, ends_month, calls_stopped_at, recorded_at";

/** The patch they wear now; null for one we have fitted. */
export async function currentPatchOf(db: D1Database, personId: string): Promise<CurrentPatch | null> {
  const [about, worn] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT ${FITTED} AS fitted, ${askedNotSql("?1")} AS asked_not`).bind(personId),
    db.prepare(`SELECT ${PATCH_ROW} FROM current_patches WHERE person_id = ?1 AND replaced_at IS NULL`).bind(personId),
  ]);
  if (about?.results[0]?.fitted === 1) return null;
  const noContact = about?.results[0]?.asked_not === 1;
  const row = worn?.results[0] as PatchRow | undefined;
  if (row === undefined) return { patch: null, calls_stopped: false, no_contact: noContact, recorded_at: null };
  const { kind, fitted_month, ends_month, recorded_at } = row;
  const stopped = row.calls_stopped_at !== null;
  return { patch: { kind, fitted_month, ends_month }, calls_stopped: stopped, no_contact: noContact, recorded_at };
}

/** That the person, ?1, is not erased, and that nothing of it was recorded since ?2; null for whenever it was. */
const MAY_BE_WRITTEN = `EXISTS (SELECT 1 FROM people WHERE id = ?1 AND erased_at IS NULL)
  AND NOT EXISTS (SELECT 1 FROM current_patches later WHERE later.person_id = ?1 AND later.recorded_at >= ?2)`;

interface Recorded {
  readonly id: string;
  readonly at: string;
  /** Null where Care recorded it. */
  readonly appointmentId: string | null;
  readonly stopped: string | null;
  /** When it was first said, sent again now: what was recorded since stands. Null for one said now. */
  readonly saidAt: string | null;
}

/** The row now standing is replaced by one just recorded, its ask not to be called carried on. */
function replaceStatements(
  db: D1Database,
  personId: string,
  patch: PatchWorn,
  { id, at, appointmentId, stopped, saidAt }: Recorded,
): D1PreparedStatement[] {
  return [
    db
      .prepare(
        `UPDATE current_patches SET replaced_at = ?3 WHERE person_id = ?1 AND replaced_at IS NULL AND ${MAY_BE_WRITTEN}`,
      )
      .bind(personId, saidAt, at),
    db
      .prepare(
        `INSERT INTO current_patches (id, person_id, kind, fitted_month, ends_month, calls_stopped_at, appointment_id,
           recorded_at) SELECT ?3, ?1, ?4, ?5, ?6, ?7, ?8, ?9 WHERE ${MAY_BE_WRITTEN}`,
      )
      .bind(
        ...[personId, saidAt, id, patch.kind, patch.fitted_month, patch.ends_month],
        ...[stopped, appointmentId, at],
      ),
  ];
}

const standing = (db: D1Database, personId: string): Promise<PatchRow | null> =>
  db
    .prepare(`SELECT ${PATCH_ROW} FROM current_patches WHERE person_id = ?1 AND replaced_at IS NULL`)
    .bind(personId)
    .first<PatchRow>();

const same = (was: PatchRow, now: PatchWorn): boolean =>
  was.kind === now.kind && was.fitted_month === now.fitted_month && was.ends_month === now.ends_month;

interface PatchSet {
  readonly personId: string;
  readonly patch: PatchWorn;
  /** Whether they asked not to be called about it; "as_before" to leave that as it stands. */
  readonly callsStopped: boolean | "as_before";
  readonly now: Date;
  readonly audit: Omit<AuditEntry, "action" | "subject" | "detail">;
}

/** Care's word on it, on its own. */
export async function setCurrentPatch(db: D1Database, set: PatchSet): Promise<void> {
  await db.batch(await currentPatchStatements(db, set));
}

/**
 * The same for a batch of the caller's, audited by its row alone: what they wear is for their page, which an erasure
 * clears, and the log is kept. A patch that has not changed keeps its row, and so any call about it already closed; only
 * whether they may be called is then written.
 */
export async function currentPatchStatements(db: D1Database, input: PatchSet): Promise<D1PreparedStatement[]> {
  const { personId, patch, now, callsStopped } = input;
  const at = now.toISOString();
  const was = await standing(db, personId);
  const stopping = callsStopped === "as_before" ? was !== null && was.calls_stopped_at !== null : callsStopped;
  const stopped = stopping ? (was?.calls_stopped_at ?? at) : null;
  const kept = was !== null && same(was, patch) ? was.id : null;
  const id = kept ?? crypto.randomUUID();
  const entry = {
    ...input.audit,
    action: "client.current_patch" as const,
    subject: { kind: "person", id: personId },
    detail: { patch: id },
  };
  const written =
    kept !== null
      ? [
          db
            .prepare("UPDATE current_patches SET calls_stopped_at = ?2 WHERE person_id = ?1 AND replaced_at IS NULL")
            .bind(personId, stopped),
        ]
      : replaceStatements(db, personId, patch, { id, at, appointmentId: null, stopped, saidAt: null });
  return [...written, auditStatement(db, entry, now)];
}

/**
 * A technician's record of it at a visit, its end worked out. The same patch as stands changes nothing, so an end Care
 * set is kept; a close sent again leaves what was recorded since it first reached us, as Care may have put it right; nor
 * is one written for a person we have fitted since, or erased.
 */
export async function patchSeenStatements(
  db: D1Database,
  seen: {
    readonly personId: string;
    readonly appointmentId: string;
    readonly kind: PatchKind;
    readonly fittedMonth: string | null;
    /** How long each type is worn, as ops set it. */
    readonly worn: MonthsWorn;
    readonly now: Date;
    /** When the close it came with first reached us, where it was sent again; null as it lands. */
    readonly firstSentAt: Date | null;
  },
): Promise<D1PreparedStatement[]> {
  const { personId, appointmentId, kind, fittedMonth } = seen;
  if ((await currentPatchOf(db, personId)) === null) return [];
  const was = await standing(db, personId);
  if (was !== null && was.kind === kind && was.fitted_month === fittedMonth) return [];
  const patch = { kind, fitted_month: fittedMonth, ends_month: endsMonth(kind, fittedMonth, seen.worn) };
  const stopped = was?.calls_stopped_at ?? null;
  return replaceStatements(db, personId, patch, {
    ...{ id: crypto.randomUUID(), at: seen.now.toISOString(), appointmentId, stopped },
    saidAt: seen.firstSentAt?.toISOString() ?? null,
  });
}
