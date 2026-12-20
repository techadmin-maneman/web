// The leads and clients on no campaign link, for the foot of the links' table
// (docs/decisions/0421-one-campaign-link-a-person.md): those a client or a partner referred, and those neither did. Each
// person is in one row alone, so the links' people, the referred and the rest add up to everyone.

import { isOnALinkSql, reachedAtSql } from "../attribution/person-link.ts";
import { isHeldSql } from "../clients/not-a-client.ts";
import { clientCityOf } from "../clients/places.ts";
import { clientChannelSql, type ChannelCode } from "../../policy/channels.ts";

/** How many people the table's foot counts; everyone is those on a link, the referred and the rest. */
export interface PeopleCounts {
  readonly referred: number;
  readonly neither: number;
  readonly everyone: number;
}

interface Unlinked {
  readonly id: string;
  readonly name: string;
  readonly city: string | null;
  readonly reached_at: string;
}

/** Someone a client or a partner sent us, and who; no name for a client erased since. */
export interface ReferredPerson extends Unlinked {
  readonly referred_by: string | null;
  readonly referrer: "client" | "partner";
}

/** Someone no link and no one brought, and the channel they came by; none where nothing is recorded. */
export interface OtherPerson extends Unlinked {
  readonly channel: ChannelCode | null;
}

const PEOPLE = "people client LEFT JOIN person_attribution pa ON pa.person_id = client.id";
const ON_A_LINK = isOnALinkSql("pa");
const BY_CLIENT = "EXISTS (SELECT 1 FROM referral_attributions sent WHERE sent.referred_person_id = client.id)";
const BY_PARTNER = "EXISTS (SELECT 1 FROM channel_attributions sent WHERE sent.referred_person_id = client.id)";
const REFERRED = `(${BY_CLIENT} OR ${BY_PARTNER})`;
const SHOWN = `client.id, client.name, ${clientCityOf("client")} AS city, ${reachedAtSql("client", "pa")} AS reached_at`;
const LATEST_FIRST = "ORDER BY reached_at DESC, client.name, client.id";

/** Counts everyone we hold, and those on no link; run with the links' own figures, so that they add up. */
export const peopleCountsStatement = (db: D1Database): D1PreparedStatement =>
  db.prepare(
    `SELECT COUNT(*) AS everyone, COUNT(*) FILTER (WHERE NOT ${ON_A_LINK} AND ${REFERRED}) AS referred,
       COUNT(*) FILTER (WHERE NOT ${ON_A_LINK} AND NOT ${REFERRED}) AS neither
     FROM ${PEOPLE} WHERE ${isHeldSql("client")}`,
  );

/** Everyone referred who is on no link, the latest to reach us first. */
export async function referredPeople(db: D1Database): Promise<ReferredPerson[]> {
  const { results } = await db
    .prepare(
      `SELECT ${SHOWN}, iif(${BY_CLIENT}, 'client', 'partner') AS referrer,
         iif(${BY_CLIENT},
           (SELECT friend.name FROM referral_attributions sent JOIN referral_codes invite ON invite.code = sent.code
              JOIN people inviter ON inviter.id = invite.person_id
              JOIN people friend ON friend.id = COALESCE(inviter.merged_into, inviter.id)
            WHERE sent.referred_person_id = client.id AND friend.erased_at IS NULL),
           (SELECT partner.name FROM channel_attributions sent JOIN referral_channels partner ON partner.id = sent.channel_id
            WHERE sent.referred_person_id = client.id)) AS referred_by
       FROM ${PEOPLE} WHERE ${isHeldSql("client")} AND NOT ${ON_A_LINK} AND ${REFERRED} ${LATEST_FIRST}`,
    )
    .all<ReferredPerson>();
  return results;
}

/** Everyone on no link whom nobody referred, the latest to reach us first. */
export async function otherPeople(db: D1Database): Promise<OtherPerson[]> {
  const { results } = await db
    .prepare(
      `SELECT ${SHOWN}, ${clientChannelSql("pa")} AS channel
       FROM ${PEOPLE} WHERE ${isHeldSql("client")} AND NOT ${ON_A_LINK} AND NOT ${REFERRED} ${LATEST_FIRST}`,
    )
    .all<OtherPerson>();
  return results;
}
