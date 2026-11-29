// A role's place as sent: national, a zone we have, or a city we have, and the kind of place a built-in role is given at
// (src/policy/roles.ts ROLE_PLACES). For giving a role, and for the roles given at the switch.

import type { StaffBook } from "../domain/ops/staff.ts";
import { isBuiltIn, type RolesBook } from "../domain/ops/roles.ts";
import { NATIONAL, type Place } from "../policy/access.ts";
import { ROLE_PLACES } from "../policy/roles.ts";

interface Sent {
  readonly geography: Place["geography"];
  readonly place: string | null;
}

/** The place sent, where it is one we have; null otherwise. */
export function placeSent(sent: Sent, staff: StaffBook): Place | null {
  if (sent.geography === "national") return sent.place === null ? NATIONAL : null;
  if (sent.place === null) return null;
  const known =
    sent.geography === "zone"
      ? staff.zones.some((zone) => zone.name === sent.place)
      : staff.cities.includes(sent.place);
  return known ? { geography: sent.geography, name: sent.place } : null;
}

/** Whether a role is one we have, built-in or the business's own. */
export const roleKnown = (role: string, roles: RolesBook): boolean =>
  isBuiltIn(role) || roles.custom.some((each) => each.id === role);

/** Whether a role may be given at a place: any place, but a built-in one bound to a kind of place there alone. */
export function fitsPlace(role: string, place: Place): boolean {
  const bound = isBuiltIn(role) ? ROLE_PLACES[role] : undefined;
  return bound === undefined || place.geography === bound;
}
