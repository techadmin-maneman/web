// When a lead is contacted next, and why (src/domain/leads/next-contact.ts, src/policy/leads.ts;
// docs/decisions/0413-leads-for-growth.md). Every time is India's, on Monday 21 September 2026 unless said; Care are on
// from 9 am to 9 pm.

import { describe, expect, it } from "vitest";
import { dueToday, nextContact, type ContactFacts } from "../../../src/domain/leads/next-contact.ts";
import { indiaInstant } from "../../../src/lib/india-time.ts";
import { CARE_HOURS, clockOf } from "../../../src/policy/care-hours.ts";
import { firstContactBy, LEAD_RULES } from "../../../src/policy/leads.ts";

const at = (time: string, day = "2026-09-21") => indiaInstant(day, time);
const clock = { now: at("12:00"), hours: CARE_HOURS, rules: LEAD_RULES, patchCallDays: 14 };
const QUIET: ContactFacts = {
  step: "talking",
  follow_up_at: null,
  follow_up_why: null,
  left_details_at: null,
  waiting_since: null,
  patch_ends: null,
};
const next = (facts: Partial<ContactFacts>) => nextContact({ ...QUIET, ...facts }, clock);

describe("a new lead's first call", () => {
  it("is owed within the minutes ops set, in working hours", () => {
    expect(firstContactBy(at("12:00"), LEAD_RULES, CARE_HOURS)).toEqual(at("12:15"));
    const night = firstContactBy(at("23:30"), LEAD_RULES, CARE_HOURS);
    expect(night.getTime()).toBeGreaterThanOrEqual(at(clockOf(CARE_HOURS.opens), "2026-09-22").getTime());
    expect(night.getTime()).toBeLessThan(at("13:00", "2026-09-22").getTime());
  });
});

describe("when a lead is contacted next", () => {
  it("is nothing where nothing asks for it, a visit is booked, or they are lost", () => {
    const asked = { follow_up_at: at("11:00").toISOString(), follow_up_why: "contact" } as const;
    expect(next({})).toBeNull();
    expect(next({ ...asked, step: "booked" })).toBeNull();
    expect(next({ ...asked, step: "lost" })).toBeNull();
  });

  it("is the soonest of what asks for it, and late once its moment has passed", () => {
    const followUp = { follow_up_at: at("17:00").toISOString(), follow_up_why: "contact" } as const;
    expect(next(followUp)).toEqual({ at: at("17:00").toISOString(), why: "follow_up", late: false });
    expect(next({ ...followUp, waiting_since: at("09:30").toISOString() })).toMatchObject({ why: "reply", late: true });
    expect(next({ ...followUp, follow_up_why: "try_again" })).toMatchObject({ why: "try_again" });
    expect(next({ follow_up_at: at("11:59").toISOString() })).toMatchObject({ late: true });
  });

  it("counts when they left their details for a new lead alone", () => {
    const left = { left_details_at: at("11:50").toISOString() };
    expect(next({ ...left, step: "new" })).toMatchObject({ at: at("12:05").toISOString(), why: "new", late: false });
    expect(next({ ...left, step: "trying" })).toBeNull();
  });

  it("is the call before the patch they wear ends, due all that day", () => {
    const due = (patch_ends: string) => next({ patch_ends });
    expect(due("2026-11")).toMatchObject({ why: "patch_ending", late: false });
    expect(dueToday(due("2026-11"), clock.now)).toBe(false);
    expect(due("2026-10")).toMatchObject({ late: true });
    const onTheDay = { ...clock, now: at("20:00", "2026-09-17") };
    const that = nextContact({ ...QUIET, patch_ends: "2026-10" }, onTheDay);
    expect(that).toMatchObject({ late: false });
    expect(dueToday(that, onTheDay.now)).toBe(true);
  });
});
