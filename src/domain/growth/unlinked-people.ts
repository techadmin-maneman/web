// The leads and clients on no campaign link, for the foot of the links' table
// (docs/decisions/0421-one-campaign-link-a-person.md): those a client or a partner referred, and those neither did. Each
// person is in one row alone, so the links' people, the referred and the rest add up to everyone.

import { isCountedSql, isOnALinkSql, reachedAtSql } from "../attribution/person-link.ts";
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
  /** Empty for someone who wrote to us and has given none, whom their number then names. */
  readonly name: string;
  readonly mobile_e164: string;
  readonly city: string | null;
  readonly reached_at: string;
}

/** Someone a client or a partner sent us, and who; no name for a client erased since, and a number only for a nameless one. */
export interface ReferredPerson extends Unlinked {
  readonly referrer: "client" | "partner";
  readonly referrer_name: string | null;
  readonly referrer_mobile: string | null;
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
const SHOWN = `client.id, client.name, client.mobile_e164, ${clientCityOf("client")} AS city, ${reachedAtSql("client", "pa")} AS reached_at`;
const LATEST_FIRST = "ORDER BY reached_at DESC, client.name, client.id";

/** Counts everyone we hold, and those on no link; run with the links' own figures, so that they add up. */
export const peopleCountsStatement = (db: D1Database): D1PreparedStatement =>
  db.prepare(
    `SELECT COUNT(*) AS everyone, COUNT(*) FILTER (WHERE NOT ${ON_A_LINK} AND ${REFERRED}) AS referred,
       COUNT(*) FILTER (WHERE NOT ${ON_A_LINK} AND NOT ${REFERRED}) AS neither
     FROM ${PEOPLE} WHERE ${isCountedSql("client")}`,
  );

/** Everyone referred who is on no link, the latest to reach us first. */
export async function referredPeople(db: D1Database): Promise<ReferredPerson[]> {
  const { results } = await db
    .prepare(
      `SELECT ${SHOWN}, iif(sent.id IS NULL, 'partner', 'client') AS referrer,
         iif(sent.id IS NULL, partner.name, friend.name) AS referrer_name,
         iif(trim(friend.name) = '', friend.mobile_e164, NULL) AS referrer_mobile
       FROM ${PEOPLE} LEFT JOIN referral_attributions sent ON sent.referred_person_id = client.id
         LEFT JOIN referral_codes invite ON invite.code = sent.code
         LEFT JOIN people inviter ON inviter.id = invite.person_id
         LEFT JOIN people friend ON friend.id = COALESCE(inviter.merged_into, inviter.id) AND friend.erased_at IS NULL
         LEFT JOIN channel_attributions brought ON brought.referred_person_id = client.id
         LEFT JOIN referral_channels partner ON partner.id = brought.channel_id
       WHERE ${isCountedSql("client")} AND NOT ${ON_A_LINK} AND ${REFERRED} ${LATEST_FIRST}`,
    )
    .all<ReferredPerson>();
  return results;
}

/** Everyone on no link whom nobody referred, the latest to reach us first. */
export async function otherPeople(db: D1Database): Promise<OtherPerson[]> {
  const { results } = await db
    .prepare(
      `SELECT ${SHOWN}, ${clientChannelSql("pa")} AS channel
       FROM ${PEOPLE} WHERE ${isCountedSql("client")} AND NOT ${ON_A_LINK} AND NOT ${REFERRED} ${LATEST_FIRST}`,
    )
    .all<OtherPerson>();
  return results;
}
