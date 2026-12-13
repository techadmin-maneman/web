// The address of a client whose two records become one (docs/decisions/0397-merging-two-clients.md). Every visit goes to
// its client's current address, so one alone stands: the kept record's, unless a visit of the other's has more need of
// its own. The one that gives way is kept, marked replaced, as one a client moved from (./profile.ts).

import { statusIn, VISIT_LIVE } from "../../config/statuses.ts";
import { addressRefusal } from "../../policy/address-change.ts";
import { keepingItsTime, paidNotBooked } from "../booking/hold-stages.ts";
import { citiesOfVisitsToCome } from "./address-change.ts";
import type { Pair } from "./merged-people.ts";
import { currentAddress, type SavedAddress } from "./profile.ts";
import { pincodeOf } from "./service-area.ts";

const hasAddressSql = (person: string): string =>
  `EXISTS (SELECT 1 FROM addresses own WHERE own.person_id = ${person} AND own.replaced_at IS NULL)`;

/** How much a record needs its address at `now`: 2 for a visit to come, 1 for a time held and not yet paid for, else 0. */
const needSql = (person: string, now: string): string => {
  const holds = (which: string) => `EXISTS (SELECT 1 FROM slot_holds h WHERE h.person_id = ${person} AND ${which})`;
  return `CASE
    WHEN EXISTS (SELECT 1 FROM appointments a
      WHERE a.person_id = ${person} AND a.deleted_at IS NULL AND ${statusIn("a.status", VISIT_LIVE)})
      OR ${holds(paidNotBooked("h"))} THEN 2
    WHEN ${holds(keepingItsTime("h", now))} THEN 1
    ELSE 0 END`;
};

/** One address for the two, to come before either's visits or addresses move. */
export function oneAddressStatements(db: D1Database, { kept, merged }: Pair, at: string): D1PreparedStatement[] {
  const replaced = "UPDATE addresses SET replaced_at = ?3 WHERE replaced_at IS NULL";
  return [
    `${replaced} AND person_id = ?1 AND ${hasAddressSql("?2")}
       AND (${needSql("?1", "?3")}) <= (${needSql("?2", "?3")})`,
    `${replaced} AND person_id = ?2 AND ${hasAddressSql("?1")}`,
  ].map((sql) => db.prepare(sql).bind(merged, kept, at));
}

/** A record's address and how much it needs it, as oneAddressStatements weighs them. */
export interface AddressHeld {
  readonly address: SavedAddress | null;
  readonly need: number;
}

export async function addressHeld(db: D1Database, personId: string, now: Date): Promise<AddressHeld> {
  const [address, row] = await Promise.all([
    currentAddress(db, personId),
    db
      .prepare(`SELECT ${needSql("?1", "?2")} AS need`)
      .bind(personId, now.toISOString())
      .first<{ need: number }>(),
  ]);
  return { address, need: row?.need ?? 0 };
}

/** The address that will stand, as oneAddressStatements leaves it. */
export function addressAfter(kept: AddressHeld, merged: AddressHeld): SavedAddress | null {
  if (kept.address === null || merged.address === null) return kept.address ?? merged.address;
  return merged.need > kept.need ? merged.address : kept.address;
}

/**
 * Why one address cannot do for the two, as a client may not move theirs out of a visit's city: "visit_booked" where
 * both have visits to come and not in one city; "address_required" where one's visit would go to the other's address,
 * in another city, having none of its own there.
 */
export async function oneAddressRefusal(
  db: D1Database,
  { kept, merged }: Pair,
  now: Date,
): Promise<"visit_booked" | "address_required" | null> {
  const [ours, theirs] = await Promise.all([citiesOfVisitsToCome(db, kept), citiesOfVisitsToCome(db, merged)]);
  if (ours.length > 0 && theirs.length > 0 && new Set([...ours, ...theirs]).size > 1) return "visit_booked";
  if (ours.length + theirs.length === 0) return null;
  const [keptAt, mergedAt] = await Promise.all([addressHeld(db, kept, now), addressHeld(db, merged, now)]);
  const stands = addressAfter(keptAt, mergedAt);
  if (stands === null) return null;
  // A visit keeps the address it has, wherever that is; only one given another is held to its city.
  const visitCities = [...(keptAt.address === stands ? [] : ours), ...(mergedAt.address === stands ? [] : theirs)];
  const city = (await pincodeOf(db, stands.pincode))?.city ?? stands.city;
  return addressRefusal({ served: true, city, visitCities }) === null ? null : "address_required";
}
