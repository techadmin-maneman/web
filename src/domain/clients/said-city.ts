// The city staff set for a client (docs/decisions/0424-a-city-with-no-pincode.md): any city of India, by its name, or
// "elsewhere" where it was set so before. Their address, where we go, wins over it, and so is told apart here
// (./places.ts).

import { ELSEWHERE } from "../../policy/leads.ts";
import { cityWaitlistStatements, launchConsentAtSql, stillWaitsSql } from "../booking/city-waitlist.ts";
import { allCities, listCities } from "../cities/cities.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";
import { indiaCities, indiaCitiesNamed } from "./india-cities.ts";
import { addressCityOf, clientCityOf, waitlistCitySql } from "./places.ts";

/** Whether a city may be set: one offered, any other in India, or elsewhere. */
export async function isCityToSay(db: D1Database, city: string): Promise<boolean> {
  if (city === ELSEWHERE || (await listCities(db)).some((ours) => ours.name === city)) return true;
  return (await indiaCitiesNamed(db, [city])).length > 0;
}

/** The cities that may be set: where we come, and where someone waits, ours first, each with its state. */
export interface CitiesToFind {
  readonly served: string[];
  readonly waitlist: { readonly name: string; readonly state: string | null; readonly ours: boolean }[];
}

export async function citiesToFind(db: D1Database): Promise<CitiesToFind> {
  const [held, india] = await Promise.all([allCities(db), indiaCities(db)]);
  const active = held.filter((city) => city.active);
  const ours = new Set(active.map((city) => city.name));
  return {
    served: active.filter((city) => city.served).map((city) => city.name),
    waitlist: [
      ...active.filter((city) => !city.served).map(({ name, state }) => ({ name, state, ours: true })),
      ...india.filter((city) => !ours.has(city.name)).map((city) => ({ ...city, ours: false })),
    ],
  };
}

/** Where a client is: their city, the one staff set, and the cities of ours that may be set. */
export interface CityOfClient {
  readonly name: string | null;
  /** "elsewhere" for none of ours; null until staff set one. */
  readonly set: string | null;
  /** Whether it is their address's, which wins over the one set. */
  readonly by_address: boolean;
  /** Whether they wait for that city, with no pincode given. */
  readonly on_waitlist: boolean;
  /** Whether we may message them as we launch somewhere. */
  readonly hears_of_launches: boolean;
  /** The cities of the pincodes they wait for, not served yet. */
  readonly waits_by_pincode_in: string[];
  readonly choices: string[];
}

export async function cityOfClient(db: D1Database, personId: string): Promise<CityOfClient> {
  const [row, cities] = await Promise.all([
    db
      .prepare(
        `SELECT ${clientCityOf("p")} AS name, p.said_city AS "set", ${addressCityOf("p")} IS NOT NULL AS by_address,
           EXISTS (SELECT 1 FROM waitlist_entries w WHERE w.person_id = p.id AND w.pincode IS NULL
             AND ${stillWaitsSql("w")}) AS on_waitlist,
           ${launchConsentAtSql("p.id")} IS NOT NULL AS hears_of_launches,
           (SELECT json_group_array(DISTINCT ${waitlistCitySql("w")}) FROM waitlist_entries w
            WHERE w.person_id = p.id AND w.pincode IS NOT NULL AND ${waitlistCitySql("w")} IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM serviceable_pincodes s WHERE s.pincode = w.pincode AND s.served = 1))
             AS waits_by_pincode_in
         FROM people p WHERE p.id = ?1`,
      )
      .bind(personId)
      .first<{
        name: string | null;
        set: string | null;
        by_address: number;
        on_waitlist: number;
        hears_of_launches: number;
        waits_by_pincode_in: string;
      }>(),
    listCities(db),
  ]);
  const { name = null, set = null } = row ?? {};
  return {
    name,
    set,
    by_address: row?.by_address === 1,
    on_waitlist: row?.on_waitlist === 1,
    hears_of_launches: row?.hears_of_launches === 1,
    waits_by_pincode_in: JSON.parse(row?.waits_by_pincode_in ?? "[]") as string[],
    choices: cities.map((city) => city.name),
  };
}

interface SaidCity {
  readonly personId: string;
  /** Null to go by what their visits and pincodes say. */
  readonly city: string | null;
  readonly actor: AuditActor;
  readonly requestId: string;
  readonly now: Date;
}

/** The city set, audited, for a batch of the caller's, whose city is one that may be. */
export const saidCityStatements = (db: D1Database, said: SaidCity): D1PreparedStatement[] => [
  db.prepare("UPDATE people SET said_city = ?2 WHERE id = ?1 AND erased_at IS NULL").bind(said.personId, said.city),
  auditStatement(
    db,
    {
      surface: "ops",
      actor: said.actor,
      action: "client.city",
      subject: { kind: "person", id: said.personId },
      requestId: said.requestId,
      detail: { city: said.city },
    },
    said.now,
  ),
  ...cityWaitlistStatements(db, said.personId, said.now.toISOString()),
];
