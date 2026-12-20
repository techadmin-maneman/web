// A city switched off in Cities, not served or not offered, stops serving every pincode in it, each keeping the day it
// was launched, and, as it goes from on to off, cancels its launches still to come, so its pincodes, the site and the
// board all say it is off (docs/decisions/0327-a-city-switched-off.md). Switched on again, it serves nothing until ops
// serve its pincodes in Areas, which switches it on.

import type { AuditEntry, Written } from "../platform/audit.ts";
import { placesInCity } from "../booking/city-waitlist.ts";
import { cancelLaunch } from "./pincode-launches.ts";
import { serviceArea, setServiceArea } from "./service-area.ts";
import { cityNamed, type CityRow } from "../cities/cities.ts";
import { changeCity, type CityFields } from "../cities/city-changes.ts";

/** Whether a city as it now stands is off: a city neither served nor offered takes no clients. */
const isOff = (city: { readonly served: boolean; readonly active: boolean }): boolean => !city.served || !city.active;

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

/** Stops every pincode served in a city, each audited and keeping its launch day, as a stop in Areas does. */
async function stopServedIn(db: D1Database, city: string, written: Written): Promise<number> {
  const served = (await serviceArea(db)).filter((pincode) => pincode.city === city && pincode.served);
  if (served.length === 0) return 0;
  const result = await setServiceArea(db, {
    changes: served.map((pincode) => ({ pincode: pincode.pincode, served: false, launch_on: pincode.launch_on })),
    ...written,
  });
  if ("kind" in result) throw new Error(`stopping ${city}'s pincodes was refused: ${result.kind}`);
  return served.length;
}

/** Cancels a city's launches still scheduled, each audited. */
async function cancelLaunchesIn(db: D1Database, city: string, written: Written): Promise<void> {
  const { results } = await db
    .prepare("SELECT id FROM pincode_launches WHERE city = ?1 AND state = 'scheduled'")
    .bind(city)
    .all<{ id: string }>();
  for (const { id } of results) await cancelLaunch(db, { id, ...written });
}

/**
 * A city changed as changeCity changes it. Left off, any pincode still served there stops; switched from on to off,
 * its launches still to come are cancelled too. Those staff have said are in it wait for it then
 * (docs/decisions/0424-a-city-with-no-pincode.md). Refused before anything is written where switching it off would leave
 * no pincode served anywhere.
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
  const before = await cityNamed(db, change.was);
  const changed = await changeCity(db, change, audit, now);
  if (typeof changed === "string") return changed;
  const written = { actor: audit.actor, requestId: audit.requestId, now };
  const stopped = off ? await stopServedIn(db, changed.name, written) : 0;
  if (off && before !== null && !isOff(before)) await cancelLaunchesIn(db, changed.name, written);
  if (off) await placesInCity(db, changed.name, now.toISOString()).run();
  return { city: changed, stopped };
}
