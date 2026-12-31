// The booking sheet's day and time (apps/app/src/booking/steps/WhenStep.tsx; docs/decisions/0210-booking-by-start-time.md,
// docs/decisions/0430-book-from-today.md): the earliest open time to choose, and the due day's, the days with no
// count and the due day marked, the day's starts under its morning, afternoon and evening, today's from its first open
// one, a taken one struck through and not to be chosen, and the time chosen saying when the technician arrives.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WhenStep } from "../../apps/app/src/booking/steps/WhenStep.tsx";
import { lengthWords } from "@maneman/web-kit/visit-length";
import { clockOf } from "@maneman/web-kit/dates";
import { plainDay } from "@maneman/web-kit/plain-date";
import type { Availability, BookingWindow } from "../../apps/app/src/api.ts";
import type { Day } from "../../apps/app/src/booking/days.ts";
import { arrivalHours, booking } from "../../apps/app/src/content.ts";

const PRICE = { amount_ex_gst: 200000, amount: 200000, gst_percent: 0 };
const copy = booking.when;

/** A start on Tuesday 22 September at `time`, India's clock, marked Recommended where `recommended`. */
const start = (time: string, open: boolean, charged = false, recommended = false) => {
  const startsAt = new Date(`2026-09-22T${time}:00+05:30`);
  return {
    time,
    starts_at: startsAt.toISOString(),
    arrives_by: new Date(startsAt.getTime() + 30 * 60_000).toISOString(),
    open,
    change_charged: charged,
    recommended,
  };
};

const DAY: Day = {
  date: "2026-09-22",
  price: PRICE,
  windows: [
    { window: "morning", start: "09:00", end: "12:00", open: true, change_charged: false },
    { window: "afternoon", start: "12:00", end: "16:00", open: false, change_charged: false },
    { window: "evening", start: "16:00", end: "20:00", open: true, change_charged: false },
  ],
  starts: [start("09:00", false), start("11:30", true, false, true), start("12:00", false), start("16:00", true, true)],
};

/** The next day, every start taken. */
const FULL: Day = { ...DAY, date: "2026-09-23", starts: DAY.starts.map((each) => ({ ...each, open: false })) };

const AVAILABILITY: Availability = {
  type: "service",
  service: { tier: "standard", name: "Service visit", minutes: 90 },
  price: PRICE,
  add_ons: [],
  change_notice_hours: 24,
  opens: DAY.date,
  last: FULL.date,
  days: [DAY, FULL],
};

let page: HTMLDivElement;
let root: Root;
let chosen: string[];
let earliest: string[];

const step = (picked: string | null, offered: string | null = null, offeredWindow: BookingWindow | null = null) =>
  createElement(WhenStep, {
    title: copy.title,
    step: { at: 1, of: 2 },
    onBack: undefined,
    onClose: () => undefined,
    availability: AVAILABILITY,
    moveNotice: null,
    stockNote: null,
    offered,
    offeredWindow,
    date: DAY.date,
    chosenStart: picked,
    later: null,
    busy: false,
    holding: false,
    problem: null,
    onChooseDate: () => undefined,
    onChooseStart: (startsAt: string) => {
      chosen.push(startsAt);
    },
    onEarliest: (date: string, startsAt: string) => {
      earliest.push(`${date} ${startsAt}`);
    },
    onNext: () => undefined,
  });

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  chosen = [];
  earliest = [];
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  vi.useRealTimers();
});

/** The day's times, as their labels read. */
const times = () => [...page.querySelectorAll('input[name="booking-time"]')].map((input) => input.closest("label"));

/** The row that offers a time, by its title, and its Choose. */
const rowOf = (title: string) => [...page.querySelectorAll("li")].find((row) => row.textContent.startsWith(title));
const chooseOf = (title: string) => rowOf(title)?.querySelector("button");

describe("the day and time", () => {
  it("offers the earliest open time with Choose, read with the time it picks, and its row is not pressed", () => {
    act(() => {
      root.render(step(null));
    });
    const row = rowOf(copy.earliest);
    expect(row?.textContent).toContain(copy.at(plainDay(DAY.date), "11:30 am"));
    act(() => {
      row?.click();
    });
    expect(earliest).toEqual([]);
    expect(chooseOf(copy.earliest)?.getAttribute("aria-label")).toBe(
      copy.chooseAt(copy.at(plainDay(DAY.date), "11:30 am")),
    );
    act(() => {
      chooseOf(copy.earliest)?.click();
    });
    expect(earliest).toEqual([`${DAY.date} ${DAY.starts[1]?.starts_at ?? ""}`]);
  });

  it("holds Back, Choose, the days, the times and later dates while Continue is on its way", () => {
    act(() => {
      const held = { busy: true, holding: true, onBack: () => earliest.push("back") };
      root.render(createElement(WhenStep, { ...step(null, DAY.date, "evening").props, ...held }));
    });
    const back = page.querySelector<HTMLButtonElement>(`button[aria-label="${booking.back}"]`);
    act(() => {
      back?.click();
    });
    expect(back?.disabled ?? back?.getAttribute("aria-disabled")).toBe(true);
    for (const row of [copy.earliest, copy.due]) {
      act(() => {
        chooseOf(row)?.click();
      });
      expect(chooseOf(row)?.getAttribute("aria-disabled")).toBe("true");
    }
    expect(earliest).toEqual([]);
    for (const name of ["booking-date", "booking-time"])
      expect(page.querySelector(`input[name="${name}"]`)?.closest("[inert]")).not.toBeNull();
  });

  it("lets another time be picked while the days are read again after one was taken, Continue still waiting", () => {
    act(() => {
      root.render(createElement(WhenStep, { ...step(null).props, busy: true }));
    });
    expect(page.querySelector("[inert]")).toBeNull();
    act(() => {
      chooseOf(copy.earliest)?.click();
    });
    expect(earliest).toHaveLength(1);
    expect(page.querySelector('button[aria-busy="true"]')?.textContent).toContain(copy.continue);
  });

  it("says no count under a day, a full one Full and not to be chosen, and marks the day the visit is due on", () => {
    act(() => {
      root.render(step(null, DAY.date));
    });
    const days = [...page.querySelectorAll<HTMLInputElement>('input[name="booking-date"]')];
    expect(days.map((day) => day.closest("label")?.textContent)).toEqual(["Tue22" + copy.due, "Wed23" + copy.full]);
    expect(days.map((day) => day.disabled)).toEqual([false, true]);
  });

  it("offers the due day at a tap, at its first open time in the window offered, else its first open time", () => {
    act(() => {
      root.render(step(null, DAY.date, "evening"));
    });
    const evening = DAY.starts[3]?.starts_at ?? "";
    expect(rowOf(copy.due)?.textContent).toContain(copy.at(plainDay(DAY.date), clockOf(evening)));
    act(() => {
      chooseOf(copy.due)?.click();
    });
    expect(earliest).toEqual([`${DAY.date} ${evening}`]);
    act(() => {
      root.render(step(null, DAY.date, "afternoon"));
    });
    expect(rowOf(copy.due)?.textContent).toContain(
      copy.at(plainDay(DAY.date), clockOf(DAY.starts[1]?.starts_at ?? "")),
    );
    // The due time is the earliest one too, so it is offered once, as the due day.
    expect(rowOf(copy.earliest)).toBeUndefined();
    // A full due day offers nothing to choose.
    act(() => {
      root.render(step(null, FULL.date));
    });
    expect(rowOf(copy.due)).toBeUndefined();
  });

  it("leaves out today's times before its first open one", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-22T10:00:00+05:30"));
    act(() => {
      root.render(step(null));
    });
    expect(times().map((label) => label?.textContent)).toEqual([
      `11:30 am, ${copy.recommended}`,
      "12:00 pm, taken",
      "4:00 pm",
    ]);
  });

  it("sits the times under the parts of the day, with no count, a taken one not to be chosen", () => {
    act(() => {
      root.render(step(null));
    });
    // A time that drives least says so beneath it, read with it.
    expect(times().map((label) => label?.textContent)).toEqual([
      "9:00 am, taken",
      `11:30 am, ${copy.recommended}`,
      "12:00 pm, taken",
      "4:00 pm",
    ]);
    expect(times().map((label) => label?.querySelector("input")?.disabled)).toEqual([true, false, true, false]);
    expect(page.textContent).not.toMatch(/\d+ (open|left)/);
    expect(page.textContent).toContain(`Afternoon${copy.fullyBooked}`);
  });

  it("sends the start chosen, and says the day and when the technician arrives above Continue", () => {
    act(() => {
      root.render(step(null));
    });
    act(() => {
      times()[1]?.querySelector("input")?.click();
    });
    expect(chosen).toEqual([DAY.starts[1]?.starts_at]);
    const picked = DAY.starts[1];
    if (picked === undefined) throw new Error("no start");
    const markup = renderToStaticMarkup(step(picked.starts_at));
    expect(markup).toContain(copy.chosen(plainDay(DAY.date), arrivalHours(picked)));
  });

  it("marks a time already inside the notice", () => {
    const markup = renderToStaticMarkup(step(DAY.starts[3]?.starts_at ?? null));
    expect(markup).toContain(copy.within(24));
  });
});

// The sheet said "1½ hours" where the card said "1 hour 30 minutes" and the site "90 minutes".
describe("a visit's length", () => {
  it("reads as the site says it", () => {
    expect([45, 60, 90, 135, 180].map(lengthWords)).toEqual([
      "45 minutes",
      "60 minutes",
      "90 minutes",
      "2 hours 15 minutes",
      "3 hours",
    ]);
  });
});
