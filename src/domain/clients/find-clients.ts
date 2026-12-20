// Finding a client by part of a name or a number, as staff type it in the console (src/routes/ops/clients.ts), each
// with where they stand and their next visit, so two of one name can be told apart.

import { clientSql, NEXT_VISIT_COLUMNS } from "./client-list.ts";
import { stageSql, type ClientStage, type StageDays } from "./client-stage.ts";
import { notAClientSql } from "./not-a-client.ts";
import { clientCityOf, withinReach } from "./places.ts";

/** The most clients one search lists; past that, more letters or digits narrow it. */
export const CLIENTS_FOUND = 20;

export interface FoundClient {
  readonly id: string;
  readonly name: string;
  readonly mobile: string;
  /** The number typed, where it is a second one of theirs (docs/decisions/0397-merging-two-clients.md). */
  readonly secondNumber: string | null;
  readonly stage: ClientStage;
  readonly notAClient: boolean;
  /** Whether they are in Clients; one who is not, nor marked not a client, is in Leads. */
  readonly inClients: boolean;
  readonly nextVisit: string | null;
  readonly underWay: boolean;
  readonly city: string | null;
  /** Whether they live where the client `beside` does. */
  readonly sameAddress: boolean;
}

/** That the column holds what was typed, ?1, in either case. Not LIKE: D1 refuses one over 50 bytes, a Hindi name's. */
const holdsTyped = (column: string): string => `instr(lower(${column}), lower(?1)) > 0`;

/** The second number of the client's that holds what was typed; null for none. */
const SECOND_TYPED = `(SELECT MIN(second.mobile_e164) FROM second_numbers second
  WHERE second.person_id = client.id AND ${holdsTyped("second.mobile_e164")})`;

/** Whether the client lives where the client ?6 does: one pincode, building and flat. */
const SAME_ADDRESS = `EXISTS (SELECT 1 FROM addresses home JOIN addresses other
    ON other.pincode = home.pincode AND lower(trim(other.line1)) = lower(trim(home.line1))
      AND lower(trim(COALESCE(other.flat, ''))) = lower(trim(COALESCE(home.flat, '')))
  WHERE home.person_id = client.id AND home.replaced_at IS NULL
    AND other.person_id = ?6 AND other.replaced_at IS NULL)`;

const found = (by: "number" | "name"): string => {
  const second = by === "number" ? `iif(${holdsTyped("client.mobile_e164")}, NULL, ${SECOND_TYPED})` : "NULL";
  const matches =
    by === "number"
      ? `(${holdsTyped("client.mobile_e164")} OR EXISTS (SELECT 1 FROM second_numbers second
           WHERE second.person_id = client.id AND ${holdsTyped("second.mobile_e164")}))`
      : holdsTyped("client.name");
  return `SELECT client.id, client.name, client.mobile_e164, ${second} AS second_number,
      ${stageSql("client", "?4", "?5")} AS stage, ${notAClientSql("client")} AS not_a_client,
      ${clientSql("client")} AS in_clients, ${NEXT_VISIT_COLUMNS("client")}, ${clientCityOf("client")} AS city, ${SAME_ADDRESS} AS same_address
    FROM people client
    WHERE client.erased_at IS NULL AND client.id IS NOT ?6 AND ${matches} AND ${withinReach("client", "client", "?3")}
      AND (?7 = 0 OR ${clientSql("client")})
    ORDER BY client.name, client.id LIMIT ?2`;
};

interface Row {
  readonly id: string;
  readonly name: string;
  readonly mobile_e164: string;
  readonly second_number: string | null;
  readonly stage: ClientStage;
  readonly not_a_client: number;
  readonly in_clients: number;
  readonly next_visit: string | null;
  readonly under_way: number;
  readonly city: string | null;
  readonly same_address: number;
}

/** The clients the search finds, by name, and whether more match than are listed. */
export async function findClients(
  db: D1Database,
  search: {
    readonly by: "number" | "name";
    readonly text: string;
    /** A client whose other record is looked for: left out, and their address compared with. */
    readonly beside: string | null;
    /** Only those in Clients, as that page's own search asks. */
    readonly clientsOnly: boolean;
    /** The caller's cities as JSON, or null for everywhere (reachBinding). */
    readonly reach: string | null;
    readonly days: StageDays;
  },
): Promise<{ readonly clients: readonly FoundClient[]; readonly more: boolean }> {
  const { by, text, beside, clientsOnly, reach, days } = search;
  const { results } = await db
    .prepare(found(by))
    .bind(text, CLIENTS_FOUND + 1, reach, days.grace, days.today, beside, clientsOnly ? 1 : 0)
    .all<Row>();
  const clients = results.slice(0, CLIENTS_FOUND).map((row) => ({
    id: row.id,
    name: row.name,
    mobile: row.mobile_e164,
    secondNumber: row.second_number,
    stage: row.stage,
    notAClient: row.not_a_client === 1,
    inClients: row.in_clients === 1,
    nextVisit: row.next_visit,
    underWay: row.under_way === 1,
    city: row.city,
    sameAddress: row.same_address === 1,
  }));
  return { clients, more: results.length > CLIENTS_FOUND };
}
