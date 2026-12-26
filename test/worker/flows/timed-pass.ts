// The timed flows served in a test as their jobs serve them (src/scheduled/flow-jobs.ts), at the time and hours it sets.

import { env } from "cloudflare:workers";
import type { ReminderHours } from "../../../src/domain/cities/city-rules.ts";
import { AFTER_DEMO, AFTER_FIT, FIT_NUDGES, INVITE, REVIEW } from "../../../src/domain/flows/after-visit.ts";
import { CREDITS_ENDING } from "../../../src/domain/flows/credits-ending.ts";
import { NEXT_SERVICE } from "../../../src/domain/flows/next-service.ts";
import { OWN_PATCH_CARE, OWN_PATCH_NUDGE } from "../../../src/domain/flows/own-patch.ts";
import { moveTold } from "../../../src/domain/flows/moving.ts";
import type { Source } from "../../../src/domain/flows/pass.ts";
import { serveTimed, type TimedFigures } from "../../../src/domain/flows/timed.ts";
import { EVENING_BEFORE, TWO_HOURS_BEFORE } from "../../../src/domain/flows/visit-day.ts";
import type { Held } from "../../../src/domain/flows/step-kinds.ts";
import { createLogger } from "../../../src/log.ts";
import { CREDIT_REMINDER_DAYS } from "../../../src/policy/credit-reminders.ts";
import { CHECK_IN_DAYS } from "../../../src/policy/follow-ups.ts";
import { DAY_BEFORE_REMINDER_HOUR } from "../../../src/policy/job-visibility.ts";
import { PERSON_LIMITS } from "../../../src/policy/person-limits.ts";
import { NEXT_VISIT_DAYS } from "../../../src/policy/next-visit.ts";
import { OWN_PATCH_NUDGE_DAYS } from "../../../src/policy/own-patch.ts";
import { PROMOTION_TIMES } from "../../../src/policy/promotion-times.ts";

export const FIGURES: TimedFigures = {
  checkInDays: CHECK_IN_DAYS,
  creditReminderDays: CREDIT_REMINDER_DAYS,
  nextVisitDays: NEXT_VISIT_DAYS,
  ownPatchNudgeDays: OWN_PATCH_NUDGE_DAYS,
  personLimits: PERSON_LIMITS,
  promotionTimes: PROMOTION_TIMES,
  reminderHour: DAY_BEFORE_REMINDER_HOUR,
};

interface Given {
  readonly hours?: ReminderHours;
  readonly figures?: Partial<TimedFigures>;
  readonly held?: Held;
}

/** One pass at `now`: the IDs of the messages it wrote. */
export async function passOf(sources: readonly Source[], now: Date, given: Given = {}): Promise<readonly string[]> {
  const { hours = DAY_BEFORE_REMINDER_HOUR, figures, held = {} } = given;
  const pass = { db: env.DB, now, log: createLogger(), hours, figures: { ...FIGURES, ...figures }, held };
  return (await serveTimed(pass, sources)).messages;
}

/** The minute's look at `now` at whoever something was told of: how many. */
export const minute = (now: Date, db = env.DB) =>
  moveTold({ db, now, log: createLogger() }, () => Promise.resolve(FIGURES));

export const remindOfTomorrow = (now: Date, hours?: ReminderHours) =>
  passOf([EVENING_BEFORE], now, hours === undefined ? {} : { hours });

export const followUp = (now: Date, checkInDays: TimedFigures["checkInDays"], hours: ReminderHours) =>
  passOf([AFTER_DEMO, AFTER_FIT, OWN_PATCH_CARE], now, { hours, figures: { checkInDays } });

/** The nudges of the visits done; the one about a patch of their own is apart. */
export const nudge = (now: Date, hours: ReminderHours, held: Held) =>
  passOf([FIT_NUDGES, REVIEW, INVITE], now, { hours, held });

export const nudgeOwnPatch = (now: Date, ownPatchNudgeDays: number, hours: ReminderHours) =>
  passOf([OWN_PATCH_NUDGE], now, { hours, figures: { ownPatchNudgeDays } });

export const remindOfDemosSoon = (now: Date, awaiting?: Held["awaiting"]) =>
  passOf([TWO_HOURS_BEFORE], now, awaiting === undefined ? {} : { held: { awaiting } });

export const remindOfNextService = (now: Date, nextVisitDays: TimedFigures["nextVisitDays"], hours?: ReminderHours) =>
  passOf([NEXT_SERVICE], now, { figures: { nextVisitDays }, ...(hours === undefined ? {} : { hours }) });

export const remindOfCredits = (now: Date, hours?: ReminderHours, creditReminderDays = CREDIT_REMINDER_DAYS) =>
  passOf([CREDITS_ENDING], now, { figures: { creditReminderDays }, ...(hours === undefined ? {} : { hours }) });

/** A database that lets something happen between a pass's reads and what it writes. */
export const changedDuring = (between: () => Promise<unknown>): D1Database =>
  new Proxy(env.DB, {
    get: (db, name) => {
      if (name === "batch")
        return async (statements: D1PreparedStatement[]) => {
          await between();
          return db.batch(statements);
        };
      const value: unknown = Reflect.get(db, name);
      return typeof value === "function" ? (value.bind(db) as unknown) : value;
    },
  });
