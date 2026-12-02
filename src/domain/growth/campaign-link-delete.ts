// A campaign link deleted while it has converted no one (docs/decisions/0354-deleting-links-that-converted-no-one.md):
// nobody who came through it has left their details, and no cost stands on it. Its visits stay, as visits from where
// their tags say, without the link or its society's code; a cost removed from Spend lets go of it too.

import { touchChannel, type ChannelCode, type TouchCode, type TouchVia } from "../../policy/channels.ts";
import { auditStatementIfDeleted, type AuditActor } from "../platform/audit.ts";

/** Nobody who came through the link has left their details, and no cost stands on it; `id` is the SQL for its ID. */
export function convertedNoOne(id: string): string {
  return `(NOT EXISTS (SELECT 1 FROM touches WHERE link_id = ${id} AND person_id IS NOT NULL)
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

/** A visit's channel once the link's society code is gone from it: a friend's or partner's code stays. */
const channelWithout = (visit: VisitRow): ChannelCode =>
  touchChannel({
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

/** What a visit keeps of the link: neither the link nor, where it was the link's, the society's code. */
const LET_GO = "link_id = NULL, code_kind = CASE WHEN code_kind = 'society' THEN NULL ELSE code_kind END";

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
  const stands = convertedNoOne("?1");
  await db.batch([
    // Each statement holds only while the link still has converted no one, so all or none of them take.
    ...visits.map((visit) =>
      db
        .prepare(`UPDATE touches SET ${LET_GO}, channel = ?3 WHERE id = ?2 AND link_id = ?1 AND ${stands}`)
        .bind(change.id, visit.id, channelWithout(visit)),
    ),
    // A visit that came through after the read above lets go of the link too, its channel as it was.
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
