// When a lead is contacted next, and why (src/domain/leads/next-contact.ts, src/policy/leads.ts;
// docs/decisions/0413-leads-for-growth.md). Every time is India's, on one Monday unless said; Care are on from 9 am
// to 9 pm.

import { describe, expect, it } from "vitest";
import { dueToday, nextContact, type ContactFacts } from "../../../src/domain/leads/next-contact.ts";
import { indiaInstant } from "../../../src/lib/india-time.ts";
import { CARE_HOURS, clockOf } from "../../../src/policy/care-hours.ts";
import { firstContactBy, LEAD_RULES } from "../../../src/policy/leads.ts";

const at = (time: string, day = "2026-09-21") => indiaInstant(day, time);
const clock = {
  now: at("12:00"),
  hours: CARE_HOURS,
  rules: LEAD_RULES,
  ...{ patchCallDays: 14, atRiskAfterDue: 7, lostAfter: 90 },
};
const QUIET: ContactFacts = {
  step: "talking",
  follow_up_at: null,
  follow_up_why: null,
  follow_up_set_at: null,
  call_owed_since: null,
  waiting_since: null,
  patch_ends: null,
  patch_recorded_at: at("12:00", "2026-06-01").toISOString(),
  patch_service_due: null,
  contacted_at: null,
  replied_at: null,
  seen_at: null,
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

  it("is no follow-up once one of us has written to them on the day it falls due, or since one overdue fell due", () => {
    const followUp = { follow_up_at: at("17:00").toISOString(), follow_up_why: "contact" } as const;
    expect(next({ ...followUp, replied_at: at("08:00").toISOString() })).toBeNull();
    expect(next({ ...followUp, replied_at: at("23:59", "2026-09-20").toISOString() })).toMatchObject({
      why: "follow_up",
    });
    const overdue = { follow_up_at: at("17:00", "2026-09-18").toISOString(), follow_up_why: "contact" } as const;
    expect(next({ ...overdue, replied_at: at("17:00", "2026-09-18").toISOString() })).toBeNull();
    expect(next({ ...overdue, replied_at: at("16:59", "2026-09-18").toISOString() })).toMatchObject({ late: true });
  });

  it("is still the follow-up set for later today where the last message to them went before it was set", () => {
    const followUp = {
      follow_up_at: at("17:00").toISOString(),
      follow_up_why: "contact",
      follow_up_set_at: at("11:00").toISOString(),
    } as const;
    expect(next({ ...followUp, replied_at: at("10:00").toISOString() })).toMatchObject({
      why: "follow_up",
      late: false,
    });
    expect(next({ ...followUp, replied_at: at("11:30").toISOString() })).toBeNull();
  });

  it("is still the follow-up set for a later day when one of us writes to them today", () => {
    const tomorrow = { follow_up_at: at("17:00", "2026-09-22").toISOString(), follow_up_why: "contact" } as const;
    expect(next({ ...tomorrow, replied_at: at("10:00").toISOString() })).toEqual({
      at: tomorrow.follow_up_at,
      why: "follow_up",
      late: false,
    });
  });

  it("is the call owed since they left their details, a first one or another", () => {
    const left = { call_owed_since: at("11:50").toISOString() };
    const first = { at: at("12:05").toISOString(), why: "new", late: false };
    expect(next({ ...left, step: "new" })).toEqual(first);
    expect(next({ ...left, step: "talking" })).toEqual({ ...first, why: "again" });
    expect(next({ ...left, step: "booked" })).toBeNull();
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

  it("is the patch's call from the day it was recorded, where that was later, until a contact is logged", () => {
    const ended = { patch_ends: "2026-08", patch_recorded_at: at("10:30").toISOString() };
    const call = { at: at(clockOf(CARE_HOURS.opens)).toISOString(), why: "patch_ending", late: false };
    expect(next(ended)).toEqual(call);
    expect(next({ ...ended, contacted_at: at("10:29").toISOString() })).toEqual(call);
    expect(next({ ...ended, contacted_at: at("10:30").toISOString() })).toBeNull();
    // Due on the 17th: a call the day before was about something else.
    const due = { patch_ends: "2026-10" };
    expect(next({ ...due, contacted_at: at("23:59", "2026-09-16").toISOString() })).toMatchObject({ late: true });
    const followUp = { follow_up_at: at("11:00", "2026-10-20").toISOString(), follow_up_why: "contact" } as const;
    expect(next({ ...due, ...followUp, contacted_at: at("00:00", "2026-09-17").toISOString() })).toMatchObject({
      why: "follow_up",
      late: false,
    });
  });

  it("is the call about a service past due, seven days on, until we are in touch or they count as lost", () => {
    const due = { patch_service_due: "2026-09-14" };
    const call = { at: at(clockOf(CARE_HOURS.opens)).toISOString(), why: "patch_service_due", late: false };
    expect(next(due)).toEqual(call);
    expect(next({ patch_service_due: "2026-09-13" })).toMatchObject({ late: true });
    for (const touched of ["contacted_at", "seen_at"] as const) {
      expect(next({ ...due, [touched]: at("23:59", "2026-09-20").toISOString() })).toEqual(call);
      expect(next({ ...due, [touched]: at("00:00").toISOString() })).toBeNull();
    }
    expect(next({ patch_service_due: "2026-06-16" })).toMatchObject({ why: "patch_service_due" });
    expect(next({ patch_service_due: "2026-06-15" })).toBeNull();
  });

  it("puts a service past due behind anything else due by today, and before what is set for later", () => {
    const due = { patch_service_due: "2026-09-10", follow_up_why: "contact" } as const;
    expect(next({ ...due, follow_up_at: at("18:00").toISOString() })).toMatchObject({ why: "follow_up" });
    expect(next({ ...due, follow_up_at: at("11:00", "2026-09-22").toISOString() })).toMatchObject({
      why: "patch_service_due",
      late: true,
    });
  });
});
