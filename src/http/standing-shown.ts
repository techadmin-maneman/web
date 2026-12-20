// Whether a person's number is checked, and the record a mistyped one may have made of them, as the caller may be shown it
// (docs/decisions/0419-a-number-not-checked.md).

import type { Context } from "hono";
import { numberStanding } from "../domain/clients/number-checked.ts";
import { reachBinding } from "../domain/clients/places.ts";
import { isFitted } from "../domain/visits/client-visits.ts";
import type { AppEnv } from "./context.ts";
import { routeReach, seesClient } from "./staff-access.ts";

/** Both, for one person: a record already fitted is said to be a client, and not named, to staff who only follow up leads. */
export async function standingShown(c: Context<AppEnv>, personId: string) {
  const standing = await numberStanding(c.env.DB, personId, reachBinding(await routeReach(c)));
  const other = standing.same_as;
  if (other === null || (await seesClient(c, other.id)) || !(await isFitted(c.env.DB, other.id))) return standing;
  return { ...standing, same_as: { is_client: true as const } };
}
