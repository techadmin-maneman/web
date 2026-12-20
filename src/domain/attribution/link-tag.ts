// Ops' tag of a person to a campaign link (docs/decisions/0421-one-campaign-link-a-person.md): it stands over their first
// touch, through every later one, until it is changed or taken off. What the touches recorded stays beside it, so taking
// it off puts that back; nor does it move a friend's, a partner's or a referrer's credit. Each change is audited.

import { touchChannel } from "../../policy/channels.ts";
import type { LinkKind } from "../../policy/campaign-links.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import { broughtWithinReachSql } from "../clients/places.ts";

/** A link a person may be tagged to: a retired one too, as people still come in from a stall after it. */
export interface TagLink {
  readonly id: string;
  readonly name: string;
  readonly kind: LinkKind;
  readonly code: string;
  readonly city: string | null;
  readonly created_at: string;
  readonly retired_at: string | null;
}

/**
 * The links staff may tag the person at ?1 to, in SQL over campaign_links `l`, with the cities they reach bound at ?2
 * (reachBinding): those of no one city, of a city of theirs or that brought someone there, and the one the person is
 * tagged to already. A society with no city is in one all the same, where we do not go, so it is not of no one city.
 */
const OFFERED = `(?2 IS NULL OR (l.city IS NULL AND l.kind <> 'society') OR l.city IN (SELECT value FROM json_each(?2))
  OR ${broughtWithinReachSql("l.id", "?2")}
  OR l.id = (SELECT tagged_link_id FROM person_attribution WHERE person_id = ?1))`;

/** Every link staff may tag the person to, the newest first. */
export async function tagLinks(db: D1Database, personId: string, reach: string | null): Promise<TagLink[]> {
  const { results } = await db
    .prepare(
      `SELECT l.id, l.name, l.kind, l.code, l.city, l.created_at, l.retired_at FROM campaign_links l
       WHERE ${OFFERED} ORDER BY l.created_at DESC, l.id`,
    )
    .bind(personId, reach)
    .all<TagLink>();
  return results;
}

interface LinkTags {
  readonly kind: LinkKind;
  readonly utm_source: string;
  readonly utm_medium: string;
  readonly utm_campaign: string;
}

/** The channel a visit through the link comes by. */
const channelOfLink = (link: LinkTags) =>
  touchChannel({
    utmSource: link.utm_source,
    utmMedium: link.utm_medium,
    utmCampaign: link.utm_campaign,
    gclid: null,
    gbraid: null,
    wbraid: null,
    fbclid: null,
    ctwaClid: null,
    referrer: null,
    code: link.kind === "society" ? "society" : null,
    declared: null,
    via: "site",
  });

type Change = Written & { readonly personId: string };

/**
 * Tags the person to the link, over any tag before it; no_link for one that is not there or not offered within `reach`,
 * or that was deleted meanwhile.
 */
export async function tagToLink(
  db: D1Database,
  change: Change & { readonly linkId: string; readonly reach: string | null },
): Promise<"tagged" | "no_link"> {
  const { personId, linkId } = change;
  const link = await db
    .prepare(
      `SELECT l.kind, l.utm_source, l.utm_medium, l.utm_campaign FROM campaign_links l WHERE l.id = ?3 AND ${OFFERED}`,
    )
    .bind(personId, change.reach, linkId)
    .first<LinkTags>();
  if (link === null) return "no_link";
  const at = change.now.toISOString();
  const entry = opsEntry(change, "client.link_tag", { kind: "person", id: personId }, { link_id: linkId });
  const reads = await db.batch([
    // First, so that it sees the tag as it stood: the link they are on already is no change.
    auditStatementWhen(db, entry, change.now, {
      sql: `EXISTS (SELECT 1 FROM campaign_links WHERE id = ?11)
        AND NOT EXISTS (SELECT 1 FROM person_attribution WHERE person_id = ?10 AND tagged_link_id = ?11)`,
      binds: [personId, linkId],
    }),
    db
      .prepare(
        `INSERT INTO person_attribution (person_id, tagged_link_id, tagged_channel, tagged_by, tagged_at, updated_at)
         SELECT ?1, id, ?3, ?4, ?5, ?5 FROM campaign_links WHERE id = ?2
         ON CONFLICT (person_id) DO UPDATE SET tagged_link_id = excluded.tagged_link_id,
           tagged_channel = excluded.tagged_channel, tagged_by = excluded.tagged_by, tagged_at = excluded.tagged_at,
           updated_at = excluded.updated_at
         WHERE person_attribution.tagged_link_id IS NOT excluded.tagged_link_id`,
      )
      .bind(personId, linkId, channelOfLink(link), change.actor.id, at),
    db.prepare("SELECT 1 FROM person_attribution WHERE person_id = ?1 AND tagged_link_id = ?2").bind(personId, linkId),
  ]);
  return reads.at(-1)?.results.length === 1 ? "tagged" : "no_link";
}

/** Takes the person's tag off, which puts back what their touches recorded; nothing for one tagged to none. */
export async function removeLinkTag(db: D1Database, change: Change): Promise<void> {
  const { personId } = change;
  const linkId = await db
    .prepare("SELECT tagged_link_id FROM person_attribution WHERE person_id = ?1")
    .bind(personId)
    .first<string>("tagged_link_id");
  if (linkId === null) return;
  const entry = opsEntry(change, "client.link_untag", { kind: "person", id: personId }, { link_id: linkId });
  await db.batch([
    auditStatementWhen(db, entry, change.now, {
      sql: "EXISTS (SELECT 1 FROM person_attribution WHERE person_id = ?10 AND tagged_link_id = ?11)",
      binds: [personId, linkId],
    }),
    db
      .prepare(
        `UPDATE person_attribution SET tagged_link_id = NULL, tagged_channel = NULL, tagged_by = NULL,
           tagged_at = NULL, updated_at = ?3 WHERE person_id = ?1 AND tagged_link_id = ?2`,
      )
      .bind(personId, linkId, change.now.toISOString()),
  ]);
}
