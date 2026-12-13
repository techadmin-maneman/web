// Whether a client's use of the app is measured: on until they turn it off in Profile › Privacy, and then off until
// they turn it back on (docs/posthog/DESIGN.md, 5.6). Each change is its own row of usage_choices, which is only ever
// added to; the latest says which it is.

/** Where a change was made. */
export type UsageChoiceSource = "app_profile";

/** An SQL expression, 1 or 0: 0 only when the person's latest change turned measurement off. */
export function usageMeasuredSql(personColumn: string): string {
  return `COALESCE((SELECT measured FROM usage_choices WHERE person_id = ${personColumn}
    ORDER BY created_at DESC, rowid DESC LIMIT 1), 1)`;
}

/**
 * An SQL expression, 1 or 0: 1 for a lead who has booked nothing and whose last answer to the site's cookie bar was a
 * Decline, of whom PostHog is told nothing (ADR 0390). A Decline is told to us as it is tapped; an Accept, only with
 * what they leave us next. A try-on's is read too, since the claim's touch is written after it and may fail.
 */
export function cookiesDeclinedSql(personColumn: string): string {
  return `(COALESCE((SELECT answer FROM (
      SELECT t.ad_consent AS answer, t.at FROM touches t WHERE t.person_id = ${personColumn} AND t.ad_consent IS NOT NULL
      UNION ALL
      SELECT j.ad_consent, j.number_proved_at FROM tryon_jobs j
        WHERE j.person_id = ${personColumn} AND j.ad_consent = 'denied'
      ) ORDER BY at DESC LIMIT 1), '') = 'denied'
    AND NOT EXISTS (SELECT 1 FROM appointments b WHERE b.person_id = ${personColumn}))`;
}

export async function usageMeasured(db: D1Database, personId: string): Promise<boolean> {
  const row = await db
    .prepare(`SELECT ${usageMeasuredSql("?1")} AS measured`)
    .bind(personId)
    .first<{ measured: number }>();
  return row?.measured !== 0;
}

/** Whether it is measured, and when the client last changed that: null while they never have. */
export async function usageChoiceOf(
  db: D1Database,
  personId: string,
): Promise<{ readonly measured: boolean; readonly at: string | null }> {
  const latest = await db
    .prepare(
      "SELECT measured, created_at FROM usage_choices WHERE person_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT 1",
    )
    .bind(personId)
    .first<{ measured: number; created_at: string }>();
  return latest === null ? { measured: true, at: null } : { measured: latest.measured === 1, at: latest.created_at };
}

/** The change, written only where it changes what the latest row says: a repeat keeps no row. */
export function recordUsageChoice(
  db: D1Database,
  choice: {
    readonly personId: string;
    readonly measured: boolean;
    readonly source: UsageChoiceSource;
    readonly at: Date;
  },
): D1PreparedStatement {
  const measured = choice.measured ? 1 : 0;
  return db
    .prepare(
      `INSERT INTO usage_choices (id, person_id, measured, source, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5 WHERE ${usageMeasuredSql("?2")} != ?3`,
    )
    .bind(crypto.randomUUID(), choice.personId, measured, choice.source, choice.at.toISOString());
}
