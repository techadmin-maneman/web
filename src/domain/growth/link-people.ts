// The people a campaign link counts, as the drawer its figure opens lists them
// (docs/decisions/0421-one-campaign-link-a-person.md).

import { peopleOnLinkSql, reachedAtSql } from "../attribution/person-link.ts";
import { stageSql, type ClientStage, type StageDays } from "../clients/client-stage.ts";
import { clientCityOf } from "../clients/places.ts";

/** A person a link brought, as its list shows them. */
export interface LinkPerson {
  readonly id: string;
  /** Empty for someone who wrote to us and has given none, whom their number then names. */
  readonly name: string;
  readonly mobile_e164: string;
  readonly city: string | null;
  readonly stage: ClientStage;
  readonly reached_at: string;
}

/** The people a link counts, the latest to reach us first. */
export async function peopleOnLink(db: D1Database, linkId: string, days: StageDays): Promise<LinkPerson[]> {
  const { results } = await db
    .prepare(
      `SELECT client.id, client.name, client.mobile_e164, ${clientCityOf("client")} AS city, ${stageSql("client", "?2", "?3")} AS stage,
         ${reachedAtSql("client", "pa")} AS reached_at
       FROM ${peopleOnLinkSql("?1")} counted JOIN people client ON client.id = counted.person_id
         JOIN person_attribution pa ON pa.person_id = client.id
       ORDER BY reached_at DESC, client.name, client.id`,
    )
    .bind(linkId, days.grace, days.today)
    .all<LinkPerson>();
  return results;
}
