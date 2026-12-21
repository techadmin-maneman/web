// What Clients shows of those who wear another brand's hair patch, narrowed to them
// (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md): the patch, when and how they came to be marked, and
// the services of it we have done.

import type { PatchKind } from "../../config/patch-kinds.ts";
import { nextServiceOn } from "../../policy/current-patch.ts";
import { everyDaysSql } from "../booking/packages.ts";
import type { RecordedFrom } from "./current-patch.ts";
import { fittedSql, servicedSql } from "./fitted.ts";

/** Whether the person `person` names wears another brand's hair patch: one on record, and none of ours fitted. As SQL. */
export const wearsTheirOwnSql = (person: string): string => `(EXISTS (SELECT 1 FROM current_patches theirs
  WHERE theirs.person_id = ${person} AND theirs.replaced_at IS NULL AND theirs.kind <> 'none')
  AND NOT ${fittedSql(person)})`;

/** India's day their own hair patch was last serviced, by us or elsewhere, the later; null while nobody knows. As SQL. */
const lastServiceSql = (person: string): string => `NULLIF(MAX(
  COALESCE((SELECT MAX(date(a.window_start, '+330 minutes')) FROM appointments a
    WHERE a.person_id = ${person} AND ${servicedSql("a")}), ''),
  COALESCE((SELECT theirs.last_service_date FROM current_patches theirs
    WHERE theirs.person_id = ${person} AND theirs.replaced_at IS NULL), '')), '')`;

/**
 * India's day the service after one on the day `lastOn` falls due, by the client's own days `ownDays`, else the package
 * `onPackage` names. As SQL.
 */
export const serviceDueSql = (lastOn: string, onPackage: string, ownDays: string): string =>
  `date(${lastOn}, '+' || ${everyDaysSql(onPackage, ownDays)} || ' days')`;

/** India's day its next service falls due, for the package `onPackage` names; null with no last one known. As SQL. */
export const nextServiceSql = (person: string, onPackage: string, ownDays: string): string =>
  serviceDueSql(lastServiceSql(person), onPackage, ownDays);

export interface ListedOwnPatch {
  readonly brand: string | null;
  readonly kind: PatchKind;
  readonly ends_month: string | null;
  /** When the first one of theirs was recorded. */
  readonly added_at: string;
  /** Where that was; null on those from before it was kept. */
  readonly added_from: RecordedFrom | null;
  /** The member of staff who recorded it, or booked the service that did; null for anyone else. */
  readonly added_by: string | null;
  readonly services_done: number;
  readonly last_service_on: string | null;
  readonly next_service_on: string | null;
}

/** Each of the people ?1 lists, with the patch now standing and the first of theirs on record. */
const OWN_PATCHES = `SELECT p.id, now.brand, now.kind, now.ends_month, first.recorded_at AS added_at,
    first.recorded_from AS added_from,
    COALESCE(first.recorded_by, iif(first.recorded_from = 'booking',
      (SELECT b.actor FROM slot_holds h JOIN audit_log b ON b.subject_kind = 'person' AND b.subject_id = h.person_id
         AND b.action = 'visit.book' AND json_extract(b.detail, '$.hold_id') = h.id
       WHERE h.appointment_id = first.appointment_id ORDER BY b.at LIMIT 1), NULL)) AS added_by,
    (SELECT COUNT(*) FROM appointments a WHERE a.person_id = p.id AND ${servicedSql("a")}) AS services_done,
    ${lastServiceSql("p.id")} AS last_service_on, ${everyDaysSql("p.package", "p.service_every_days")} AS every
  FROM people p
    JOIN current_patches now ON now.person_id = p.id AND now.replaced_at IS NULL
    JOIN current_patches first ON first.id = (SELECT f.id FROM current_patches f
      WHERE f.person_id = p.id AND f.kind <> 'none' ORDER BY f.recorded_at, f.rowid LIMIT 1)
  WHERE p.id IN (SELECT value FROM json_each(?1))`;

type OwnPatchRow = Omit<ListedOwnPatch, "next_service_on"> & { readonly id: string; readonly every: number };

/** What the list shows of each of these people's own hair patch, by the person. */
export async function ownPatchesOf(
  db: D1Database,
  people: readonly string[],
): Promise<ReadonlyMap<string, ListedOwnPatch>> {
  if (people.length === 0) return new Map();
  const { results } = await db.prepare(OWN_PATCHES).bind(JSON.stringify(people)).all<OwnPatchRow>();
  return new Map(
    results.map(({ id, every, ...patch }) => [
      id,
      { ...patch, next_service_on: nextServiceOn(patch.last_service_on, every) },
    ]),
  );
}
