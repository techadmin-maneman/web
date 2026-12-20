// The one campaign link a person counts on (docs/decisions/0421-one-campaign-link-a-person.md): the one ops tagged them
// to, else their first touch's, else none. Every figure and list of a link's people, and of those on none, reads it
// here, so no two differ.

import { isHeldSql } from "../clients/not-a-client.ts";

/** That the person `alias` names counts in the links' figures, in SQL: a lead or a client, never a test record. */
export const isCountedSql = (alias: string): string => `(${isHeldSql(alias)} AND ${alias}.test_record = 0)`;

/**
 * The people a link counts, in SQL over the link's ID, each once as `person_id`: the leads and clients tagged to it,
 * and those whose first touch came through it and who are tagged to none.
 */
export const peopleOnLinkSql = (link: string): string => `(
    SELECT tagged.person_id FROM person_attribution tagged JOIN people held ON held.id = tagged.person_id
      WHERE tagged.tagged_link_id = ${link} AND ${isCountedSql("held")}
    UNION ALL
    SELECT came.person_id FROM touches first_touch JOIN person_attribution came ON came.first_touch_id = first_touch.id
      JOIN people held ON held.id = came.person_id
      WHERE first_touch.link_id = ${link} AND came.tagged_link_id IS NULL AND ${isCountedSql("held")})`;

/** Whether a person is on a link, in SQL over their person_attribution, or over nothing where they have none. */
export const isOnALinkSql = (attribution: string): string =>
  `(${attribution}.tagged_link_id IS NOT NULL
    OR (SELECT through.link_id FROM touches through WHERE through.id = ${attribution}.first_touch_id) IS NOT NULL)`;

/**
 * The day a person counts on, in SQL over their `people` row and person_attribution: when they first reached us, else
 * when we first had their details. Never the day they were tagged.
 */
export const reachedAtSql = (person: string, attribution: string): string =>
  `COALESCE((SELECT reached.at FROM touches reached WHERE reached.id = ${attribution}.first_touch_id), ${person}.created_at)`;

/**
 * The name of the campaign a person came from, in SQL over their person_attribution: the link they count on, else the
 * campaign their first touch named; null for neither.
 */
export const campaignSql = (attribution: string): string =>
  `COALESCE((SELECT tagged.name FROM campaign_links tagged WHERE tagged.id = ${attribution}.tagged_link_id),
    (SELECT COALESCE((SELECT through.name FROM campaign_links through WHERE through.id = came.link_id), came.utm_campaign)
      FROM touches came WHERE came.id = ${attribution}.first_touch_id))`;
