// The next visit, offered in the app and booked by the client
// (src/policy/next-visit.ts; ADR 0025, item 69; docs/archive/owner-answers-2026-09-27.md). The days are India's calendar days.

import { describe, expect, it } from "vitest";
import { FIRST_FIT_WINDOWS, windowsFor } from "../../../src/config/scheduling.ts";
import {
  atRiskFrom,
  atRiskIfDoneBy,
  firstFitOpens,
  firstFitToBookFrom,
  firstFitToBookIfConsultedBy,
  lastBookableDay,
  NEXT_VISIT_DAY_BOUNDS,
  NEXT_VISIT_DAY_KEYS,
  NEXT_VISIT_DAYS,
  type NextVisitDayKey,
  type NextVisitDays,
  nextVisitAfter,
  nextVisitType,
  offeredDay,
  offeredWindow,
  daysPastHorizon,
  remindedIfDoneBetween,
  serviceDue,
} from "../../../src/policy/next-visit.ts";
import { addDays, indiaDate } from "../../../src/lib/india-time.ts";
import { openSpan, type ValueOf } from "../../../src/policy/flow-times.ts";
import { isWait } from "../../../src/policy/flow-walk.ts";
import { FlowDefinition } from "../../../src/policy/flows.ts";
import { SERVICE_EVERY_DAYS } from "../../../src/policy/packages.ts";
import { TASK_GROUPS, TASK_SLA_HOURS } from "../../../src/policy/tasks.ts";
import { databaseThrough } from "../database/migrations.ts";

/** Monday 21 September 2026, and the Tuesday after it. */
const TODAY = "2026-09-21";
const TOMORROW = "2026-09-22";

/** A package's service visit, every 30 days as a new package's is (src/policy/packages.ts). */
const EVERY = SERVICE_EVERY_DAYS.start;

const { definition } =
  databaseThrough().prepare("SELECT definition FROM flow_versions WHERE flow_id = 'next'").get() ?? {};
const [beforeDue, pastDue] = FlowDefinition.parse(JSON.parse(String(definition))).steps.filter(isWait);

/** The days a service may fall due on for its reminder to go on the evening of `today`, as the flow's waits have it. */
function remindedIfDueBetween(today: string, days: NextVisitDays) {
  const valueOf: ValueOf = ({ key }) => days[key as NextVisitDayKey];
  if (beforeDue === undefined) throw new Error("no wait before the due day");
  const evening = new Date(`${today}T12:30:00.000Z`);
  const span = openSpan({ wait: beforeDue, late: "until_next_wait", next: pastDue }, evening, valueOf);
  return { from: indiaDate(new Date(span?.from ?? 0)), to: addDays(indiaDate(new Date(span?.to ?? 0)), -1) };
}

describe("the next visit", () => {
  it("makes the next service due 30 days on, with a reminder 7 days before and an At-risk task 7 days after", () => {
    // Due its package's 30 days after the last first fit, service or replacement.
    expect(EVERY).toBe(30);
    expect(serviceDue("2026-09-10", EVERY)).toBe("2026-10-10");
    // The reminder 7 days before it is due, and the At-risk client task 7 days after.
    expect(NEXT_VISIT_DAYS.reminder_before_due).toBe(7);
    expect(NEXT_VISIT_DAYS.at_risk_after_due).toBe(7);
    expect(atRiskFrom("2026-09-10", NEXT_VISIT_DAYS, EVERY)).toBe("2026-10-17");
    expect(TASK_GROUPS).toContain("at_risk_client");
  });

  // "If the client's piece falls due before, offer the replacement instead."
  it("offers a replacement when the hair system falls due by the service's day, and a service otherwise", () => {
    expect(nextVisitType("2026-10-10", "2026-10-05")).toBe("replacement");
    expect(nextVisitType("2026-10-10", "2026-10-10")).toBe("replacement");
    expect(nextVisitType("2026-10-10", "2026-10-11")).toBe("service");
    expect(nextVisitType("2026-10-10", null)).toBe("service");
  });

  it("offers the next visit on its due day, or tomorrow once that has passed", () => {
    // Offered on the day it falls due, or tomorrow once that has passed: the client books it, on the day they choose.
    expect(offeredDay("2026-10-10", TOMORROW)).toBe("2026-10-10");
    expect(offeredDay("2026-09-01", TOMORROW)).toBe(TOMORROW);
  });

  it("offers whichever falls due first, the service or the hair system, and an overdue one for tomorrow", () => {
    // A service past its due day keeps that day, and is offered for tomorrow.
    expect(nextVisitAfter("2026-08-01", null, TOMORROW, EVERY)).toEqual({
      type: "service",
      dueOn: "2026-08-31",
      offeredOn: TOMORROW,
    });
    // A piece falling due before the service is offered on its own day, not the service's.
    expect(nextVisitAfter("2026-09-10", "2026-10-05", TOMORROW, EVERY)).toEqual({
      type: "replacement",
      dueOn: "2026-10-05",
      offeredOn: "2026-10-05",
    });
    // A piece already overdue is offered for tomorrow, under its own due day.
    expect(nextVisitAfter("2026-09-10", "2026-09-01", TOMORROW, EVERY)).toEqual({
      type: "replacement",
      dueOn: "2026-09-01",
      offeredOn: TOMORROW,
    });
    // Both overdue, the service first: the overdue piece is still the visit offered, for tomorrow.
    expect(nextVisitAfter("2026-08-01", "2026-09-10", TOMORROW, EVERY)).toEqual({
      type: "replacement",
      dueOn: "2026-09-10",
      offeredOn: TOMORROW,
    });
    // A piece falling due after the service is offered stays a service.
    expect(nextVisitAfter("2026-09-10", "2026-10-11", TOMORROW, EVERY)).toMatchObject({ type: "service" });
  });

  it("opens the fit the day after the consultation, unless ops set a lead time", () => {
    expect(NEXT_VISIT_DAYS.first_fit_lead).toBe(0);
    // No minimum: tomorrow, the first day anything is booked on, even after a consultation done today.
    expect(firstFitOpens(TODAY, TOMORROW, NEXT_VISIT_DAYS)).toBe(TOMORROW);
    // A lead time ops set counts from the consultation's day.
    expect(firstFitOpens("2026-09-18", TOMORROW, { ...NEXT_VISIT_DAYS, first_fit_lead: 10 })).toBe("2026-09-28");
    expect(firstFitOpens("2026-09-01", TOMORROW, { ...NEXT_VISIT_DAYS, first_fit_lead: 10 })).toBe(TOMORROW);
  });

  it("puts a fit still to book on the Tasks board 7 days after its consultation", () => {
    expect(TASK_GROUPS).toContain("first_fit_to_book");
    expect(firstFitToBookFrom("2026-09-10", NEXT_VISIT_DAYS)).toBe("2026-09-17");
    expect(firstFitToBookIfConsultedBy(TODAY, NEXT_VISIT_DAYS)).toBe("2026-09-14");
  });

  it("lets a client book 45 days ahead, so the next service is bookable the day the last visit closes", () => {
    expect(NEXT_VISIT_DAYS.horizon).toBe(45);
    const last = lastBookableDay(TOMORROW, NEXT_VISIT_DAYS);
    expect(last).toBe("2026-11-05");
    // A service due 30 days after a visit done today is inside it.
    expect(serviceDue(TODAY, EVERY) <= last).toBe(true);
  });

  it("reminds of a service due up to a week from now, one past its day until the client is at risk, and never of one done today", () => {
    const one = { least: EVERY, most: EVERY };
    expect(remindedIfDueBetween(TODAY, NEXT_VISIT_DAYS)).toEqual({ from: "2026-09-15", to: "2026-09-28" });
    expect(remindedIfDoneBetween(TODAY, remindedIfDueBetween(TODAY, NEXT_VISIT_DAYS), one)).toEqual({
      from: "2026-08-16",
      to: "2026-08-29",
    });
    // A reminder as long as the cadence would fall the day the visit was done: it goes the day after instead.
    expect(
      remindedIfDoneBetween(TODAY, remindedIfDueBetween(TODAY, { ...NEXT_VISIT_DAYS, reminder_before_due: 14 }), {
        least: 14,
        most: 14,
      }),
    ).toEqual({ from: "2026-09-01", to: "2026-09-20" });
    // Packages of different cadences read the widest range, each visit then held to its own due day.
    expect(remindedIfDoneBetween(TODAY, remindedIfDueBetween(TODAY, NEXT_VISIT_DAYS), { least: 21, most: 45 })).toEqual(
      {
        from: "2026-08-01",
        to: "2026-09-07",
      },
    );
  });

  it("offers the next visit in the window of the one it follows, where a visit of its kind can start in it", () => {
    expect(offeredWindow("first_fit", "afternoon")).toBe("afternoon");
    expect(offeredWindow("service", "evening")).toBe("evening");
    // A first fit's two slots and a replacement's slot and a half do not fit in the evening.
    expect(offeredWindow("first_fit", "evening")).toBeNull();
    expect(offeredWindow("replacement", "evening")).toBeNull();
  });

  it("makes a client at risk the day that is a week past their due day", () => {
    // Done 15 August, due 14 September, at risk from 21 September.
    expect(atRiskIfDoneBy(TODAY, NEXT_VISIT_DAYS, EVERY)).toBe("2026-08-15");
    expect(atRiskFrom("2026-08-15", NEXT_VISIT_DAYS, EVERY)).toBe(TODAY);
  });

  it("gives both of ops' new groups the allowance every group starts with", () => {
    expect(TASK_SLA_HOURS.at_risk_client).toBe(48);
    expect(TASK_SLA_HOURS.first_fit_to_book).toBe(48);
  });
});

describe("the figures ops set", () => {
  it("are one of each key, each committed figure inside its own bounds", () => {
    expect(Object.keys(NEXT_VISIT_DAYS)).toEqual([...NEXT_VISIT_DAY_KEYS]);
    expect(Object.keys(NEXT_VISIT_DAY_BOUNDS)).toEqual([...NEXT_VISIT_DAY_KEYS]);
    for (const key of NEXT_VISIT_DAY_KEYS) {
      const { min, max } = NEXT_VISIT_DAY_BOUNDS[key];
      expect(NEXT_VISIT_DAYS[key], key).toBeGreaterThanOrEqual(min);
      expect(NEXT_VISIT_DAYS[key], key).toBeLessThanOrEqual(max);
    }
  });

  it("never let the horizon be shorter than the fortnight the date strip shows", () => {
    expect(NEXT_VISIT_DAY_BOUNDS.horizon.min).toBe(14);
  });

  // The app offers a visit on the day it falls due, so the horizon must reach as far as any of them.
  it("name the figures that reach past the horizon, and none for the committed ones", () => {
    expect(daysPastHorizon(NEXT_VISIT_DAYS)).toEqual([]);
    expect(daysPastHorizon({ ...NEXT_VISIT_DAYS, first_fit_lead: 30, horizon: 20 })).toEqual(["first_fit_lead"]);
    expect(daysPastHorizon({ ...NEXT_VISIT_DAYS, first_fit_lead: 20, horizon: 20 })).toEqual([]);
  });

  it("let the lead time be nought, and no other figure", () => {
    expect(NEXT_VISIT_DAY_BOUNDS.first_fit_lead.min).toBe(0);
    for (const key of NEXT_VISIT_DAY_KEYS.filter((each) => each !== "first_fit_lead")) {
      expect(NEXT_VISIT_DAY_BOUNDS[key].min, key).toBeGreaterThan(0);
    }
  });
});

// The site's form no longer asks for a first fit to follow the consultation: the consultation and
// fit in one visit took its place (src/policy/one-visit.ts). What a first fit can start in stands.
describe("the first fit's windows", () => {
  it("start in the morning or the afternoon, since its two slots do not fit in the evening's", () => {
    expect([...FIRST_FIT_WINDOWS]).toEqual(windowsFor("first_fit"));
    expect(windowsFor("first_fit")).not.toContain("evening");
    expect(windowsFor("replacement")).not.toContain("evening");
    expect(windowsFor("service")).toEqual(["morning", "afternoon", "evening"]);
  });
});
