// A campaign link deleted while it has converted no one (docs/decisions/0354-deleting-links-that-converted-no-one.md):
// nobody who came through it has left their details, and no cost stands on it. Its visits stay, as visits from where
// their tags say, without the link or its society's code; a cost removed from Spend lets go of it too.

import {
  carriesCampaign,
  touchChannel,
  type ChannelCode,
  type Touch,
  type TouchCode,
  type TouchVia,
} from "../../policy/channels.ts";
import { auditStatementIfDeleted, type AuditActor } from "../platform/audit.ts";

/**
 * Nobody who came through the link has left their details, by a form or a message with their number, nobody is tagged
 * to it, and no cost stands on it; `id` is the SQL for its ID.
 */
export function convertedNoOne(id: string): string {
  return `(NOT EXISTS (SELECT 1 FROM touches v WHERE v.link_id = ${id} AND (v.person_id IS NOT NULL
      OR (v.visitor_id IS NOT NULL AND EXISTS (SELECT 1 FROM touches o WHERE o.visitor_id = v.visitor_id
        AND (o.person_id IS NOT NULL OR o.mobile_e164 IS NOT NULL)))))
    AND NOT EXISTS (SELECT 1 FROM person_attribution WHERE tagged_link_id = ${id})
    AND NOT EXISTS (SELECT 1 FROM spend_entries WHERE link_id = ${id} AND removed_at IS NULL))`;
}

interface VisitRow {
  readonly id: string;
  readonly via: TouchVia;
  readonly utm_source: string | null;
  readonly utm_medium: string | null;
  readonly utm_campaign: string | null;
  readonly gclid: string | null;
  readonly gbraid: string | null;
  readonly wbraid: string | null;
  readonly fbclid: string | null;
  readonly ctwa_clid: string | null;
  readonly referrer: string | null;
  readonly code_kind: TouchCode | null;
  readonly declared_channel: ChannelCode | null;
}

/** A visit as the channel rule reads it, once the link's society code is gone: a friend's or partner's stays. */
const withoutTheLink = (visit: VisitRow): Touch => ({
  utmSource: visit.utm_source,
  utmMedium: visit.utm_medium,
  utmCampaign: visit.utm_campaign,
  gclid: visit.gclid,
  gbraid: visit.gbraid,
  wbraid: visit.wbraid,
  fbclid: visit.fbclid,
  ctwaClid: visit.ctwa_clid,
  referrer: visit.referrer,
  code: visit.code_kind === "society" ? null : visit.code_kind,
  declared: visit.declared_channel,
  via: visit.via,
});

/** How many visits one statement takes, as JSON: a link with many visits is let go of in a few statements. */
const PER_STATEMENT = 200;

/** What a visit keeps of the link: neither the link nor, where it was the link's, the society's code. */
const LET_GO = "link_id = NULL, code_kind = CASE WHEN code_kind = 'society' THEN NULL ELSE code_kind END";

/** A visit's value in the JSON list a statement takes. */
const FROM_LIST = (field: string) =>
  `(SELECT json_extract(j.value, '$.${field}') FROM json_each(?2) j WHERE json_extract(j.value, '$.id') = touches.id)`;

export async function deleteCampaignLink(
  db: D1Database,
  change: { readonly actor: AuditActor; readonly requestId: string; readonly now: Date; readonly id: string },
): Promise<"deleted" | "in_use" | "not_found"> {
  const link = await db
    .prepare("SELECT slug, name FROM campaign_links WHERE id = ?1")
    .bind(change.id)
    .first<{ slug: string; name: string }>();
  if (link === null) return "not_found";
  const { results: visits } = await db
    .prepare(
      `SELECT id, via, utm_source, utm_medium, utm_campaign, gclid, gbraid, wbraid, fbclid, ctwa_clid, referrer,
         code_kind, declared_channel FROM touches WHERE link_id = ?1`,
    )
    .bind(change.id)
    .all<VisitRow>();
  // Each visit's channel, and whether a campaign put anything in it, worked out again without the link.
  const worked = visits.map((visit) => {
    const touch = withoutTheLink(visit);
    return { id: visit.id, channel: touchChannel(touch), signal: carriesCampaign(touch) ? 1 : 0 };
  });
  const lists: string[] = [];
  for (let at = 0; at < worked.length; at += PER_STATEMENT) {
    lists.push(JSON.stringify(worked.slice(at, at + PER_STATEMENT)));
  }
  const stands = convertedNoOne("?1");
  await db.batch([
    // Each statement holds only while the link still has converted no one, so all or none of them take.
    ...lists.map((list) =>
      db
        .prepare(
          `UPDATE touches SET ${LET_GO}, channel = ${FROM_LIST("channel")}, campaign_signal = ${FROM_LIST("signal")}
           WHERE link_id = ?1 AND id IN (SELECT json_extract(value, '$.id') FROM json_each(?2)) AND ${stands}`,
        )
        .bind(change.id, list),
    ),
    // A visit that came through after the read above lets go of the link too, as it was otherwise.
    db.prepare(`UPDATE touches SET ${LET_GO} WHERE link_id = ?1 AND ${stands}`).bind(change.id),
    db.prepare(`UPDATE spend_entries SET link_id = NULL WHERE link_id = ?1 AND ${stands}`).bind(change.id),
    db.prepare(`DELETE FROM campaign_links WHERE id = ?1 AND ${stands}`).bind(change.id),
    auditStatementIfDeleted(
      db,
      {
        surface: "ops",
        actor: change.actor,
        action: "campaign_link.delete",
        subject: { kind: "campaign_link", id: change.id },
        requestId: change.requestId,
        detail: { slug: link.slug, name: link.name, visits: visits.length },
      },
      change.now,
      { table: "campaign_links", column: "id", value: change.id },
    ),
  ]);
  const kept = await db.prepare("SELECT 1 FROM campaign_links WHERE id = ?1").bind(change.id).first();
  return kept === null ? "deleted" : "in_use";
}
