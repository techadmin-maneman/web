// The technician app's clock (apps/tech/src/lib/when.ts): the day it asks for,
// and the times and counts the boards write.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  arrival,
  clock,
  countdown,
  dayAfter,
  dayDate,
  lengthOf,
  metres,
  todayInIndia,
} from "../../../../apps/tech/src/lib/when.ts";
import { daysFromTo } from "../../../../apps/tech/src/lib/written.ts";

// A day says its year where it is not this one: the year these are in.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-11-12T06:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the day", () => {
  it("is India’s, which is five and a half hours ahead of UTC", () => {
    expect(todayInIndia(new Date("2030-09-19T18:29:59Z"))).toBe("2030-09-19");
    expect(todayInIndia(new Date("2030-09-19T18:30:00Z"))).toBe("2030-09-20");
  });

  it("turns over at the end of a month and a year", () => {
    expect(dayAfter("2030-09-30")).toBe("2030-10-01");
    expect(dayAfter("2030-12-31")).toBe("2031-01-01");
  });
});

describe("the times and counts", () => {
  // A 4 pm visit read "4:00" under "First at 9 am".
  it("writes a row’s time with am or pm, as the head of Today does", () => {
    expect(clock("2030-09-19T04:00:00.000Z")).toBe("9:30 am");
    expect(clock("2030-09-19T06:30:00.000Z")).toBe("12:00 pm");
    expect(clock("2030-09-19T10:30:00.000Z")).toBe("4:00 pm");
  });

  it("counts the wait in whole minutes and seconds, and never below nothing", () => {
    expect(countdown(11 * 60_000 + 42_000)).toBe("11:42");
    expect(countdown(1)).toBe("0:01");
    expect(countdown(-5_000)).toBe("0:00");
  });

  it("measures the distance in metres, then kilometres", () => {
    expect(metres(40)).toBe("40 m");
    expect(metres(1400)).toBe("1.4 km");
  });

  it("times a job in hours and minutes, and never backwards", () => {
    expect(lengthOf(0, 82 * 60_000)).toEqual({ hours: 1, minutes: 22 });
    expect(lengthOf(60_000, 0)).toEqual({ hours: 0, minutes: 0 });
  });
});

describe("the days and spans the design writes", () => {
  it("writes a day with its weekday, and nothing for a field left empty", () => {
    expect(dayDate("2026-11-12")).toBe("Thu 12 Nov");
    expect(dayDate("")).toBe("");
  });

  it("writes a span's month once where both days share it, and both across a month or a year", () => {
    expect(daysFromTo("2026-11-12", "2026-11-18")).toBe("12 to 18 Nov");
    expect(daysFromTo("2026-11-28", "2026-12-04")).toBe("28 Nov to 4 Dec");
    expect(daysFromTo("2026-12-29", "2027-01-04")).toBe("29 Dec 2026 to 4 Jan 2027");
  });

  it("writes the arrival window with to, as the rest of the app does", () => {
    const at = (time: string) => new Date(`2026-11-12T${time}:00+05:30`).toISOString();
    expect(arrival({ starts_at: at("09:30"), arrives_by: at("10:00") })).toBe("9:30 am to 10:00 am");
    expect(arrival({ starts_at: at("11:30"), arrives_by: at("12:30") })).toBe("11:30 am to 12:30 pm");
  });
});
