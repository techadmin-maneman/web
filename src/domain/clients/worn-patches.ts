// The hair patches a person has worn, as their page in the console and their own app show them beside ours
// (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md): the one of ours they wear now, and every one of another
// brand's there is a record of.

import type { PatchKind } from "../../config/patch-kinds.ts";
import { nextServiceOn } from "../../policy/current-patch.ts";
import { SERVICE_EVERY_DAYS } from "../../policy/packages.ts";
import { everyDaysSql } from "../booking/packages.ts";
import { currentPatchOf } from "./current-patch.ts";
import { FITTED, fitsSql } from "./fitted.ts";

/** The one of ours they wear: what its piece records, null where none does, and their services. */
export interface OurPatch {
  readonly base: string | null;
  readonly fitted_on: string | null;
  readonly due_on: string | null;
  /** India's day of our last service visit; null before the first. */
  readonly last_service_on: string | null;
  /** India's day the next falls due, after the last visit that fitted or serviced it. */
  readonly next_service_on: string | null;
}

const visitDay = (which: string): string =>
  `(SELECT MAX(date(a.window_start, '+330 minutes')) FROM appointments a WHERE a.person_id = ?1 AND ${which})`;

/** Of the client ?1 in ours: our last service, the last visit that fitted or serviced it, and the days to the next. */
export const OUR_SERVICE_DAYS = `${visitDay(`${fitsSql("a")} AND a.type = 'service'`)} AS serviced_on,
  ${visitDay(fitsSql("a"))} AS served_on, ${everyDaysSql("(SELECT package FROM people WHERE id = ?1)", "(SELECT service_every_days FROM people WHERE id = ?1)")} AS every`;

export interface OurServiceDays {
  readonly serviced_on: string | null;
  readonly served_on: string | null;
  readonly every: number | null;
}

/** When ours was last serviced, and next falls due one. */
export const ourServices = (days: OurServiceDays): Pick<OurPatch, "last_service_on" | "next_service_on"> => ({
  last_service_on: days.serviced_on,
  next_service_on: nextServiceOn(days.served_on, days.every ?? SERVICE_EVERY_DAYS.start),
});

const OUR_SERVICES = `SELECT ${OUR_SERVICE_DAYS} WHERE ${FITTED}`;

const IN_WEAR = `SELECT base, substr(fitted_at, 1, 10) AS fitted_on, substr(replacement_due_at, 1, 10) AS due_on
  FROM pieces
  WHERE person_id = ?1 AND deleted_at IS NULL AND failed_at IS NULL AND replaced_at IS NULL AND fitted_at IS NOT NULL
  ORDER BY fitted_at DESC, piece_code LIMIT 1`;

/** The one of ours the client wears now; null for someone we have not fitted. */
export async function ourPatchOf(db: D1Database, personId: string): Promise<OurPatch | null> {
  const [services, worn] = await db.batch<Record<string, unknown>>([
    db.prepare(OUR_SERVICES).bind(personId),
    db.prepare(IN_WEAR).bind(personId),
  ]);
  const days = services?.results[0] as OurServiceDays | undefined;
  if (days === undefined) return null;
  const piece = worn?.results[0] as Pick<OurPatch, "base" | "fitted_on" | "due_on"> | undefined;
  return {
    ...{ base: piece?.base ?? null, fitted_on: piece?.fitted_on ?? null, due_on: piece?.due_on ?? null },
    ...ourServices(days),
  };
}

/** One of another brand's they wear or wore. */
export interface TheirPatch {
  readonly id: string;
  readonly brand: string | null;
  readonly kind: PatchKind;
  readonly fitted_month: string | null;
  readonly ends_month: string | null;
  /** India's day ours took its place, or the month another of theirs did; null for the one they wear now. */
  readonly came_off: string | null;
}

type Recorded = Omit<TheirPatch, "came_off">;

/**
 * Each patch of theirs on record, newest first. A record is put right by writing the next, so an earlier one is a patch
 * of its own only where the next was fitted in a later month; and one said to be None leaves none.
 */
export async function theirPatchesOf(db: D1Database, personId: string): Promise<TheirPatch[]> {
  const [rows, fitted] = await db.batch<Record<string, unknown>>([
    db
      .prepare(
        `SELECT id, brand, kind, fitted_month, ends_month FROM current_patches WHERE person_id = ?1
         ORDER BY replaced_at IS NULL DESC, recorded_at DESC, rowid DESC`,
      )
      .bind(personId),
    db
      .prepare(
        `SELECT MIN(date(a.window_start, '+330 minutes')) AS day FROM appointments a
         WHERE a.person_id = ?1 AND ${fitsSql("a")}`,
      )
      .bind(personId),
  ]);
  const ours = (fitted?.results[0] as { day: string | null } | undefined)?.day ?? null;
  const worn: TheirPatch[] = [];
  for (const row of (rows?.results ?? []) as unknown as Recorded[]) {
    if (row.kind === "none") break;
    const next = worn.at(-1);
    if (next === undefined) worn.push({ ...row, came_off: ours });
    else if (row.fitted_month !== null && next.fitted_month !== null && row.fitted_month < next.fitted_month)
      worn.push({ ...row, came_off: next.fitted_month });
  }
  return worn;
}

/** The one of theirs a client wears now, as their own app says it. */
export interface TheirPatchNow extends Omit<TheirPatch, "id" | "came_off"> {
  /** India's day it was last serviced, by us or elsewhere, and the day the next falls due; null while nobody knows. */
  readonly last_service_on: string | null;
  readonly next_service_on: string | null;
}

/** Null for one we have fitted, one who wears none, and one of whose patch nothing is known yet. */
export async function theirPatchNow(db: D1Database, personId: string): Promise<TheirPatchNow | null> {
  const current = await currentPatchOf(db, personId);
  const patch = current?.patch ?? null;
  if (current === null || patch === null || patch.kind === "none") return null;
  const { brand, kind, fitted_month, ends_month } = patch;
  const lastOn = current.last_service_on;
  if (brand === null && kind === "not_known" && fitted_month === null && lastOn === null) return null;
  const nextOn = nextServiceOn(lastOn, current.service_days);
  return { brand, kind, fitted_month, ends_month, last_service_on: lastOn, next_service_on: nextOn };
}
