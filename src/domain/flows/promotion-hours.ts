// The hours of the flows' promotional messages (src/policy/promotion-times.ts), as a pass writes them (./pass.ts), and as
// one written already is sent (src/queues/messaging.ts): a retry at night waits for the next opening too.

import { waitsForCalls } from "../../config/message-kinds.ts";
import { HOUR_MS } from "../../lib/durations.ts";
import { indiaDate } from "../../lib/india-time.ts";
import type { Logger } from "../../log.ts";
import { hourHasCome } from "../../policy/city-settings.ts";
import type { Action } from "../../policy/flow-walk.ts";
import { reachedFrom, type FlowStep } from "../../policy/flows.ts";
import {
  isPromotionTime,
  lastPromotionTime,
  nextPromotionTime,
  PROMOTION_TIMES,
  type PromotionTimes,
} from "../../policy/promotion-times.ts";
import { heldByCallSql } from "../messages/calls-that-hold.ts";
import { queueUntil } from "../messages/send-claim.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import type { OpenRun } from "./open-runs.ts";
import type { FlowToRun, Pass } from "./pass.ts";
import { isPromotionSql } from "./promotions.ts";
import { isPromotional, messageKindOf, type StepKind } from "./step-kinds.ts";

export const promotionTimesOf = ({ promotionTimes = PROMOTION_TIMES }: Pick<Pass, "promotionTimes">): PromotionTimes =>
  promotionTimes;

/** Whether some city's reminder hour comes only once the day's promotional messages are over. */
export function isHourTooLate(pass: Pick<Pass, "hours" | "now" | "promotionTimes">): boolean {
  const { hours, now } = pass;
  const all = typeof hours === "number" ? [hours] : [hours.national, ...hours.cities.values()];
  const last = lastPromotionTime(promotionTimesOf(pass), now);
  return all.some((hour) => !hourHasCome(hour, last));
}

/** Whether one of a flow's versions has a message that is not promotional somewhere after this step. */
const isBeforeAnother = ({ versions }: FlowToRun, step: Action): boolean =>
  [...versions.values()].some(({ steps }) => {
    const after = reachedFrom(new Map(steps.map((each) => [each.id, each as FlowStep])), step.id);
    return steps.some((each) => each.kind === "message" && after.has(each.id) && !isPromotional(each));
  });

/**
 * Whether a promotional message is looked at though no reminder hour has come: due after the last day's hours, it may go
 * now, or it may have to be let go for what is behind it.
 */
export const isLookedAtAnyHour = (step: Action, flow: FlowToRun, pass: Pass): boolean =>
  isPromotional(step) &&
  ((isHourTooLate(pass) && isPromotionTime(promotionTimesOf(pass), pass.now)) || isBeforeAnother(flow, step));

/** A step, and when it fell due; null where no wait says. */
interface Due {
  readonly step: Action;
  readonly came: Date | null;
}
/** What is due of a run with some of its messages let go, by their results. */
type Without = (letGo: ReadonlyMap<string, string>) => readonly Due[];

/**
 * Whether a step goes now. A promotional message is held outside the times ops set for those, and one whose evening comes
 * after them goes in the next day's. One held past its own time is let go, never sent, once a message that is not
 * promotional is due behind it: a visit's reminder waits for no promotion, one a call holds included.
 */
export async function answerOf(
  { step, came }: Due,
  { reach }: Pick<OpenRun, "reach">,
  pass: Pass,
  without: Without,
): Promise<Awaited<ReturnType<StepKind["ask"]>> | "let_go"> {
  const kind = pass.kinds[step.kind];
  if (kind === undefined) return "held";
  if (!isPromotional(step)) {
    const answer = await kind.ask(step, reach);
    const isHeldByCall = answer === "held" && (await kind.ask(step, { ...reach, heldByCall: false })) !== "held";
    return isHeldByCall && (await isInTheWay(step, reach, pass, without)) ? "let_go" : answer;
  }
  const isOfDayBefore = came !== null && indiaDate(came) < indiaDate(pass.now);
  const since = isOfDayBefore ? { ...reach, hourCame: true } : reach;
  if (isPromotionTime(promotionTimesOf(pass), pass.now)) {
    const answer = await kind.ask(step, reach.hourTooLate ? since : reach);
    if (answer !== "held") return answer;
  }
  const isPastItsTime = (await kind.ask(step, { ...since, heldByCall: false })) !== "held";
  return isPastItsTime && (await isInTheWay(step, reach, pass, without)) ? "let_go" : "held";
}

/** Whether a message is one of those that wait while a call nobody has read may hold a wish that we stop. */
function waitsToGo(step: Action): boolean {
  const kind = messageKindOf(step);
  return kind !== null && waitsForCalls(kind, step.own?.kind);
}

/** Whether a message that is not promotional would go now, were this one let go, and those like it on the way there. */
async function isInTheWay(step: Action, reach: OpenRun["reach"], pass: Pass, without: Without): Promise<boolean> {
  const letGo = new Map([[step.id, "not_sent"]]);
  for (;;) {
    const next = without(letGo).find((due) => !letGo.has(due.step.id))?.step;
    if (next?.kind !== "message") return false;
    const isToWait = isPromotional(next) || (reach.heldByCall && waitsToGo(next));
    const answer = isToWait ? "not" : await pass.kinds.message?.ask(next, reach);
    if (answer !== "not") return answer === "goes";
    letGo.set(next.id, "not_sent");
  }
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

/**
 * Leaves a message queued while a call may hold a wish that we stop, and says whether it did. It is looked at
 * again an hour on, or as the hours open, so that it never goes at night.
 */
export async function waitsForCall(
  { db, log }: { readonly db: D1Database; readonly log: Logger },
  { messageId, personId }: { readonly messageId: string; readonly personId: string },
  now: Date,
): Promise<boolean> {
  const held = await db
    .prepare(`SELECT ${heldByCallSql("?1")} AS held`)
    .bind(personId)
    .first<number>("held");
  if (held !== 1) return false;
  const { promotionTimes } = await readOpsInputs(db, now, log);
  const next = new Date(now.getTime() + HOUR_MS);
  const until = isPromotionTime(promotionTimes, next) ? next : nextPromotionTime(promotionTimes, next);
  await queueUntil(db, messageId, until);
  log.info("message_waits_for_call", { until: until.toISOString() });
  return true;
}
