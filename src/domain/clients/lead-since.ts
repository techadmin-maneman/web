// When someone became a lead, and by what: the first time they left their number, tried a look, called or wrote to us
// (docs/decisions/0396-whoever-writes-is-a-lead.md).

export const LEAD_SOURCES = ["form", "waitlist", "tryon", "whatsapp", "phone", "instagram"] as const;

export interface LeadSince {
  readonly since: string;
  readonly source: (typeof LEAD_SOURCES)[number];
}

/** The person's first lead; null for a client, who has had a booking, and for someone marked not a client. */
export const leadSince = (db: D1Database, personId: string): Promise<LeadSince | null> =>
  db
    .prepare(
      `SELECT l.created_at AS since, COALESCE(l.source, 'form') AS source
       FROM leads l JOIN people p ON p.id = l.person_id
       WHERE l.person_id = ?1 AND p.client_since IS NULL ORDER BY l.created_at, l.rowid LIMIT 1`,
    )
    .bind(personId)
    .first<LeadSince>();
