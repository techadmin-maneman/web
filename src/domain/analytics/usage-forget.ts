// Telling PostHog to forget a client (docs/posthog/DESIGN.md): their person, events and recordings. An erased client's
// key is let go once PostHog has taken it; a client who turned measurement off keeps theirs, marked forgotten, until
// they turn it back on, when PostHog may hear of them afresh (both kept up by migration 0257's triggers). An erasure
// only marks the key, so an unreachable PostHog never holds one up. While the Worker has no key PostHog takes, every
// forget waits, and ops are told once.

import { ALERT_WORDS } from "../../config/alert-words.ts";
import type { CallBudget } from "../../lib/call-budget.ts";
import type { Logger } from "../../log.ts";
import type { UsagePlatform } from "../../providers/posthog/index.ts";
import type { AlertOnce, ResolveAlert } from "../platform/alerts.ts";

/** How many clients one run tells PostHog to forget at most, a call each. */
const PER_RUN = 20;

const HELD_KEY = "usage_forget_held";

interface Due {
  readonly person_id: string;
  readonly usage_key: string;
  readonly erased: number;
  readonly forget_from: string;
}

/** Each key PostHog is to forget, set as its client is erased or turns measurement off (migration 0257), oldest first. */
const DUE = `SELECT k.person_id, k.usage_key, p.erased_at IS NOT NULL AS erased, k.forget_from
  FROM usage_keys k JOIN people p ON p.id = k.person_id
  WHERE k.forget_from IS NOT NULL
  ORDER BY k.forget_from LIMIT ?1`;

const LET_GO = "DELETE FROM usage_keys WHERE person_id = ?1";

/** Forgotten, unless they turned measurement back on or off again since it was asked: then that stands. */
const FORGOTTEN =
  "UPDATE usage_keys SET forget_from = NULL, forgotten_at = ?2 WHERE person_id = ?1 AND forget_from = ?3";

/** What a run needs: its time, its budget of outside calls, its log and ops' alerts. */
export interface ForgetRun {
  readonly now: Date;
  readonly budget: CallBudget;
  readonly log: Logger;
  readonly alerts: { readonly alertOnce: AlertOnce; readonly resolveAlert: ResolveAlert };
}

/** One run's forgets; says how many PostHog took. One that failed is tried again on the next run. */
export async function forgetUsagePeople(db: D1Database, platform: UsagePlatform, run: ForgetRun): Promise<number> {
  const { results } = await db.prepare(DUE).bind(PER_RUN).all<Due>();
  let forgotten = 0;
  for (const due of results) {
    if (!run.budget.spend(1)) break;
    const outcome = await platform.forget(due.usage_key);
    if (outcome.kind === "held") {
      // Every forget would be refused the same way: the rest wait with it, and ops are told once.
      run.log.warn("usage_forget_held", { error: outcome.error });
      await run.alerts.alertOnce({ key: HELD_KEY, message: ALERT_WORDS.usage_forget_held({ error: outcome.error }) });
      break;
    }
    if (outcome.kind === "failed") {
      run.log.warn("usage_forget_failed", { error: outcome.error });
      continue;
    }
    const done =
      due.erased === 1
        ? db.prepare(LET_GO).bind(due.person_id)
        : db.prepare(FORGOTTEN).bind(due.person_id, run.now.toISOString(), due.forget_from);
    await done.run();
    forgotten += 1;
  }
  if (forgotten > 0) await run.alerts.resolveAlert(HELD_KEY);
  if (results.length > 0) run.log.info("usage_forgotten", { forgotten, due: results.length });
  return forgotten;
}
