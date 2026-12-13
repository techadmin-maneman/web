// The key a person is measured under in PostHog (docs/posthog/DESIGN.md): the reporting copy's key for them
// (client-key.ts), so the two can be read side by side. The reporting copy names nobody; PostHog holds each client's
// name and number beside the key (ADR 0390). It is handed to a page only once the person's number is proved or they are
// signed in, and never to a test record, an erased person or a client who turned measurement off. A page that kept a
// key asks before using it again (keyStillMeasured).

import { clientKeys } from "./client-key.ts";
import { usageMeasuredSql } from "./usage-choice.ts";

/** A key as it is handed out: 32 hex characters. */
export const USAGE_KEY_PATTERN = /^[0-9a-f]{32}$/;

/** Each person's key, kept in usage_keys the first time it is made. */
export async function keyPeople(
  db: D1Database,
  secret: string,
  personIds: readonly string[],
  now: Date,
): Promise<Map<string, string>> {
  const keys = await clientKeys(secret, personIds);
  if (keys.size === 0) return keys;
  const at = now.toISOString();
  await db.batch(
    [...keys].map(([personId, key]) =>
      db
        .prepare("INSERT INTO usage_keys (person_id, usage_key, created_at) VALUES (?1, ?2, ?3) ON CONFLICT DO NOTHING")
        .bind(personId, key, at),
    ),
  );
  return keys;
}

/** Whether a person may be measured under a key: not a test record, not erased, and measurement not turned off. */
const MEASURED = `p.test_record = 0 AND p.erased_at IS NULL AND ${usageMeasuredSql("p.id")} = 1`;

/**
 * The person's key for a page to measure them under; null where there is no secret, or they may not be measured. One
 * trip: the key is kept only where they may be measured, and the same read says whether they may.
 */
export async function usageKeyFor(
  db: D1Database,
  secret: string | null,
  personId: string,
  now: Date,
): Promise<string | null> {
  if (secret === null) return null;
  const key = (await clientKeys(secret, [personId])).get(personId);
  if (key === undefined) return null;
  const [, measured] = await db.batch<{ yes: number }>([
    db
      .prepare(
        `INSERT INTO usage_keys (person_id, usage_key, created_at) SELECT p.id, ?2, ?3 FROM people p
         WHERE p.id = ?1 AND ${MEASURED} ON CONFLICT DO NOTHING`,
      )
      .bind(personId, key, now.toISOString()),
    db.prepare(`SELECT 1 AS yes FROM people p WHERE p.id = ?1 AND ${MEASURED}`).bind(personId),
  ]);
  return measured !== undefined && measured.results.length > 0 ? key : null;
}

/** Whether a key a page kept may still be used: handed out, not forgotten, and its person still measured. */
export async function keyStillMeasured(db: D1Database, key: string): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS yes FROM usage_keys k JOIN people p ON p.id = k.person_id
       WHERE k.usage_key = ?1 AND k.forgotten_at IS NULL AND ${MEASURED}`,
    )
    .bind(key)
    .first<{ yes: number }>();
  return row !== null;
}
