// What Cities shows a reader (docs/decisions/0337-the-switch.md): the cities within their reach, and those cities'
// zones; a city's prices, and its state's GST registration, only where they have Money there.

import type { Context } from "hono";
import { allCities } from "../domain/cities/cities.ts";
import { stateRegistrations } from "../domain/cities/gst-registrations.ts";
import { deletableZones } from "../domain/cities/zones.ts";
import { cityPrices } from "../domain/money/city-prices.ts";
import { reachesCity } from "../policy/access.ts";
import type { AppEnv } from "./context.ts";
import { reachOf, routeReach } from "./staff-access.ts";

/** Cities' own reads, each narrowed to the reader, and whether a city is theirs to see, as its rules are. */
export async function citiesSeen(c: Context<AppEnv>, today: string) {
  const db = c.env.DB;
  const [cities, zones, deletable, registrations, prices, here, money] = await Promise.all([
    allCities(db),
    db.prepare("SELECT name FROM zones ORDER BY sort, name").all<{ name: string }>(),
    deletableZones(db),
    stateRegistrations(db),
    cityPrices(db, today),
    routeReach(c),
    reachOf(c, { department: "finance", level: "view", area: "money" }),
  ]);
  const shown = cities.filter((city) => reachesCity(here, city.name));
  const paid = new Set(shown.filter((city) => reachesCity(money, city.name)).map((city) => city.name));
  const paidStates = new Set(shown.filter((city) => paid.has(city.name)).map((city) => city.state_code));
  const zoneShown = (zone: string) => here.kind === "everywhere" || shown.some((city) => city.zone === zone);
  return {
    cities: shown,
    zones: zones.results.map((row) => row.name).filter(zoneShown),
    deletableZones: deletable.filter(zoneShown),
    registrations: registrations.filter((each) => money.kind === "everywhere" || paidStates.has(each.state_code)),
    prices: prices.filter((price) => paid.has(price.city)),
    city: (name: string) => reachesCity(here, name),
  };
}
