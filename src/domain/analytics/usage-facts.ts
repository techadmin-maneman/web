// What PostHog keeps of each client (docs/posthog/DESIGN.md), set on their person with each milestone and by the
// nightly pass: their city, how far along they are and, once fitted, where they stand, the channel that brought them,
// their hair system package, whether they take WhatsApp news of launches and of their visits, and the month they first
// reached us. Never a name, a number or an address.

import { indiaDate } from "../../lib/india-time.ts";
import { standingOn } from "../../policy/client-standing.ts";
import type { UsageFacts } from "../../providers/posthog/index.ts";
import { everyDaysSql } from "../booking/packages.ts";
import { stageSql, type ClientStage } from "../clients/client-stage.ts";
import { clientCityOf } from "../clients/places.ts";
import type { OpsInputs } from "../platform/ops-settings.ts";
import { latestConsentSql } from "../privacy/consents.ts";

interface FactsRow {
  readonly id: string;
  readonly city: string | null;
  readonly stage: ClientStage;
  readonly channel: string;
  readonly package: string | null;
  readonly launches: number | null;
  readonly visits: number | null;
  /** Days from a fitting to the next service's due day, by their package. */
  readonly every: number;
  /** Their last first fit, service or replacement done; null for one never fitted. */
  readonly fitted: string | null;
  readonly created_at: string;
}

const FACTS = `SELECT p.id, ${clientCityOf("p")} AS city, ${stageSql("p", "?2", "?3")} AS stage,
    COALESCE(pa.attributed_channel, 'direct') AS channel, p.package,
    ${latestConsentSql("p.id", "whatsapp_launches")} AS launches, ${latestConsentSql("p.id", "whatsapp_visits")} AS visits,
    ${everyDaysSql("p.package")} AS every, p.created_at,
    (SELECT MAX(a.window_start) FROM appointments a WHERE a.person_id = p.id AND a.deleted_at IS NULL
      AND a.status = 'completed' AND a.window_start IS NOT NULL AND a.window_end IS NOT NULL
      AND a.type IN ('first_fit', 'service', 'replacement')) AS fitted
  FROM people p LEFT JOIN person_attribution pa ON pa.person_id = p.id
  WHERE p.id IN (SELECT value FROM json_each(?1))`;

/** Each client's facts, by their ID, as they stand `now`, read against ops' At-risk grace and days to lost. */
export async function usageFacts(
  db: D1Database,
  personIds: readonly string[],
  inputs: OpsInputs,
  now: Date,
): Promise<Map<string, UsageFacts>> {
  const today = indiaDate(now);
  const grace = inputs.nextVisitDays.at_risk_after_due;
  const { results } = await db.prepare(FACTS).bind(JSON.stringify(personIds), grace, today).all<FactsRow>();
  return new Map(
    results.map((row) => [
      row.id,
      {
        city: row.city,
        stage: row.stage,
        standing:
          row.fitted === null
            ? null
            : standingOn(today, indiaDate(new Date(row.fitted)), {
                grace,
                lostAfter: inputs.lostAfterDays,
                cadence: row.every,
              }),
        channel: row.channel,
        package: row.package,
        whatsapp_launches: row.launches === 1,
        whatsapp_visits: row.visits === 1,
        lead_month: indiaDate(new Date(row.created_at)).slice(0, 7),
      },
    ]),
  );
}
