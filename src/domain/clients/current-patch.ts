// The hair patch a person wears that we did not supply (docs/decisions/0407-the-patch-they-wear.md), as Care record it on
// their page or a technician at a visit. Each time it is recorded is a row of its own, the last standing; nothing is
// asked or shown of one once we have fitted them, as they then wear ours.

import type { PatchKind } from "../../config/patch-kinds.ts";
import { callDay, endsMonth, monthsWorn, type MonthsWorn, type PatchRule } from "../../policy/current-patch.ts";
import { auditStatement, type AuditEntry } from "../platform/audit.ts";
import { FITTED } from "./fitted.ts";

/** A patch as it is recorded: its type, and the months it was fitted and ends. */
export interface PatchWorn {
  readonly kind: PatchKind;
  readonly fitted_month: string | null;
  readonly ends_month: string | null;
}

/** The patch on record, null until one is, and whether they asked not to be called about it. */
interface CurrentPatch {
  readonly patch: PatchWorn | null;
  readonly calls_stopped: boolean;
}

/** What Care see of it: also the day they call, and how long each type is worn, for the end of another. */
export interface PatchForCare extends CurrentPatch {
  /** India's day; null with no end to call before, or once they asked not to be called. */
  readonly call_on: string | null;
  readonly months_worn: MonthsWorn;
}

export function patchForCare(current: CurrentPatch | null, rule: PatchRule): PatchForCare | null {
  if (current === null) return null;
  const ends = current.calls_stopped ? null : (current.patch?.ends_month ?? null);
  return {
    ...current,
    call_on: ends === null ? null : callDay(ends, rule.call_days),
    months_worn: monthsWorn(rule),
  };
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
  readonly calls_stopped_at: string | null;
}

/** The patch they wear now; null for one we have fitted. */
export async function currentPatchOf(db: D1Database, personId: string): Promise<CurrentPatch | null> {
  const [fitted, worn] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT ${FITTED} AS fitted`).bind(personId),
    db
      .prepare(
        `SELECT kind, fitted_month, ends_month, calls_stopped_at FROM current_patches
         WHERE person_id = ?1 AND replaced_at IS NULL`,
      )
      .bind(personId),
  ]);
  if (fitted?.results[0]?.fitted === 1) return null;
  const row = worn?.results[0] as PatchRow | undefined;
  if (row === undefined) return { patch: null, calls_stopped: false };
  const { calls_stopped_at, ...patch } = row;
  return { patch, calls_stopped: calls_stopped_at !== null };
}

/** The row now standing is replaced by one recorded at `?2`, its ask not to be called carried on. */
function replaceStatements(
  db: D1Database,
  personId: string,
  patch: PatchWorn,
  recorded: { readonly at: string; readonly appointmentId: string | null; readonly stopped: string | null },
): D1PreparedStatement[] {
  return [
    db
      .prepare("UPDATE current_patches SET replaced_at = ?2 WHERE person_id = ?1 AND replaced_at IS NULL")
      .bind(personId, recorded.at),
    db
      .prepare(
        `INSERT INTO current_patches (id, person_id, kind, fitted_month, ends_month, calls_stopped_at, appointment_id,
           recorded_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
      )
      .bind(
        ...[crypto.randomUUID(), personId, patch.kind, patch.fitted_month, patch.ends_month],
        ...[recorded.stopped, recorded.appointmentId, recorded.at],
      ),
  ];
}

const standing = (db: D1Database, personId: string): Promise<PatchRow | null> =>
  db
    .prepare(
      `SELECT kind, fitted_month, ends_month, calls_stopped_at FROM current_patches
       WHERE person_id = ?1 AND replaced_at IS NULL`,
    )
    .bind(personId)
    .first<PatchRow>();

const same = (was: PatchRow | null, now: PatchWorn): boolean =>
  was !== null && was.kind === now.kind && was.fitted_month === now.fitted_month && was.ends_month === now.ends_month;

/**
 * Care's word on it, audited. A patch that has not changed keeps its row, and so any call about it already closed; only
 * whether they may be called is then written.
 */
export async function setCurrentPatch(
  db: D1Database,
  input: {
    readonly personId: string;
    readonly patch: PatchWorn;
    readonly callsStopped: boolean;
    readonly now: Date;
    readonly audit: Omit<AuditEntry, "action" | "subject" | "detail">;
  },
): Promise<void> {
  const { personId, patch, now } = input;
  const at = now.toISOString();
  const was = await standing(db, personId);
  const stopped = input.callsStopped ? (was?.calls_stopped_at ?? at) : null;
  const entry = {
    ...input.audit,
    action: "client.current_patch" as const,
    subject: { kind: "person", id: personId },
    detail: { was: was?.kind ?? null, kind: patch.kind, calls_stopped: input.callsStopped },
  };
  const written = same(was, patch)
    ? [
        db
          .prepare("UPDATE current_patches SET calls_stopped_at = ?2 WHERE person_id = ?1 AND replaced_at IS NULL")
          .bind(personId, stopped),
      ]
    : replaceStatements(db, personId, patch, { at, appointmentId: null, stopped });
  await db.batch([...written, auditStatement(db, entry, now)]);
}

/**
 * A technician's record of it at a visit, its end worked out. The same patch as stands changes nothing, so an end Care
 * set is kept, and one sent twice is recorded once; nor is one written for a person we have fitted since.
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
  },
): Promise<D1PreparedStatement[]> {
  const { personId, appointmentId, kind, fittedMonth } = seen;
  if ((await currentPatchOf(db, personId)) === null) return [];
  const was = await standing(db, personId);
  if (was !== null && was.kind === kind && was.fitted_month === fittedMonth) return [];
  const patch = { kind, fitted_month: fittedMonth, ends_month: endsMonth(kind, fittedMonth, seen.worn) };
  const stopped = was?.calls_stopped_at ?? null;
  return replaceStatements(db, personId, patch, { at: seen.now.toISOString(), appointmentId, stopped });
}
