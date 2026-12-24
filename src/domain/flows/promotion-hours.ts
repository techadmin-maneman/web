// The hours of the flows' promotional messages (src/policy/promotion-times.ts), as a pass writes them (./pass.ts), and as
// one written already is sent (src/queues/messaging.ts): a retry at night waits for the next opening too.

import { indiaDate } from "../../lib/india-time.ts";
import type { Logger } from "../../log.ts";
import { hourHasCome } from "../../policy/city-settings.ts";
import type { Action } from "../../policy/flow-walk.ts";
import {
  isPromotionTime,
  lastPromotionTime,
  nextPromotionTime,
  PROMOTION_TIMES,
  type PromotionTimes,
} from "../../policy/promotion-times.ts";
import { queueUntil } from "../messages/send-claim.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import type { OpenRun } from "./open-runs.ts";
import type { Pass } from "./pass.ts";
import { isPromotionSql } from "./promotions.ts";
import { isPromotional, type StepKind } from "./step-kinds.ts";

export const promotionTimesOf = ({ promotionTimes = PROMOTION_TIMES }: Pick<Pass, "promotionTimes">): PromotionTimes =>
  promotionTimes;

/** Whether some city's reminder hour comes only once the day's promotional messages are over. */
export function isHourTooLate(pass: Pick<Pass, "hours" | "now" | "promotionTimes">): boolean {
  const { hours, now } = pass;
  const all = typeof hours === "number" ? [hours] : [hours.national, ...hours.cities.values()];
  const last = lastPromotionTime(promotionTimesOf(pass), now);
  return all.some((hour) => !hourHasCome(hour, last));
}

/** Whether what was due after the last day's hours may go now, though no reminder hour has come. */
export const goesNextDay = (pass: Pass): boolean =>
  isHourTooLate(pass) && isPromotionTime(promotionTimesOf(pass), pass.now);

/**
 * Whether a step due since `came` goes now. A promotional message is held outside the times ops set for those, and one
 * whose evening comes after them goes in the next day's.
 */
export async function answerOf(
  step: Action,
  came: Date | null,
  { reach }: Pick<OpenRun, "reach">,
  pass: Pass,
): Promise<Awaited<ReturnType<StepKind["ask"]>>> {
  const kind = pass.kinds[step.kind];
  if (kind === undefined) return "held";
  if (!isPromotional(step)) return kind.ask(step, reach);
  if (!isPromotionTime(promotionTimesOf(pass), pass.now)) return "held";
  const isOfDayBefore = came !== null && indiaDate(came) < indiaDate(pass.now);
  return kind.ask(step, reach.hourTooLate && isOfDayBefore ? { ...reach, hourCame: true } : reach);
}

/** Leaves a flow's promotional message queued until the hours next open, and says whether it did. */
export async function waitsForHours(
  { db, log }: { readonly db: D1Database; readonly log: Logger },
  messageId: string,
  now: Date,
): Promise<boolean> {
  const found = await db
    .prepare(`SELECT 1 FROM outbound_messages m WHERE m.id = ?1 AND ${isPromotionSql("m")}`)
    .bind(messageId)
    .first();
  if (found === null) return false;
  const { promotionTimes } = await readOpsInputs(db, now, log);
  if (isPromotionTime(promotionTimes, now)) return false;
  const opens = nextPromotionTime(promotionTimes, now);
  await queueUntil(db, messageId, opens);
  log.info("promotion_waits_for_hours", { until: opens.toISOString() });
  return true;
}
