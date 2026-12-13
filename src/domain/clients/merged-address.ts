// The address of a client whose two records become one (docs/decisions/0397-merging-two-clients.md). Every visit goes to
// its client's current address, so one alone stands: the kept record's, unless only the other has a visit to come, whose
// address it then is. The one that gives way is kept, marked replaced, as one a client moved from (./profile.ts).

import { statusIn, VISIT_LIVE } from "../../config/statuses.ts";
import { keepingItsTime } from "../booking/hold-stages.ts";
import { citiesOfVisitsToCome } from "./address-change.ts";
import type { Pair } from "./merged-people.ts";
import { currentAddress, type SavedAddress } from "./profile.ts";

const hasAddressSql = (person: string): string =>
  `EXISTS (SELECT 1 FROM addresses own WHERE own.person_id = ${person} AND own.replaced_at IS NULL)`;

/** Whether `person` has a visit to come at `now`: booked, or a time held for one. */
const visitToComeSql = (person: string, now: string): string =>
  `(EXISTS (SELECT 1 FROM appointments a
      WHERE a.person_id = ${person} AND a.deleted_at IS NULL AND ${statusIn("a.status", VISIT_LIVE)})
    OR EXISTS (SELECT 1 FROM slot_holds h WHERE h.person_id = ${person} AND ${keepingItsTime("h", now)}))`;

/** One address for the two, to come before either's visits or addresses move. */
export function oneAddressStatements(db: D1Database, { kept, merged }: Pair, at: string): D1PreparedStatement[] {
  const replaced = "UPDATE addresses SET replaced_at = ?3 WHERE replaced_at IS NULL";
  return [
    `${replaced} AND person_id = ?1 AND ${hasAddressSql("?2")}
       AND NOT (${visitToComeSql("?1", "?3")} AND NOT ${visitToComeSql("?2", "?3")})`,
    `${replaced} AND person_id = ?2 AND ${hasAddressSql("?1")}`,
  ].map((sql) => db.prepare(sql).bind(merged, kept, at));
}

/** A record's address and whether it has a visit to come, as oneAddressStatements weighs them. */
export interface AddressHeld {
  readonly address: SavedAddress | null;
  readonly visitToCome: boolean;
}

export async function addressHeld(db: D1Database, personId: string, now: Date): Promise<AddressHeld> {
  const [address, toCome] = await Promise.all([
    currentAddress(db, personId),
    db
      .prepare(`SELECT ${visitToComeSql("?1", "?2")} AS to_come`)
      .bind(personId, now.toISOString())
      .first<{ to_come: number }>(),
  ]);
  return { address, visitToCome: toCome?.to_come === 1 };
}

/** The address that will stand, as oneAddressStatements leaves it. */
export function addressAfter(kept: AddressHeld, merged: AddressHeld): SavedAddress | null {
  if (kept.address === null || merged.address === null) return kept.address ?? merged.address;
  return merged.visitToCome && !kept.visitToCome ? merged.address : kept.address;
}

/**
 * Whether both have visits to come and not in one city: one address would send a technician of one city to the other,
 * as no client may by moving theirs (../../policy/address-change.ts).
 */
export async function visitsInTwoCities(db: D1Database, { kept, merged }: Pair): Promise<boolean> {
  const [ours, theirs] = await Promise.all([citiesOfVisitsToCome(db, kept), citiesOfVisitsToCome(db, merged)]);
  return ours.length > 0 && theirs.length > 0 && new Set([...ours, ...theirs]).size > 1;
}
