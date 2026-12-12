// Sending the milestones waiting in usage_events to PostHog (docs/posthog/DESIGN.md), each cron run, in one batch: each
// under the client's key, with their facts, never their address. A batch is tried again after a failure, a minute on and
// then longer each time, and given up once the waits run out. None is sent of a test record, of a client erased, who
// asked that nothing of theirs be shared or who turned measurement off, of a lead who declined cookies and has booked
// nothing, nor one recorded long after it happened. While PostHog refuses the token every milestone waits an hour, and
// ops are told once.

import { ALERT_WORDS } from "../../config/alert-words.ts";
import type { CallBudget } from "../../lib/call-budget.ts";
import { DAY_MS, MINUTE_MS } from "../../lib/durations.ts";
import type { Logger } from "../../log.ts";
import type { UsageEventToSend, UsagePlatform, UsageSendOutcome } from "../../providers/posthog/index.ts";
import type { ServerUsageEvent } from "../../config/usage-events.ts";
import type { OpsInputs } from "../platform/ops-settings.ts";
import type { AlertOnce, ResolveAlert } from "../platform/alerts.ts";
import { cookiesDeclinedSql, usageMeasuredSql } from "./usage-choice.ts";
import { usageFacts } from "./usage-facts.ts";
import { keyPeople } from "./usage-key.ts";

/** How long each try after a failure waits, in minutes: the last given up after. As conversion-sends.ts's. */
const WAITS_MINUTES = [1, 5, 30, 120, 720] as const;

/** How long the milestones wait while PostHog refuses the token. */
const HELD_MINUTES = 60;

/** How long after a milestone it may be recorded and still be sent: one later is history a release found. */
const RECORDED_LATE_DAYS = 7;

/** How many milestones one run sends at most, all in one call. */
const PER_RUN = 100;

const HELD_KEY = "usage_held";

interface Due {
  readonly id: string;
  readonly event: ServerUsageEvent;
  readonly person_id: string;
  readonly occurred_at: string;
  readonly by_link: number | null;
  readonly template: string | null;
  readonly created_at: string;
  readonly tries: number;
  readonly test_record: number;
  readonly erased_at: string | null;
  readonly sharing_stopped_at: string | null;
  readonly measured: number;
  readonly declined: number;
}

const DUE = `SELECT e.id, e.event, e.person_id, e.occurred_at, e.by_link, s.template, e.created_at, e.tries,
    p.test_record, p.erased_at, pa.sharing_stopped_at, ${usageMeasuredSql("p.id")} AS measured,
    ${cookiesDeclinedSql("p.id")} AS declined
  FROM usage_events e JOIN people p ON p.id = e.person_id
  LEFT JOIN person_attribution pa ON pa.person_id = e.person_id
  LEFT JOIN cohort_sends s ON e.event = 'cohort_message_sent' AND s.id = e.subject_id
  WHERE e.state = 'pending' AND e.next_at <= ?1
  ORDER BY e.next_at LIMIT ?2`;

const WRITE = `UPDATE usage_events SET state = ?2, tries = tries + ?3, error = ?4, next_at = ?5, sent_at = ?6
  WHERE id = ?1`;

/** Every milestone due waits the hour with the one refused. */
const HOLD = `UPDATE usage_events SET next_at = ?1, error = ?3 WHERE state = 'pending' AND next_at <= ?2`;

/** Why a waiting milestone is never sent, or null where it is to be. */
function notFor(due: Due): string | null {
  if (due.test_record === 1) return "test_record";
  if (due.erased_at !== null) return "erased";
  if (due.sharing_stopped_at !== null) return "sharing_stopped";
  if (due.measured === 0) return "not_measured";
  if (due.declined === 1) return "cookies_declined";
  if (Date.parse(due.created_at) - Date.parse(due.occurred_at) > RECORDED_LATE_DAYS * DAY_MS) return "recorded_late";
  return null;
}

/** The row's state after its batch: sent; waiting again, a longer wait each try; or given up. */
function written(db: D1Database, due: Due, now: Date, outcome: UsageSendOutcome | { kind: "skipped"; why: string }) {
  // A skipped milestone was never tried.
  const tried = outcome.kind === "skipped" ? 0 : 1;
  const set = (state: string, error: string | null, next: string | null, sentAt: string | null) =>
    db.prepare(WRITE).bind(due.id, state, tried, error, next, sentAt);
  if (outcome.kind === "skipped") return set("skipped", outcome.why, null, null);
  if (outcome.kind === "sent") return set("sent", null, null, now.toISOString());
  const wait = outcome.kind === "failed" ? WAITS_MINUTES[due.tries] : undefined;
  if (wait === undefined) return set("failed", outcome.error, null, null);
  return set("pending", outcome.error, new Date(now.getTime() + wait * MINUTE_MS).toISOString(), null);
}

/** What a run needs: its time, its budget of outside calls, its log, the keys' secret, ops' inputs and alerts. */
export interface UsageRun {
  readonly now: Date;
  readonly budget: CallBudget;
  readonly log: Logger;
  readonly secret: string;
  readonly inputs: OpsInputs;
  readonly alerts: { readonly alertOnce: AlertOnce; readonly resolveAlert: ResolveAlert };
}

async function batchOf(db: D1Database, sendable: readonly Due[], run: UsageRun): Promise<UsageEventToSend[]> {
  const ids = [...new Set(sendable.map(({ person_id }) => person_id))];
  const [keys, facts] = await Promise.all([
    keyPeople(db, run.secret, ids, run.now),
    usageFacts(db, ids, run.inputs, run.now),
  ]);
  return sendable.map((due) => ({
    uuid: due.id,
    event: due.event,
    distinctId: keys.get(due.person_id) ?? "",
    timestamp: due.occurred_at,
    properties: {
      ...(due.by_link === null ? {} : { by_link: due.by_link === 1 }),
      ...(due.template === null ? {} : { template: due.template }),
    },
    facts: facts.get(due.person_id) ?? null,
  }));
}

/** One run's milestones, in one batch; switched off, they wait. */
export async function sendUsageEvents(db: D1Database, platform: UsagePlatform, run: UsageRun): Promise<void> {
  const { results } = await db.prepare(DUE).bind(run.now.toISOString(), PER_RUN).all<Due>();
  const skipped = results.flatMap((due) => {
    const why = notFor(due);
    return why === null ? [] : [written(db, due, run.now, { kind: "skipped", why })];
  });
  if (skipped.length > 0) await db.batch(skipped);
  const sendable = results.filter((due) => notFor(due) === null);
  if (sendable.length === 0 || !run.budget.spend(1)) {
    if (results.length > 0) run.log.info("usage_sent", { skipped: skipped.length, waiting: sendable.length });
    return;
  }
  const outcome = await platform.send(await batchOf(db, sendable, run));
  if (outcome.kind === "held") {
    // Every batch would be refused the same way: the rest wait with it, and ops are told once.
    const until = new Date(run.now.getTime() + HELD_MINUTES * MINUTE_MS).toISOString();
    await db.prepare(HOLD).bind(until, run.now.toISOString(), outcome.error).run();
    run.log.warn("usage_held", { error: outcome.error });
    await run.alerts.alertOnce({ key: HELD_KEY, message: ALERT_WORDS.usage_held({ error: outcome.error }) });
    return;
  }
  await db.batch(sendable.map((due) => written(db, due, run.now, outcome)));
  run.log.info("usage_sent", { [outcome.kind]: sendable.length, skipped: skipped.length });
  if (outcome.kind === "sent") await run.alerts.resolveAlert(HELD_KEY);
}
