// How many active clients a city, a package or a pincode has, as Settings' tables count them (docs/decisions/
// 0313-the-settings-screens-to-the-22-november-redesign.md): a client whose stage is active (./client-stage.ts), never
// one erased or a test record. A client is in the city and the pincode staff access places them by (./places.ts): their
// address's, else where they last booked or asked. A count may keep to the places a person's work reaches, as a
// package's does for one who reads it from a city.

import { stageSql, type StageDays } from "./client-stage.ts";
import { clientCityOf, clientPincodeOf, withinReach } from "./places.ts";

/** What a count is by: the client's city, their package, or their pincode. */
export type CountedBy = "city" | "package" | "pincode";

const KEY: Readonly<Record<CountedBy, string>> = {
  city: clientCityOf("client"),
  package: "client.package",
  pincode: clientPincodeOf("client"),
};

/**
 * Each city's, package's or pincode's active clients, by its name or code; one with none is not listed. `reach` is the
 * cities counted, as `reachBinding` gives them, or null for everywhere.
 */
export async function activeClientsBy(
  db: D1Database,
  by: CountedBy,
  days: StageDays,
  reach: string | null = null,
): Promise<ReadonlyMap<string, number>> {
  const { results } = await db
    .prepare(
      `SELECT ${KEY[by]} AS key, COUNT(*) AS clients FROM people client
       WHERE client.erased_at IS NULL AND client.test_record = 0 AND ${stageSql("client", "?1", "?2")} = 'active'
         AND ${withinReach("client", "client", "?3")}
       GROUP BY key HAVING key IS NOT NULL`,
    )
    .bind(days.grace, days.today, reach)
    .all<{ key: string; clients: number }>();
  return new Map(results.map((row) => [row.key, row.clients]));
}
