// When a message waiting on us rings Care's phones (src/policy/message-alerts.ts): which chats come first and why, a ring
// for each message, a priority one again until it is answered, and everyone told once those on shift have not answered.
// Care are on from 9:30 am to 7 pm. Every time is India's.

import { describe, expect, it } from "vitest";
import { indiaInstant } from "../../../src/lib/india-time.ts";
import { CARE_HOURS } from "../../../src/policy/care-hours.ts";
import { priorityNow, priorityOn, ringDue, type WaitingForRing } from "../../../src/policy/message-alerts.ts";

const DAY = "2026-12-14";
const at = (time: string, date = DAY) => indiaInstant(date, time);
const iso = (time: string, date = DAY) => at(time, date).toISOString();

const NOTHING = { asked_for_person: false, problem: false, visit_days: [] };

/** A chat whose client wrote once at `time`, and has rung for nobody. */
const wrote = (time: string, facts: Partial<WaitingForRing> = {}, date = DAY): WaitingForRing => ({
  ...NOTHING,
  waiting_since: iso(time, date),
  first_waiting_at: iso(time, date),
  rang_at: null,
  rang_for: null,
  everyone_rang_at: null,
  ...facts,
});

/** The same chat once its phones rang at `time`. */
const rang = (chat: WaitingForRing, time: string, date = DAY): WaitingForRing => ({
  ...chat,
  rang_at: iso(time, date),
  rang_for: chat.waiting_since,
});

const due = (chat: WaitingForRing, time: string, date = DAY) => ringDue(chat, at(time, date), CARE_HOURS);

describe("which chats come first", () => {
  it("is one who asked for a person, reported a problem, or has a visit today or tomorrow, in that order", () => {
    expect(priorityOn(DAY, NOTHING)).toBeNull();
    expect(priorityOn(DAY, { ...NOTHING, visit_days: ["2026-12-15"] })).toBe("visit_tomorrow");
    expect(priorityOn(DAY, { ...NOTHING, visit_days: ["2026-12-15", DAY] })).toBe("visit_today");
    expect(priorityOn(DAY, { ...NOTHING, problem: true, visit_days: [DAY] })).toBe("problem");
    expect(priorityOn(DAY, { asked_for_person: true, problem: true, visit_days: [DAY] })).toBe("asked_for_person");
  });

  it("is no visit yesterday's, or in two days", () => {
    expect(priorityOn(DAY, { ...NOTHING, visit_days: ["2026-12-13", "2026-12-16"] })).toBeNull();
  });
});

describe("a message in Care's hours", () => {
  it("rings once, at once", () => {
    const chat = wrote("11:00");
    expect(due(chat, "11:00")).toEqual({ reason: null, everyone: false });
    expect(due(rang(chat, "11:00"), "11:10")).toBeNull();
  });

  it("rings again for the client's next one", () => {
    const chat = { ...rang(wrote("11:00"), "11:00"), waiting_since: iso("11:04") };
    expect(due(chat, "11:04")).toEqual({ reason: null, everyone: false });
  });

  it("rings everyone once it has waited 15 minutes, and then no more", () => {
    const chat = rang(wrote("11:00"), "11:00");
    expect(due(chat, "11:14")).toBeNull();
    expect(due(chat, "11:15")).toEqual({ reason: null, everyone: true });
    expect(due({ ...rang(chat, "11:15"), everyone_rang_at: iso("11:15") }, "11:40")).toBeNull();
  });

  it("counts those 15 minutes from their first message since we last wrote", () => {
    const chat = { ...rang(wrote("11:00"), "11:00"), waiting_since: iso("11:14") };
    expect(due(chat, "11:15")).toEqual({ reason: null, everyone: true });
  });
});

describe("a priority message", () => {
  const asked = { asked_for_person: true };

  it("rings again every five minutes until it is answered, the cron's minute a little early or not", () => {
    const chat = rang(wrote("11:00", asked), "11:00");
    expect(due(chat, "11:04")).toBeNull();
    expect(ringDue(chat, new Date(at("11:05").getTime() - 20_000), CARE_HOURS)).toEqual({
      reason: "asked_for_person",
      everyone: false,
    });
    expect(due(rang(chat, "11:15"), "11:20")).toEqual({ reason: "asked_for_person", everyone: true });
  });

  it("rings again as often as ops set", () => {
    const chat = rang(wrote("11:00", asked), "11:00");
    expect(ringDue(chat, at("11:05"), { ...CARE_HOURS, lead_alert: 10 })).toBeNull();
    expect(ringDue(chat, at("11:10"), { ...CARE_HOURS, lead_alert: 10 })).not.toBeNull();
  });

  it("rings after Care close, and through the night", () => {
    expect(due(wrote("21:30", asked), "21:30")).toEqual({ reason: "asked_for_person", everyone: false });
    const chat = rang(wrote("21:30", asked), "21:30");
    expect(due(chat, "03:00", "2026-12-15")).toEqual({ reason: "asked_for_person", everyone: true });
  });

  it("rings no more a day after their last message, when no reply of ours would reach them", () => {
    const chat = rang(wrote("11:00", asked), "11:00");
    expect(due(chat, "11:00", "2026-12-15")).not.toBeNull();
    expect(due(chat, "11:01", "2026-12-15")).toBeNull();
  });
});

describe("a message outside Care's hours", () => {
  it("rings no phone until they open, then once, and everyone after 15 minutes of their hours", () => {
    const chat = wrote("21:30");
    expect(due(chat, "21:30")).toBeNull();
    expect(due(chat, "09:29", "2026-12-15")).toBeNull();
    expect(due(chat, "09:30", "2026-12-15")).toEqual({ reason: null, everyone: false });
    const told = rang(chat, "09:30", "2026-12-15");
    expect(due(told, "09:44", "2026-12-15")).toBeNull();
    expect(due(told, "09:45", "2026-12-15")).toEqual({ reason: null, everyone: true });
  });

  // At midnight a visit the day after becomes tomorrow's: the chat waits for the morning as it did when they wrote.
  it("does not start ringing at midnight for a visit two days off when they wrote", () => {
    const chat = wrote("21:30", { visit_days: ["2026-12-16"] });
    expect(priorityNow(chat, at("00:01", "2026-12-15"), CARE_HOURS)).toBeNull();
    expect(due(chat, "00:01", "2026-12-15")).toBeNull();
    expect(priorityNow(chat, at("09:30", "2026-12-15"), CARE_HOURS)).toBe("visit_tomorrow");
  });

  it("rings for a visit the next day", () => {
    expect(due(wrote("21:30", { visit_days: ["2026-12-15"] }), "21:30")).toEqual({
      reason: "visit_tomorrow",
      everyone: false,
    });
  });
});
