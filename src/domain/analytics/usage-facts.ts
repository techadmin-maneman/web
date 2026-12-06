// What PostHog keeps of each client (docs/posthog/DESIGN.md), set on their person with each milestone and by the
// nightly pass: their city, how far along they are and, once fitted, where they stand, the channel that brought them,
// their hair system package, whether they take WhatsApp news of launches and of their visits, and the month they first
// reached us. Never a name, a number or an address. The nightly pass tells PostHog of each client whose facts changed
// since it was last told, so a cohort by stage or standing keeps up with a client who did nothing.

import { indiaDate } from "../../lib/india-time.ts";
import { standingOn } from "../../policy/client-standing.ts";
import type { CallBudget } from "../../lib/call-budget.ts";
import type { Logger } from "../../log.ts";
import type { UsageFacts, UsagePlatform } from "../../providers/posthog/index.ts";
import { everyDaysSql } from "../booking/packages.ts";
import { stageSql, type ClientStage } from "../clients/client-stage.ts";
import { clientCityOf } from "../clients/places.ts";
import type { OpsInputs } from "../platform/ops-settings.ts";
import { latestConsentSql } from "../privacy/consents.ts";
import { usageMeasuredSql } from "./usage-choice.ts";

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

/** How many clients one call tells PostHog of. */
const PER_BATCH = 100;

interface Keyed {
  readonly person_id: string;
  readonly usage_key: string;
  readonly facts_sent: string | null;
}

/** The keyed clients PostHog may still hear of, after the ID given, in order. */
const KEYED = `SELECT k.person_id, k.usage_key, k.facts_sent FROM usage_keys k JOIN people p ON p.id = k.person_id
  LEFT JOIN person_attribution pa ON pa.person_id = k.person_id
  WHERE k.forgotten_at IS NULL AND p.test_record = 0 AND p.erased_at IS NULL AND pa.sharing_stopped_at IS NULL
    AND ${usageMeasuredSql("p.id")} = 1 AND k.person_id > ?1
  ORDER BY k.person_id LIMIT ?2`;

const TOLD = "UPDATE usage_keys SET facts_sent = ?2, facts_sent_at = ?3 WHERE person_id = ?1";

/** What the pass needs: its time, its budget of outside calls, its log and ops' inputs. */
export interface FactsRun {
  readonly now: Date;
  readonly budget: CallBudget;
  readonly log: Logger;
  readonly inputs: OpsInputs;
}

/**
 * Tells PostHog of each client whose facts changed since it was last told, a call for each hundred; says how many.
 * A batch not taken, or calls spent, leaves the rest for the next night: what PostHog was told is kept only once taken.
 */
export async function sendChangedFacts(db: D1Database, platform: UsagePlatform, run: FactsRun): Promise<number> {
  const at = run.now.toISOString();
  let after = "";
  let told = 0;
  for (;;) {
    const { results } = await db.prepare(KEYED).bind(after, PER_BATCH).all<Keyed>();
    const last = results.at(-1);
    if (last === undefined) break;
    after = last.person_id;
    const facts = await usageFacts(
      db,
      results.map(({ person_id }) => person_id),
      run.inputs,
      run.now,
    );
    const changed = results.flatMap((row) => {
      const now = facts.get(row.person_id);
      const json = JSON.stringify(now);
      return now === undefined || json === row.facts_sent ? [] : [{ row, facts: now, json }];
    });
    if (changed.length === 0) continue;
    if (!run.budget.spend(1)) break;
    const outcome = await platform.send(
      changed.map(({ row, facts: set }) => ({
        uuid: crypto.randomUUID(),
        event: "$set" as const,
        distinctId: row.usage_key,
        timestamp: at,
        properties: {},
        facts: set,
      })),
    );
    if (outcome.kind !== "sent") {
      run.log.warn("usage_facts_unsent", { outcome: outcome.kind, error: outcome.error });
      break;
    }
    await db.batch(changed.map(({ row, json }) => db.prepare(TOLD).bind(row.person_id, json, at)));
    told += changed.length;
  }
  run.log.info("usage_facts_told", { clients: told });
  return told;
}
