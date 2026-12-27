// What a person types into a date range or a time picker, read as the day or the time it names (packages/web-kit/typed.ts).

import { describe, expect, it } from "vitest";
import { typedDay, typedMonth, typedTime } from "../../../packages/web-kit/typed.ts";

describe("a day typed", () => {
  it.each([
    ["5 Nov", "2026-11-05"],
    ["thu 5 november", "2026-11-05"],
    ["Thu, 26 Nov", "2026-11-26"],
    ["5 Nov 2027", "2027-11-05"],
    ["5/11", "2026-11-05"],
    ["05-11-27", "2027-11-05"],
    ["5.11.2026", "2026-11-05"],
    ["2026-11-05", "2026-11-05"],
    [" 29 Feb 2028 ", "2028-02-29"],
  ])("reads %s the Indian way round", (typed, day) => {
    expect(typedDay(typed, 2026)).toBe(day);
  });

  it.each(["", "5", "Nov", "31 Nov", "29 Feb", "5/13", "511", "soon", "5 nov 2026 x"])(
    "reads no day in “%s”",
    (typed) => {
      expect(typedDay(typed, 2026)).toBeNull();
    },
  );
});

describe("a month typed", () => {
  it.each([
    ["Sep 2026", "2026-09"],
    ["september 26", "2026-09"],
    ["9/26", "2026-09"],
    ["09-2026", "2026-09"],
    ["2026-09", "2026-09"],
    [" Dec ", "2026-12"],
    ["Jan 2027", "2027-01"],
  ])("reads %s", (typed, month) => {
    expect(typedMonth(typed, 2026)).toBe(month);
  });

  it.each(["", "9", "13/26", "0/26", "2026", "2026-13", "5 Sep 2026", "2026-09-05", "soon", "926"])(
    "reads no month in “%s”",
    (typed) => {
      expect(typedMonth(typed, 2026)).toBeNull();
    },
  );
});

describe("a time typed", () => {
  it.each([
    ["9:30 am", "09:30"],
    ["9.30", "09:30"],
    ["930", "09:30"],
    ["5pm", "17:00"],
    ["5 p.m.", "17:00"],
    ["17:05", "17:05"],
    ["12 am", "00:00"],
    ["12:15 pm", "12:15"],
    ["9", "09:00"],
    ["7", "07:00"],
    ["3", "15:00"],
    ["6:30", "18:30"],
    ["06:30", "06:30"],
    ["0330", "03:30"],
    ["6 am", "06:00"],
  ])("reads %s on the 24-hour clock", (typed, time) => {
    expect(typedTime(typed)).toBe(time);
  });

  it.each(["", "9:3", "9:75", "24:00", "13 pm", "0 am", "noon"])("reads no time in “%s”", (typed) => {
    expect(typedTime(typed)).toBeNull();
  });
});
