// What PostHog keeps of each client (docs/posthog/DESIGN.md), set on their person with each milestone and by the passes
// below: their name and number, so our team can find them there (ADR 0390), their city, how far along they are and,
// once fitted, where they stand, the channel that brought them, their hair system package, whether they take WhatsApp
// news of launches and of their visits, and the month they first reached us. Never an address. A client newly keyed is
// told of within minutes; the nightly pass tells PostHog of each whose facts changed since it was last told, so a
// cohort by stage or standing keeps up with a client who did nothing.

import { DAY_MS } from "../../lib/durations.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { hasNumber } from "../../lib/has-number.ts";
import { hasName } from "../../lib/person-name.ts";
import { clientChannelSql } from "../../policy/channels.ts";
import { standingOn } from "../../policy/client-standing.ts";
import type { CallBudget } from "../../lib/call-budget.ts";
import type { Logger } from "../../log.ts";
import type { UsageFacts, UsagePlatform } from "../../providers/posthog/index.ts";
import { everyDaysSql } from "../booking/packages.ts";
import { stageSql, type ClientStage } from "../clients/client-stage.ts";
import { clientCityOf } from "../clients/places.ts";
import type { OpsInputs } from "../platform/ops-settings.ts";
import { latestConsentSql } from "../privacy/consents.ts";
import { cookiesDeclinedSql, usageMeasuredSql } from "./usage-choice.ts";

/**
 * Their name and number: the number alone while they have given no name, and the name alone once the number is gone,
 * as what it then holds is our ID for them.
 */
const nameOf = ({ name, mobile_e164 }: FactsRow): string =>
  [hasName(name) ? name : "", hasNumber(mobile_e164) ? mobile_e164 : ""].filter((part) => part !== "").join(" ");

interface FactsRow {
  readonly id: string;
  readonly name: string;
  readonly mobile_e164: string;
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

const FACTS = `SELECT p.id, p.name, p.mobile_e164, ${clientCityOf("p")} AS city, ${stageSql("p", "?2", "?3")} AS stage,
    COALESCE(${clientChannelSql("pa")}, 'direct') AS channel, p.package,
    ${latestConsentSql("p.id", "whatsapp_launches")} AS launches, ${latestConsentSql("p.id", "whatsapp_visits")} AS visits,
    ${everyDaysSql("p.package", "p.service_every_days")} AS every, p.created_at,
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
        name: nameOf(row),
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

const KEYED_CLIENTS = `SELECT k.person_id, k.usage_key, k.facts_sent FROM usage_keys k JOIN people p ON p.id = k.person_id
  LEFT JOIN person_attribution pa ON pa.person_id = k.person_id`;

/** Whether PostHog may still hear of a keyed client. */
const MAY_HEAR = `k.forgotten_at IS NULL AND p.test_record = 0 AND p.erased_at IS NULL AND pa.sharing_stopped_at IS NULL
    AND ${usageMeasuredSql("p.id")} = 1 AND NOT ${cookiesDeclinedSql("p.id")}`;

/** The keyed clients PostHog may still hear of, after the ID given, in order. */
const KEYED = `${KEYED_CLIENTS} WHERE ${MAY_HEAR} AND k.person_id > ?1 ORDER BY k.person_id LIMIT ?2`;

/** Those keyed since the time given whom PostHog has not been told of. */
const NEWLY_KEYED = `${KEYED_CLIENTS}
  WHERE ${MAY_HEAR} AND k.facts_sent IS NULL AND k.created_at > ?1 ORDER BY k.created_at LIMIT ?2`;

/** How long a client newly keyed is told of between nights, where PostHog did not take them at once. */
const NEW_FOR_MS = DAY_MS;

/** Not for a client erased while PostHog was being told: nothing of theirs is kept again. */
const TOLD = `UPDATE usage_keys SET facts_sent = ?2, facts_sent_at = ?3
  WHERE person_id = ?1 AND EXISTS (SELECT 1 FROM people p WHERE p.id = ?1 AND p.erased_at IS NULL)`;

/** What a pass needs: its time, its budget of outside calls, its log and ops' inputs. */
export interface FactsRun {
  readonly now: Date;
  readonly budget: CallBudget;
  readonly log: Logger;
  readonly inputs: OpsInputs;
}

/**
 * Tells PostHog, in one call, of each of these clients whose facts changed since it was last told; says how many, or
 * null where the calls were spent or it did not take them. What it was told is kept only once taken.
 */
async function tell(
  db: D1Database,
  platform: UsagePlatform,
  run: FactsRun,
  keyed: readonly Keyed[],
): Promise<number | null> {
  const at = run.now.toISOString();
  const facts = await usageFacts(
    db,
    keyed.map(({ person_id }) => person_id),
    run.inputs,
    run.now,
  );
  const changed = keyed.flatMap((row) => {
    const now = facts.get(row.person_id);
    const json = JSON.stringify(now);
    return now === undefined || json === row.facts_sent ? [] : [{ row, facts: now, json }];
  });
  if (changed.length === 0) return 0;
  if (!run.budget.spend(1)) return null;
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
    return null;
  }
  await db.batch(changed.map(({ row, json }) => db.prepare(TOLD).bind(row.person_id, json, at)));
  return changed.length;
}

/**
 * Each night: tells PostHog of every client whose facts changed, a call for each hundred; says how many. A batch not
 * taken, or calls spent, leaves the rest for the next night.
 */
export async function sendChangedFacts(db: D1Database, platform: UsagePlatform, run: FactsRun): Promise<number> {
  let after = "";
  let told = 0;
  for (;;) {
    const { results } = await db.prepare(KEYED).bind(after, PER_BATCH).all<Keyed>();
    const last = results.at(-1);
    if (last === undefined) break;
    after = last.person_id;
    const taken = await tell(db, platform, run, results);
    if (taken === null) break;
    told += taken;
  }
  run.log.info("usage_facts_told", { clients: told });
  return told;
}

/** Every few minutes: tells PostHog of the clients newly keyed, so our team finds them by name the same day. */
export async function sendNewFacts(db: D1Database, platform: UsagePlatform, run: FactsRun): Promise<number> {
  const since = new Date(run.now.getTime() - NEW_FOR_MS).toISOString();
  const { results } = await db.prepare(NEWLY_KEYED).bind(since, PER_BATCH).all<Keyed>();
  if (results.length === 0) return 0;
  const told = (await tell(db, platform, run, results)) ?? 0;
  run.log.info("usage_new_facts_told", { clients: told });
  return told;
}
