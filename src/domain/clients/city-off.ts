// A city switched off in Cities, not served or not offered, stops serving every pincode in it and cancels its launches
// still to come, so its pincodes, the site and the board all say it is off (docs/decisions/0327-a-city-switched-off.md).
// Switched on again, it serves nothing until ops serve its pincodes in Areas.

import type { AuditEntry, Written } from "../platform/audit.ts";
import { cancelLaunch } from "./pincode-launches.ts";
import { setServiceArea } from "./service-area.ts";
import type { CityRow } from "../cities/cities.ts";
import { changeCity, type CityFields } from "../cities/city-changes.ts";

/** Whether a city as it now stands is off: a city neither served nor offered takes no clients. */
const isOff = (city: { readonly served: boolean; readonly active: boolean }): boolean => !city.served || !city.active;

/** The pincodes served in a city now. */
async function servedIn(db: D1Database, city: string): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT pincode FROM serviceable_pincodes WHERE city = ?1 AND served = 1 ORDER BY pincode")
    .bind(city)
    .all<{ pincode: string }>();
  return results.map((row) => row.pincode);
}

/** Whether switching this city off would leave no pincode served anywhere, which the service area refuses. */
async function isTheLastServed(db: D1Database, city: string): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT COALESCE(SUM(city = ?1), 0) AS here, COALESCE(SUM(city <> ?1), 0) AS elsewhere
       FROM serviceable_pincodes WHERE served = 1`,
    )
    .bind(city)
    .first<{ here: number; elsewhere: number }>();
  return row !== null && row.here > 0 && row.elsewhere === 0;
}

/** Stops every pincode served in a city, each with its own audit entry, and cancels its launches still scheduled. */
async function stopCity(db: D1Database, city: string, written: Written): Promise<{ readonly stopped: number }> {
  const served = await servedIn(db, city);
  if (served.length > 0) {
    const result = await setServiceArea(db, {
      changes: served.map((pincode) => ({ pincode, served: false, launch_on: null })),
      ...written,
    });
    if ("kind" in result) throw new Error(`stopping ${city}'s pincodes was refused: ${result.kind}`);
  }
  const { results } = await db
    .prepare("SELECT id FROM pincode_launches WHERE city = ?1 AND state = 'scheduled'")
    .bind(city)
    .all<{ id: string }>();
  for (const { id } of results) await cancelLaunch(db, { id, ...written });
  return { stopped: served.length };
}

/**
 * A city changed as changeCity changes it; switched off, its pincodes stopped too, and how many. Refused before anything
 * is written where switching it off would leave no pincode served anywhere.
 */
export async function changeCitySwitching(
  db: D1Database,
  change: { readonly was: string; readonly fields: CityFields },
  audit: Omit<AuditEntry, "action" | "subject"> & { readonly requestId: string },
  now: Date,
): Promise<
  | { readonly city: CityRow; readonly stopped: number }
  | Exclude<Awaited<ReturnType<typeof changeCity>>, CityRow>
  | "no_service_area"
> {
  const off = isOff(change.fields);
  if (off && (await isTheLastServed(db, change.was))) return "no_service_area";
  const changed = await changeCity(db, change, audit, now);
  if (typeof changed === "string") return changed;
  const { stopped } = off
    ? await stopCity(db, changed.name, { actor: audit.actor, requestId: audit.requestId, now })
    : { stopped: 0 };
  return { city: changed, stopped };
}
