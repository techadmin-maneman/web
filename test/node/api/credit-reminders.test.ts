// When a client is reminded that free service visits are running out: a month before their last day, then a week
// before, as the flow's steps have it (migrations/0314_flows.sql, src/policy/flow-walk.ts).

import { describe, expect, it } from "vitest";
import { addDays, indiaDate, indiaInstant } from "../../../src/lib/india-time.ts";
import { CREDIT_REMINDER_DAYS, type CreditReminderDays } from "../../../src/policy/credit-reminders.ts";
import { cameAt } from "../../../src/policy/flow-times.ts";
import { isWait, walk, type RunNow } from "../../../src/policy/flow-walk.ts";
import { FlowDefinition } from "../../../src/policy/flows.ts";
import { databaseThrough } from "../database/migrations.ts";

const LAST_DAY = "2026-11-30";
const GIVEN_ON = "2025-11-30";

const { definition } =
  databaseThrough().prepare("SELECT definition FROM flow_versions WHERE flow_id = 'credits'").get() ?? {};
const FLOW = FlowDefinition.parse(JSON.parse(String(definition)));
const evening = (day: string) => indiaInstant(day, "18:00");

/** The day of the reminder open on the evening of `today`, or null: `remindedOn` the evening one last went. */
function creditReminderDay(lastDay: string, givenOn: string, today: string, remindedOn: string | null = null) {
  const clock = {
    now: evening(today),
    valueOf: ({ key }: { key?: string | undefined }) => CREDIT_REMINDER_DAYS[key as keyof CreditReminderDays],
  };
  const end = indiaInstant(addDays(lastDay, 1), "00:00");
  const moment = new Date(end.getTime() - 1);
  const run: RunNow = {
    event: "credits_ending",
    moments: { credits_end: moment },
    since: evening(givenOn),
    facts: new Set(),
    done: new Map(),
    waiting: new Set(),
    answers: new Map(),
    sentAt: () => null,
    gone: (_step, came) => remindedOn !== null && evening(remindedOn) >= came,
  };
  const [open] = walk(FLOW, run, clock).open;
  const wait = FLOW.steps.filter(isWait).find(({ id }) => id === open?.after);
  const day = wait === undefined ? null : cameAt(wait, moment, clock.valueOf);
  return day === null ? null : indiaDate(day);
}

const creditReminderOwed = (
  visits: { readonly lastDay: string; readonly givenOn: string; readonly remindedOn: string | null },
  today: string,
) => creditReminderDay(visits.lastDay, visits.givenOn, today, visits.remindedOn) !== null;

describe("the reminder due", () => {
  it("is none until a month before the last day", () => {
    expect(creditReminderDay(LAST_DAY, GIVEN_ON, "2026-10-30")).toBeNull();
    expect(creditReminderDay(LAST_DAY, GIVEN_ON, "2026-10-31")).toBe("2026-10-31");
  });

  it("is the week's from a week before, to the last day", () => {
    expect(creditReminderDay(LAST_DAY, GIVEN_ON, "2026-11-22")).toBe("2026-10-31");
    expect(creditReminderDay(LAST_DAY, GIVEN_ON, "2026-11-23")).toBe("2026-11-23");
    expect(creditReminderDay(LAST_DAY, GIVEN_ON, LAST_DAY)).toBe("2026-11-23");
  });

  it("is none for a reminder day on or before the day the visits were given", () => {
    expect(creditReminderDay(LAST_DAY, "2026-11-10", "2026-11-15")).toBeNull();
    expect(creditReminderDay(LAST_DAY, "2026-11-10", "2026-11-23")).toBe("2026-11-23");
    expect(creditReminderDay(LAST_DAY, "2026-11-23", "2026-11-25")).toBeNull();
  });
});

describe("a reminder is owed", () => {
  const visits = (remindedOn: string | null) => ({ lastDay: LAST_DAY, givenOn: GIVEN_ON, remindedOn });

  it("once a month before, and again a week before", () => {
    expect(creditReminderOwed(visits(null), "2026-10-31")).toBe(true);
    expect(creditReminderOwed(visits("2026-10-31"), "2026-11-05")).toBe(false);
    expect(creditReminderOwed(visits("2026-10-31"), "2026-11-23")).toBe(true);
    expect(creditReminderOwed(visits("2026-11-23"), "2026-11-28")).toBe(false);
  });

  it("only the week's, after an outage that missed the month's", () => {
    expect(creditReminderOwed(visits(null), "2026-11-25")).toBe(true);
    expect(creditReminderOwed(visits("2026-11-25"), "2026-11-26")).toBe(false);
  });

  it("not before the month's day", () => {
    expect(creditReminderOwed(visits(null), "2026-10-01")).toBe(false);
  });
});
