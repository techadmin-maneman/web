// What a person agreed to or refused, as the Timeline tells it.

import { DAY_MS } from "../../lib/durations.ts";
import { CONSENT_PURPOSES, consentStateOf, type ConsentPurpose, type ConsentSource } from "../../policy/consents.ts";
import { LIVE_FOR_MS } from "../calls/whose-call.ts";
import { takesBackSql } from "../clients/consent-taken-back.ts";
import { CLIENT, newest, rowsOf, type TimelineLine } from "./lines.ts";

/** That a call of theirs began after `from`, up to `to`. */
const callBegan = (from: string, to: string): string => `EXISTS (SELECT 1 FROM calls k WHERE k.person_id = ?1
  AND ((k.placed_at > ${from} AND k.placed_at <= ${to}) OR (k.first_placed_at > ${from} AND k.first_placed_at <= ${to})))`;

const PURPOSES = CONSENT_PURPOSES.map((purpose) => `'${purpose}'`).join(", ");

/**
 * Each answer said on a call is a row (docs/decisions/0475-a-demo-booked-on-a-call.md). The same one said again on that call,
 * with nothing else said of it between, is told once, as it was first said. Only what the Consents tab lists is told: the
 * agreements a form of the site takes (NoticePurpose) are not among them, and have no name in the console.
 */
const CONSENTS = `SELECT id, created_at AS at, purpose, granted, source, takes_back FROM (
    SELECT c.*, c.granted = 0 AND ${takesBackSql("c")} AS takes_back, LAG(c.created_at) OVER said AS before_at, LAG(c.granted) OVER said AS before_granted,
      LAG(c.source) OVER said AS before_source
    FROM consents c WHERE c.person_id = ?1 AND c.purpose IN (${PURPOSES})
      WINDOW said AS (PARTITION BY c.purpose ORDER BY c.created_at, c.rowid)) r
  WHERE NOT (r.source IS 'on_call' AND r.before_source IS 'on_call' AND r.before_granted IS r.granted
    AND (julianday(r.created_at) - julianday(r.before_at)) * ${String(DAY_MS)} < ${String(LIVE_FOR_MS)}
    AND NOT ${callBegan("r.before_at", "r.created_at")})
  ${newest("r.created_at")}`;

interface ConsentRow {
  readonly id: string;
  readonly at: string;
  readonly purpose: ConsentPurpose;
  readonly granted: number;
  readonly source: ConsentSource | null;
  readonly takes_back: number;
}

export async function consentLines(db: D1Database, personId: string): Promise<TimelineLine[]> {
  const rows = await rowsOf<ConsentRow>(db, CONSENTS, personId);
  return rows.map(({ granted, takes_back: takesBack, ...row }) => ({
    ...{ ...row, by: CLIENT, kind: "consent" as const, granted: granted === 1 },
    state: consentStateOf({ granted: granted === 1, takesBack: takesBack === 1 }),
  }));
}
