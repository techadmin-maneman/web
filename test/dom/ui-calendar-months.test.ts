// The year's months over a period's calendar (packages/ui/Calendar.tsx, packages/ui/CalendarMonths.tsx): opened by a
// month's name, chosen from, left by Escape or by a day typed; and where the keyboard is after each.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DayRange } from "../../packages/ui/calendar-days.ts";
import { DateRange } from "../../packages/ui/DateRange.tsx";
import { DATES } from "../../packages/ui/date-words.ts";
import { openPanel } from "./pickers.ts";

vi.mock("../../packages/web-kit/clock.ts", () => ({ apiNow: () => Date.parse("2026-12-20T04:30:00Z") }));

let page: HTMLElement;
let root: Root;
beforeEach(() => {
  // jsdom shows no popover, and gives the keyboard to nothing in one: shown, it is drawn.
  Reflect.set(HTMLElement.prototype, "showPopover", function (this: HTMLElement) {
    this.style.display = "block";
  });
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
});

async function draw(start: DayRange, limits: { readonly min?: string; readonly max?: string } = {}) {
  const Held = () => {
    const [range, onRange] = useState(start);
    return createElement(DateRange, { label: "Between", range, onRange, ...limits });
  };
  act(() => {
    root.render(createElement(Held));
  });
  await openPanel(page.querySelector<HTMLElement>('button[aria-label^="Between: "]'));
}

const panel = () => page.querySelector<HTMLElement>("[popover]:not([data-leaving])");
const called = (name: string): HTMLElement => {
  const found = [...(panel()?.querySelectorAll<HTMLElement>("button") ?? [])].find(
    (each) =>
      (each.ariaLabel ?? each.getAttribute("aria-label") ?? each.textContent) === name &&
      !each.closest('[aria-hidden="true"]'),
  );
  if (found === undefined) throw new Error(`no ${name}`);
  return found;
};
/** A press as a mouse makes it: the calendar leaves the keyboard where it was. */
const press = (name: string) => {
  act(() => {
    called(name).click();
  });
};
const key = (name: string) => {
  act(() => {
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
  });
};
const isOn = () => {
  const on = document.activeElement;
  return on?.getAttribute("aria-label") ?? on?.textContent;
};
const years = () => [...page.querySelectorAll("[role=grid]")].map((each) => each.getAttribute("aria-label"));
/** The names of the months whose days are seen. */
const seen = () =>
  [...page.querySelectorAll("[data-names]")]
    .filter((each) => !each.closest('[aria-hidden="true"]'))
    .map((each) => each.textContent);

const DECEMBER = { from: "2026-12-01", to: "2026-12-05" };

it("opens the year on the month its name says, and goes to the days of the one chosen, on that side", async () => {
  await draw(DECEMBER);
  expect(seen()).toEqual(["December 2026", "January 2027"]);
  press("January 2027");
  expect(isOn()).toBe("January 2027");
  expect(years()).toContain("2027");
  expect(seen()).toEqual(["December 2026"]);
  press("March 2027");
  expect(seen()).toEqual(["February 2027", "March 2027"]);
  expect(isOn()).toBe("Monday 1 March");
});

it("goes back to the days on Escape, then closes the panel, the keyboard on what opened each", async () => {
  await draw(DECEMBER);
  press("December 2026");
  key("Escape");
  expect(seen()).toEqual(["December 2026", "January 2027"]);
  expect(isOn()).toBe("December 2026");
  key("Escape");
  expect(panel()).toBeNull();
  expect(isOn()).toMatch(/^Between: /);
});

it("goes back from the year by Escape from the other month too, which keeps the tab's one stop", async () => {
  await draw(DECEMBER);
  press("December 2026");
  const stops = [...page.querySelectorAll<HTMLElement>('[data-day][tabindex="0"]')];
  expect(stops.map((each) => each.dataset.day)).toEqual(["2027-01-01"]);
  act(() => {
    stops[0]?.focus();
  });
  key("Escape");
  expect(seen()).toHaveLength(2);
  expect(panel()).not.toBeNull();
});

it("moves by the keys among the months, and turns the year with the keyboard kept in it", async () => {
  await draw(DECEMBER);
  press("December 2026");
  key("ArrowUp");
  expect(isOn()).toBe("September 2026");
  key("Home");
  expect(isOn()).toBe("July 2026");
  key("PageDown");
  expect(isOn()).toBe("July 2027");
  // Pressed by a mouse, which leaves the keyboard on a month: that month goes with its year.
  press("2028");
  expect(isOn()).toBe("July 2028");
});

it("puts the keyboard on a month where the year's arrow has nowhere left to go", async () => {
  await draw(DECEMBER, { max: "2027-06-30" });
  press("December 2026");
  act(() => {
    called("2027").focus();
  });
  press("2027");
  expect(isOn()).toBe("June 2027");
});

it("puts the keyboard on a day where the month's arrow has nowhere left to go, and keeps it where one was held", async () => {
  await draw(DECEMBER, { max: "2027-02-28" });
  act(() => {
    called(DATES.nextMonth).focus();
  });
  press(DATES.nextMonth);
  expect(seen()).toEqual(["January 2027", "February 2027"]);
  expect(isOn()).toBe("Friday 1 January");
  press(DATES.previousMonth);
  expect(isOn()).toBe("Tuesday 1 December");
});

it("draws no month beside the one chosen that has no day to choose", async () => {
  await draw(DECEMBER, { min: "2026-11-10", max: "2027-01-20" });
  press("December 2026");
  press("2027");
  press("January 2027");
  expect(seen()).toEqual(["December 2026", "January 2027"]);
  press("January 2027");
  press("2026");
  press("November 2026");
  expect(seen()).toEqual(["November 2026", "December 2026"]);
});

it("leaves the year for the month of a day typed, the keyboard still in its box", async () => {
  await draw(DECEMBER);
  press("December 2026");
  const box = [...page.querySelectorAll("input")].find((each) => each.labels?.[0]?.textContent === DATES.from);
  act(() => {
    box?.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, "5 Mar 2026");
    box?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(seen()).toEqual(["March 2026", "April 2026"]);
  expect(document.activeElement).toBe(box);
});

it("leaves the keyboard in the box gone to after a key that had no month to go to", async () => {
  await draw(DECEMBER);
  press("December 2026");
  key("End");
  expect(isOn()).toBe("December 2026");
  const box = [...page.querySelectorAll("input")].find((each) => each.labels?.[0]?.textContent === DATES.from);
  act(() => {
    box?.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, "5");
    box?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(years()).toContain("2026");
  expect(document.activeElement).toBe(box);
});

it("leaves the year out of each month where an app keeps its words together", async () => {
  const say = (text: string) => text.replaceAll(" ", "\u00a0");
  act(() => {
    root.render(createElement(DateRange, { label: "Between", range: DECEMBER, onRange: () => undefined, say }));
  });
  await openPanel(page.querySelector("button"));
  expect(seen()).toEqual(["December 2026", "January 2027"]);
  press("December 2026");
  const months = [...page.querySelectorAll("[data-month]")].map((each) => each.textContent);
  expect(months.slice(0, 3)).toEqual(["Jan", "Feb", "Mar"]);
});
