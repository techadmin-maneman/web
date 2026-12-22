// The hair patch a person wears that we did not supply (docs/decisions/0407-the-patch-they-wear.md), as Care record it on
// their page or a technician at a visit. Each time it is recorded is a row of its own, the last standing; nothing is
// asked or shown of one once we have fitted them, as they then wear ours.

import type { PatchKind } from "../../config/patch-kinds.ts";
import {
  callUpDay,
  endsMonth,
  monthsWorn,
  nextServiceOn,
  type MonthsWorn,
  type PatchRule,
} from "../../policy/current-patch.ts";
import { SERVICE_EVERY_DAYS } from "../../policy/packages.ts";
import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { everyDaysSql } from "../booking/packages.ts";
import { auditStatement, type AuditEntry } from "../platform/audit.ts";
import { FITTED, servicedSql } from "./fitted.ts";
import { patchQuestionsFor } from "./patch-questions.ts";
import { askedNotSql } from "../../lib/asked-not.ts";
import { welcomeOnMarkSql, welcomeStatement, welcomeWritten } from "../visits/own-patch-messages.ts";

/** A patch as it is recorded: whose it is, its type, the months it was fitted and ends, and its last service elsewhere. */
interface PatchWorn {
  readonly brand: string | null;
  readonly kind: PatchKind;
  readonly fitted_month: string | null;
  readonly ends_month: string | null;
  readonly last_service_date: string | null;
}

/** A patch as it is said, its end worked out; what nobody asked about, undefined, is left as it stands. */
export interface PatchSaid {
  readonly brand?: string | null | undefined;
  readonly kind: PatchKind;
  readonly fitted_month: string | null;
  readonly last_service_date?: string | null | undefined;
}

/** Where a patch was recorded: by staff in the console, at a demo or a service, by booking the service, or by the client. */
export type RecordedFrom = "console" | "demo" | "service" | "booking" | "questions";

/** The patch on record, null until one is, and whether they asked not to be called about it. */
interface CurrentPatch {
  readonly patch: PatchWorn | null;
  readonly calls_stopped: boolean;
  /** Whether they asked us not to contact them at all, which is no patch's to say. */
  readonly no_contact: boolean;
  /** When it was recorded; null before one is. */
  readonly recorded_at: string | null;
  /** India's day it was last serviced, by us or elsewhere; null while nobody knows. */
  readonly last_service_on: string | null;
  /** Days from one service to the next, as their package has it. */
  readonly service_days: number;
  /** What marking them now sends on WhatsApp; null where no welcome is due, as once they are marked. */
  readonly welcome: "goes" | "no_consent" | null;
}

/** What Care see of it: also the day they call, when it is next due a service, and how long each type is worn. */
export interface PatchForCare extends Omit<CurrentPatch, "recorded_at"> {
  /** India's day its next service falls due; null with no last one known. */
  readonly next_service_on: string | null;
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
  const nextOn = nextServiceOn(shown.last_service_on, shown.service_days);
  return { ...shown, next_service_on: nextOn, call_on: callOn, months_worn: monthsWorn(rule) };
}

/** A patch as a technician asks of it: never when it ends, which is worked out, nor whether Care may call. */
export type PatchSeen = Omit<PatchWorn, "ends_month">;

export const patchSeen = (current: CurrentPatch | null): PatchSeen | null => {
  const patch = current?.patch ?? null;
  if (patch === null) return null;
  const { brand, kind, fitted_month, last_service_date } = patch;
  return { brand, kind, fitted_month, last_service_date };
};

interface PatchRow extends PatchWorn {
  readonly id: string;
  readonly calls_stopped_at: string | null;
  readonly recorded_at: string;
}

interface AboutRow {
  readonly fitted: number;
  readonly asked_not: number;
  readonly serviced_on: string | null;
  readonly every: number;
  readonly welcome: CurrentPatch["welcome"];
}

const PATCH_ROW = "id, brand, kind, fitted_month, ends_month, last_service_date, calls_stopped_at, recorded_at";

/** Of the client ?1: whether we have fitted them, whether we may call, our last service of theirs, and how often one is due. */
const ABOUT = `SELECT ${FITTED} AS fitted, ${askedNotSql("?1")} AS asked_not,
  (SELECT MAX(date(a.window_start, '+330 minutes')) FROM appointments a WHERE a.person_id = ?1 AND ${servicedSql("a")})
    AS serviced_on,
  ${everyDaysSql("(SELECT package FROM people WHERE id = ?1)", "(SELECT service_every_days FROM people WHERE id = ?1)")} AS every, ${welcomeOnMarkSql("?1")} AS welcome`;

/** The patch they wear now; null for one we have fitted. */
export async function currentPatchOf(db: D1Database, personId: string): Promise<CurrentPatch | null> {
  const [about, worn] = await db.batch<Record<string, unknown>>([
    db.prepare(ABOUT).bind(personId),
    db.prepare(`SELECT ${PATCH_ROW} FROM current_patches WHERE person_id = ?1 AND replaced_at IS NULL`).bind(personId),
  ]);
  const them = about?.results[0] as AboutRow | undefined;
  if (them?.fitted === 1) return null;
  const noContact = them?.asked_not === 1;
  const row = worn?.results[0] as PatchRow | undefined;
  const days = [them?.serviced_on ?? null, row?.last_service_date ?? null].filter((day) => day !== null);
  const service = {
    last_service_on: days.sort().at(-1) ?? null,
    service_days: them?.every ?? SERVICE_EVERY_DAYS.start,
    welcome: them?.welcome ?? null,
  };
  if (row === undefined)
    return { patch: null, calls_stopped: false, no_contact: noContact, recorded_at: null, ...service };
  const { id: _id, calls_stopped_at: stoppedAt, recorded_at, ...patch } = row;
  return { patch, calls_stopped: stoppedAt !== null, no_contact: noContact, recorded_at, ...service };
}

/** That the person, ?1, is not erased, and that nothing of it was recorded since ?2; null for whenever it was. */
const MAY_BE_WRITTEN = `EXISTS (SELECT 1 FROM people WHERE id = ?1 AND erased_at IS NULL)
  AND NOT EXISTS (SELECT 1 FROM current_patches later WHERE later.person_id = ?1 AND later.recorded_at >= ?2)`;

interface Recorded {
  readonly id: string;
  readonly at: string;
  readonly from: RecordedFrom;
  /** The member of staff who recorded it in the console; null anywhere else. */
  readonly by: string | null;
  /** The visit it was recorded at or by booking; null where it was neither. */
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
  { id, at, from, by, appointmentId, stopped, saidAt }: Recorded,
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
           recorded_at, brand, last_service_date, recorded_from, recorded_by)
         SELECT ?3, ?1, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13 WHERE ${MAY_BE_WRITTEN}`,
      )
      .bind(
        ...[personId, saidAt, id, patch.kind, patch.fitted_month, patch.ends_month],
        ...[stopped, appointmentId, at, patch.brand, patch.last_service_date, from, by],
      ),
  ];
}

/**
 * The same patch, its brand or last service put right on its own row, so a call about it already closed stays closed. Said
 * again, ?2, it leaves what was recorded since, as replaceStatements does.
 */
const correctStatement = (
  db: D1Database,
  personId: string,
  patch: PatchWorn,
  saidAt: string | null,
): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE current_patches SET brand = ?3, last_service_date = ?4
       WHERE person_id = ?1 AND replaced_at IS NULL AND ${MAY_BE_WRITTEN}`,
    )
    .bind(personId, saidAt, patch.brand, patch.last_service_date);

/**
 * Marks whoever books a service of their own patch, its type not known until somebody says. It goes in the booking's own
 * batch and writes once the visit is there. A patch on record stands; a None is replaced, as they have one to service.
 */
export function bookedPatchStatements(
  db: D1Database,
  booked: { readonly personId: string; readonly visitId: string; readonly at: string },
): D1PreparedStatement[] {
  const { personId, visitId, at } = booked;
  const bookedNow = `EXISTS (SELECT 1 FROM appointments WHERE id = ?2 AND type = 'service' AND tier = '${OWN_PATCH_TIER}')`;
  return [
    db
      .prepare(
        `UPDATE current_patches SET replaced_at = ?3
         WHERE person_id = ?1 AND replaced_at IS NULL AND kind = 'none' AND ${bookedNow}`,
      )
      .bind(personId, visitId, at),
    db
      .prepare(
        `INSERT INTO current_patches (id, person_id, kind, calls_stopped_at, appointment_id, recorded_at, recorded_from)
         SELECT ?4, ?1, 'not_known',
           (SELECT calls_stopped_at FROM current_patches WHERE person_id = ?1 ORDER BY recorded_at DESC, rowid DESC LIMIT 1),
           ?2, ?3, 'booking'
         WHERE ${bookedNow} AND NOT EXISTS
           (SELECT 1 FROM current_patches WHERE person_id = ?1 AND replaced_at IS NULL)`,
      )
      .bind(personId, visitId, at, crypto.randomUUID()),
  ];
}

const standing = (db: D1Database, personId: string): Promise<PatchRow | null> =>
  db
    .prepare(`SELECT ${PATCH_ROW} FROM current_patches WHERE person_id = ?1 AND replaced_at IS NULL`)
    .bind(personId)
    .first<PatchRow>();

const same = (was: PatchRow, now: PatchSaid): boolean => was.kind === now.kind && was.fitted_month === now.fitted_month;

/**
 * What is written of a patch just said. The same one keeps the end it has, which staff may have typed before ends were
 * worked out. Its last service is the person's, so it is kept through a change of patch, and a brand is not.
 */
function wornNow(was: PatchRow | null, said: PatchSaid, worn: MonthsWorn): PatchWorn {
  const { kind, fitted_month } = said;
  if (kind === "none") return { brand: null, kind, fitted_month: null, ends_month: null, last_service_date: null };
  const as = was !== null && same(was, said) ? was : null;
  return {
    ...{ kind, fitted_month },
    brand: said.brand === undefined ? (as?.brand ?? null) : said.brand,
    ends_month: as === null ? endsMonth(kind, fitted_month, worn) : as.ends_month,
    last_service_date: said.last_service_date === undefined ? (was?.last_service_date ?? null) : said.last_service_date,
  };
}

interface PatchSet {
  readonly personId: string;
  readonly patch: PatchSaid;
  /** How long each type is worn, as ops set it. */
  readonly worn: MonthsWorn;
  /** Whether they asked not to be called about it; "as_before" to leave that as it stands. */
  readonly callsStopped: boolean | "as_before";
  readonly now: Date;
  readonly audit: Omit<AuditEntry, "action" | "subject" | "detail">;
}

/** Care's word on it, on its own, and the welcome where it marks them. Answers the welcome's ID, for the queue; null for none. */
export async function setCurrentPatch(db: D1Database, set: PatchSet): Promise<string | null> {
  const written = await db.batch([...(await currentPatchStatements(db, set)), welcomeStatement(db, set)]);
  return welcomeWritten(written);
}

/**
 * The same for a batch of the caller's, audited by its row alone: what they wear is for their page, which an erasure
 * clears, and the log is kept. A patch that has not changed keeps its row, and so any call about it already closed; only
 * whether they may be called is then written.
 */
export async function currentPatchStatements(db: D1Database, input: PatchSet): Promise<D1PreparedStatement[]> {
  const { personId, now, callsStopped } = input;
  const at = now.toISOString();
  const was = await standing(db, personId);
  const stopping = callsStopped === "as_before" ? was !== null && was.calls_stopped_at !== null : callsStopped;
  const stopped = stopping ? (was?.calls_stopped_at ?? at) : null;
  const patch = wornNow(was, input.patch, input.worn);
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
          correctStatement(db, personId, patch, null),
        ]
      : replaceStatements(db, personId, patch, {
          ...{ id, at, from: "console", by: input.audit.actor.id, appointmentId: null, stopped, saidAt: null },
        });
  return [...written, auditStatement(db, entry, now)];
}

/**
 * A technician's record of it at a visit, its end worked out. The same patch as stands keeps its row; a close sent again
 * leaves what was recorded since it first reached us, as Care may have put it right; nor
 * is one written for a person we have fitted since, or erased.
 */
export async function patchSeenStatements(
  db: D1Database,
  seen: {
    readonly personId: string;
    readonly appointmentId: string;
    readonly from: RecordedFrom;
    readonly patch: PatchSaid;
    /** How long each type is worn, as ops set it. */
    readonly worn: MonthsWorn;
    readonly now: Date;
    /** When the close it came with first reached us, where it was sent again; null as it lands. */
    readonly firstSentAt: Date | null;
  },
): Promise<D1PreparedStatement[]> {
  const { personId, appointmentId, from } = seen;
  if ((await currentPatchOf(db, personId)) === null) return [];
  const was = await standing(db, personId);
  const patch = wornNow(was, seen.patch, seen.worn);
  const saidAt = seen.firstSentAt?.toISOString() ?? null;
  if (was !== null && same(was, patch)) return [correctStatement(db, personId, patch, saidAt)];
  const stopped = was?.calls_stopped_at ?? null;
  return replaceStatements(db, personId, patch, {
    ...{ id: crypto.randomUUID(), at: seen.now.toISOString(), from, by: null, appointmentId, stopped },
    saidAt,
  });
}

/**
 * The client's own answers about it before a visit: what nobody has said yet is filled in, the rest kept, and it is marked
 * answered, so they are asked once. An end staff typed stays, as it is the same patch. No welcome goes: they have booked.
 */
export async function recordPatchAnswers(
  db: D1Database,
  answered: {
    readonly personId: string;
    readonly said: Omit<PatchSeen, "kind">;
    /** How long each type is worn, as ops set it. */
    readonly worn: MonthsWorn;
    readonly now: Date;
  },
): Promise<void> {
  const { personId, said, worn } = answered;
  const [left, was] = await Promise.all([patchQuestionsFor(db, personId), standing(db, personId)]);
  if (left === null || was === null) return;
  const at = answered.now.toISOString();
  const filled = wornNow(
    was,
    {
      kind: was.kind,
      brand: was.brand ?? said.brand,
      fitted_month: was.fitted_month ?? said.fitted_month,
      last_service_date: was.last_service_date ?? said.last_service_date,
    },
    worn,
  );
  const patch = { ...filled, ends_month: was.ends_month ?? filled.ends_month };
  const row = { id: crypto.randomUUID(), at, from: "questions", by: null, appointmentId: null } as const;
  const written = same(was, patch)
    ? [correctStatement(db, personId, patch, at)]
    : replaceStatements(db, personId, patch, { ...row, stopped: was.calls_stopped_at, saidAt: at });
  await db.batch([
    ...written,
    db
      .prepare("UPDATE current_patches SET answered_at = ?2 WHERE person_id = ?1 AND replaced_at IS NULL")
      .bind(personId, at),
  ]);
}
