// The city staff set for a client (docs/decisions/0413-leads-for-growth.md): one of ours, by its name, or "elsewhere" for
// one that is not. Their address, where we go, wins over it, and so is told apart here (./places.ts).

import { ELSEWHERE } from "../../policy/leads.ts";
import { listCities } from "../cities/cities.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";
import { addressCityOf, clientCityOf } from "./places.ts";

/** Whether a city may be set: one offered, or elsewhere. */
export async function isCityToSay(db: D1Database, city: string): Promise<boolean> {
  if (city === ELSEWHERE) return true;
  return (await db.prepare("SELECT 1 FROM cities WHERE name = ?1 AND active = 1").bind(city).first()) !== null;
}

/** Where a client is: their city, the one staff set, and the cities that may be set. */
export interface CityOfClient {
  readonly name: string | null;
  /** "elsewhere" for none of ours; null until staff set one. */
  readonly set: string | null;
  /** Whether it is their address's, which wins over the one set. */
  readonly by_address: boolean;
  readonly choices: string[];
}

export async function cityOfClient(db: D1Database, personId: string): Promise<CityOfClient> {
  const [row, cities] = await Promise.all([
    db
      .prepare(
        `SELECT ${clientCityOf("p")} AS name, p.said_city AS "set", ${addressCityOf("p")} IS NOT NULL AS by_address
         FROM people p WHERE p.id = ?1`,
      )
      .bind(personId)
      .first<{ name: string | null; set: string | null; by_address: number }>(),
    listCities(db),
  ]);
  const { name = null, set = null } = row ?? {};
  return { name, set, by_address: row?.by_address === 1, choices: cities.map((city) => city.name) };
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
];
