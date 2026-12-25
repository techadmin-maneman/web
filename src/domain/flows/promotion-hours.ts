// The hours of the flows' promotional messages (src/policy/promotion-times.ts), as a pass writes them (./pass.ts), and as
// one written already is sent (src/queues/messaging.ts): a retry at night waits for the next opening too.

import { waitsForCalls } from "../../config/message-kinds.ts";
import { addDays, indiaDate, indiaInstant } from "../../lib/india-time.ts";
import type { Logger } from "../../log.ts";
import { NOT_CALLED } from "../../policy/calls.ts";
import { hourHasCome } from "../../policy/city-settings.ts";
import { aheadOf, callTimesNow, cannotRing } from "../../policy/flow-place-by.ts";
import { holdsPlace } from "../../policy/flow-place.ts";
import { overAt, timeOf, type Late } from "../../policy/flow-times.ts";
import type { Action, Clock, Wait, Walkable } from "../../policy/flow-walk.ts";
import { reachedFrom, type FlowDefinition, type FlowStep } from "../../policy/flows.ts";
import { isPromotionTime, lastPromotionTime, nextPromotionTime, timeOfMinute } from "../../policy/promotion-times.ts";
import { cityReminderHours } from "../cities/city-rules.ts";
import { queueUntil } from "../messages/send-claim.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import type { OpenRun } from "./open-runs.ts";
import type { FlowToRun, Pass } from "./pass.ts";
import { isPromotionSql } from "./promotions.ts";
import { isPromotional, messageKindOf, ownWordsOf, type StepKind } from "./step-kinds.ts";

/** Whether some city's reminder hour comes only once the day's promotional messages are over. */
export function isHourTooLate(pass: Pick<Pass, "hours" | "now" | "promotionTimes">): boolean {
  const { hours, now } = pass;
  const all = typeof hours === "number" ? [hours] : [hours.national, ...hours.cities.values()];
  const last = lastPromotionTime(pass.promotionTimes, now);
  return all.some((hour) => !hourHasCome(hour, last));
}

/**
 * India's day a promotional message due at `came` may first go on: the next once that day's hours are over, or where the
 * reminder hour it goes from comes only after them. Any other message's is the day it falls due.
 */
function firstDayOf(step: Action, came: Date, { reach }: Pick<OpenRun, "reach">, pass: Pass): string {
  const day = indiaDate(came);
  if (!isPromotional(step)) return day;
  if (step.goes === "from_reminder_hour" && reach.hourTooLate) return addDays(day, 1);
  const times = pass.promotionTimes;
  return isPromotionTime(times, came) ? day : indiaDate(nextPromotionTime(times, came));
}

/** A pass as a run's walk reads it: whether its steps are written or a message of one is sent, they first go on the same day. */
export const clockOf = (run: Pick<OpenRun, "reach">, pass: Pass): Clock => ({
  ...pass,
  firstDay: (step, came) => firstDayOf(step, came, run, pass),
});

/**
 * The latest a step may go of any run. A promotional message for its day only may go the day after where the hours were
 * over as it fell due, or its reminder hour comes only after them (`firstDayOf`). It is looked for no further back than
 * that: a run taken on past its day is over, though ops may since have set its day later.
 */
export function latestOf(step: Action, wait: Wait, pass: Pick<Pass, "hours" | "now" | "promotionTimes">): Late {
  if (step.late !== "same_day" || !isPromotional(step)) return step.late ?? "any";
  if (step.goes === "from_reminder_hour" && isHourTooLate(pass)) return { days: 2 };
  const { now } = pass;
  const { closes } = pass.promotionTimes;
  const isInDays = !("events" in wait.until) && "days" in wait.until.by;
  if (isInDays && timeOf(wait) < timeOfMinute(closes)) return "same_day";
  // One with a time of day is late from the moment after it, so one due just as they close is looked for from before.
  const closed = indiaInstant(addDays(indiaDate(now), -1), timeOfMinute(isInDays ? closes - 1 : closes));
  return { minutes: (now.getTime() - closed.getTime()) / 60_000 };
}

/** The hours ops set as they stand now: each city's reminder hour, and the promotional ones. */
export async function hoursNow({
  db,
  now,
  log,
}: Pick<Pass, "db" | "now" | "log">): Promise<Pick<Pass, "hours" | "promotionTimes">> {
  const [inputs, cities] = await Promise.all([readOpsInputs(db, now, log), cityReminderHours(db)]);
  return { hours: { national: inputs.reminderHour, cities }, promotionTimes: inputs.promotionTimes };
}

/** Whether a call begun now for this run could ring nobody before its time is over. */
function ringsNobody(call: Action, version: Version, run: Looked, pass: Pass): boolean {
  const { now, valueOf } = pass;
  const by = holdsPlace(version) ? aheadOf(version, call, run.now, valueOf)?.by : undefined;
  const longest = overAt(call.longest ?? { days: 1 }, now, valueOf);
  return cannotRing(call, { now, by, longest, times: callTimesNow(valueOf) });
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
  ((isHourTooLate(pass) && isPromotionTime(pass.promotionTimes, pass.now)) || isBeforeAnother(flow, step));

/** A step, and when it fell due; null where no wait says. */
interface Due {
  readonly step: Action;
  readonly came: Date | null;
}
type Version = Walkable & Partial<Pick<FlowDefinition, "falls" | "asides">>;
type Looked = Pick<OpenRun, "reach" | "now">;
interface Behind {
  /** What is due of a run with some of its steps let go, by their results. */
  readonly without: (letGo: ReadonlyMap<string, string>) => readonly Due[];
  /** The version it is on. */
  readonly version: Version;
}

/**
 * Whether a step goes now. A promotional message is held outside the times ops set for those, and one whose evening comes
 * after them goes in the next day's. One held past its own time is let go, never sent, once a message that is not
 * promotional is due behind it: a visit's reminder waits for no promotion, one a call holds included.
 */
export async function answerOf(
  { step, came }: Due,
  run: Looked,
  pass: Pass,
  behind: Behind,
): Promise<Awaited<ReturnType<StepKind["ask"]>> | "let_go"> {
  const { reach } = run;
  const kind = pass.kinds[step.kind];
  if (kind === undefined) return "held";
  if (!isPromotional(step)) {
    const answer = await kind.ask(step, reach);
    const isHeldByCall = answer === "held" && (await kind.ask(step, { ...reach, heldByCall: false })) !== "held";
    return isHeldByCall && (await isInTheWay(step, run, pass, behind)) ? "let_go" : answer;
  }
  const isOfDayBefore = came !== null && indiaDate(came) < indiaDate(pass.now);
  const since = isOfDayBefore ? { ...reach, hourCame: true } : reach;
  if (isPromotionTime(pass.promotionTimes, pass.now)) {
    const answer = await kind.ask(step, reach.hourTooLate ? since : reach);
    if (answer !== "held") return answer;
  }
  const isPastItsTime = (await kind.ask(step, { ...since, heldByCall: false })) !== "held";
  return isPastItsTime && (await isInTheWay(step, run, pass, behind)) ? "let_go" : "held";
}

/** Whether a message is one of those that wait while a call nobody has read may hold a wish that we stop. */
function waitsToGo(step: Action, reach: OpenRun["reach"]): boolean {
  const kind = messageKindOf(step);
  return kind !== null && waitsForCalls(kind, ownWordsOf(step, reach));
}

/**
 * Whether a message that is not promotional would go now, were this one let go, and those like it on the way there, or a
 * call that can ring nobody any more.
 */
async function isInTheWay(step: Action, run: Looked, pass: Pass, behind: Behind): Promise<boolean> {
  const { reach } = run;
  const letGo = new Map([[step.id, "not_sent"]]);
  for (;;) {
    const next = behind.without(letGo).find((due) => !letGo.has(due.step.id))?.step;
    if (
      next?.kind === "call" &&
      ((await pass.kinds.call?.ask(next, reach)) === "not" || ringsNobody(next, behind.version, run, pass))
    ) {
      letGo.set(next.id, NOT_CALLED);
      continue;
    }
    if (next?.kind !== "message") return false;
    const isToWait = isPromotional(next) || (reach.heldByCall && waitsToGo(next, reach));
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
