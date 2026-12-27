// The day picker, the date range and the time picker (packages/ui/DatePicker.tsx, packages/ui/DateRange.tsx,
// packages/ui/TimePicker.tsx): a day tapped or typed; a period taken whole by a
// preset, by two days tapped in either order, or typed; a day out of bounds refused; a period always whole kept so. A
// time tapped from the quarter hours or typed to the minute; a working day's hours on the quarter hour alone.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MEDIA } from "../../packages/brand/breakpoints.ts";
import { addMonths, firstMonth, presetsWithin, weeksOf, type DayRange } from "../../packages/ui/calendar-days.ts";
import { ICONS } from "../../packages/brand/icons.ts";
import { DatePicker } from "../../packages/ui/DatePicker.tsx";
import { DateRange, DateRangeField } from "../../packages/ui/DateRange.tsx";
import { TimePicker } from "../../packages/ui/TimePicker.tsx";
import { chooseDays, openPanel } from "./pickers.ts";

const NOW = Date.parse("2026-12-20T04:30:00Z");
vi.mock("../../packages/web-kit/clock.ts", () => ({ apiNow: () => NOW }));

let page: HTMLElement;
let root: Root;
beforeEach(() => {
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
});

const pressed = (button: Element | null | undefined) => {
  if (!(button instanceof HTMLElement)) throw new Error("nothing to press");
  act(() => {
    button.click();
  });
};

describe("a date range", () => {
  let taken: DayRange[];
  type Extra = Partial<Parameters<typeof DateRange>[0]>;
  const draw = (start: DayRange, extra: Extra = {}) => {
    taken = [];
    const Held = () => {
      const [range, setRange] = useState(start);
      return createElement(DateRange, {
        label: "Between",
        range,
        onRange: (next: DayRange) => {
          taken.push(next);
          setRange(next);
        },
        ...extra,
      });
    };
    act(() => {
      root.render(createElement(Held));
    });
  };
  const named = (words: string) =>
    [...page.querySelectorAll("button")].find(
      (each) => (each.getAttribute("aria-label") ?? each.textContent) === words,
    );
  const open = () => openPanel(page.querySelector<HTMLElement>('button[aria-label^="Between: "]'));

  it("shows two months side by side, and takes a preset whole", async () => {
    draw({ from: "", to: "" });
    await open();
    expect([...page.querySelectorAll("table")].map((month) => month.getAttribute("aria-label"))).toEqual([
      "November 2026",
      "December 2026",
    ]);
    pressed(named("Last 7 days"));
    expect(taken).toEqual([{ from: "2026-12-14", to: "2026-12-20" }]);
    expect(page.querySelector("table")).toBeNull();
    expect(named("Between: Last 7 days")).toBeDefined();
  });

  it("says its days as its neighbours say theirs, and clears them by its own cross", () => {
    const pill = () => page.querySelector("button");
    const joined = { label: "Joined", named: true, any: "Any join date" };
    draw({ from: "2026-12-14", to: "2026-12-20" }, joined);
    expect(pill()?.textContent).toBe("Joined last 7 days");
    pressed(named("Clear: Joined last 7 days"));
    expect(taken).toEqual([{ from: "", to: "" }]);
    expect(pill()?.textContent).toBe("Any join date");
    expect(pill()?.getAttribute("aria-label")).toBe("Joined: Any join date");
    expect(document.activeElement).toBe(pill());
    expect(page.querySelectorAll("button")).toHaveLength(1);
  });

  it.each([
    [{ from: "2026-12-03", to: "2026-12-09" }, "3 to 9 Dec"],
    [{ from: "2026-12-07", to: "2026-12-07" }, "Mon 7 Dec"],
    [{ from: "2026-12-08", to: "" }, "From 8 Dec"],
    [{ from: "", to: "2026-12-14" }, "Until 14 Dec"],
    [{ from: "2025-12-28", to: "2026-01-03" }, "28 Dec 2025 to 3 Jan 2026"],
    [{ from: "", to: "" }, "Any date"],
  ])("says %o as “%s”", (range, words) => {
    draw(range);
    expect(page.querySelector("button")?.textContent).toBe(words);
  });

  it("has the arrow of the lists beside it until its cross stands there", () => {
    const arrow = () => page.querySelector(`path[d="${ICONS.selectArrow}"]`);
    draw({ from: "", to: "" });
    expect(arrow()).not.toBeNull();
    act(() => {
      root.unmount();
    });
    root = createRoot(page);
    draw({ from: "2026-12-14", to: "2026-12-20" });
    expect(arrow()).toBeNull();
  });

  it("has nothing to clear where its days are always chosen", () => {
    draw({ from: "2026-11-21", to: "2026-12-20" }, { whole: true });
    expect([...page.querySelectorAll("button")].map((each) => each.textContent)).toEqual(["Last 30 days"]);
  });

  it("takes two days tapped, the earlier first whichever is tapped first", async () => {
    draw({ from: "", to: "" });
    await open();
    pressed(named("Wednesday 9 December"));
    expect(taken).toEqual([]);
    pressed(named("Friday 27 November"));
    expect(taken).toEqual([{ from: "2026-11-27", to: "2026-12-09" }]);
  });

  it("takes one day tapped and Done as a period of that day", async () => {
    draw({ from: "", to: "" });
    await open();
    pressed(named("Wednesday 9 December"));
    pressed(named("Done"));
    expect(taken).toEqual([{ from: "2026-12-09", to: "2026-12-09" }]);
  });

  it("takes one end typed and leaves the other open, and moves the other along where they cross", async () => {
    draw({ from: "", to: "" });
    await chooseDays("Between", { from: "3 Dec" });
    await chooseDays("Between", { to: "1/12" });
    expect(taken).toEqual([
      { from: "2026-12-03", to: "" },
      { from: "2026-12-01", to: "2026-12-01" },
    ]);
  });

  it("refuses a day past the last, and reads one typed with no year as the year that may be chosen", async () => {
    draw({ from: "2026-12-01", to: "2026-12-05" }, { max: "2026-12-20" });
    await chooseDays("Between", { to: "21 Dec 2026" });
    await open();
    expect(taken).toEqual([]);
    draw({ from: "", to: "" }, { min: "2026-12-20" });
    await chooseDays("Between", { from: "5 Jan", to: "7 Jan" });
    expect(taken.at(-1)).toEqual({ from: "2027-01-05", to: "2027-01-07" });
  });

  it("keeps both ends of a period always whole, and Clear puts back the days the page opens on", async () => {
    const month = { from: "2026-11-21", to: "2026-12-20" };
    draw({ from: "2026-12-01", to: "2026-12-05" }, { whole: true, cleared: month });
    await chooseDays("Between", { from: "" });
    expect(taken).toEqual([]);
    await open();
    pressed(named("Clear"));
    expect(taken).toEqual([month]);
  });

  const boxOf = (name: string) => {
    const box = [...page.querySelectorAll("input")].find((each) => each.labels?.[0]?.textContent === name);
    if (box === undefined) throw new Error(`no ${name}`);
    return box;
  };
  const typeDay = (name: string, words: string) => {
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(boxOf(name), words);
      boxOf(name).dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const day = (date: string) => page.querySelector(`[data-day="${date}"]`);

  it("reads a day typed with no year as the nearest, next year's too where days ahead are as likely", async () => {
    draw({ from: "", to: "" }, { ahead: true });
    await chooseDays("Between", { from: "2 Jan", to: "5 Jan" });
    expect(taken.at(-1)).toEqual({ from: "2027-01-02", to: "2027-01-05" });
    draw({ from: "", to: "" }, { ahead: true });
    await chooseDays("Between", { from: "18 Dec", to: "19 Dec" });
    expect(taken.at(-1)).toEqual({ from: "2026-12-18", to: "2026-12-19" });
    draw({ from: "", to: "" });
    await chooseDays("Between", { from: "5 Mar" });
    expect(taken.at(-1)).toEqual({ from: "2026-03-05", to: "" });
  });

  it("takes a day tapped after one typed as the other end", async () => {
    draw({ from: "2026-12-01", to: "2026-12-04" });
    await open();
    typeDay("From", "5 Oct");
    pressed(day("2026-10-14"));
    expect(taken).toEqual([{ from: "2026-10-05", to: "2026-10-14" }]);
    expect(page.querySelector("table")).toBeNull();
  });

  it("stays open on Done while a day typed cannot be taken, and a tap lets go of its words", async () => {
    draw({ from: "", to: "" });
    await open();
    typeDay("To", "31 Feb");
    pressed(named("Done"));
    expect(page.querySelector('[role="alert"]')?.textContent).toContain("Type a day like");
    expect(taken).toEqual([]);
    pressed(day("2026-12-10"));
    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect([boxOf("From").value, boxOf("To").value]).toEqual(["10 Dec", ""]);
  });

  it("opens on no day chosen where an address names one no month has, and offers no presets where none may be", async () => {
    draw({ from: "2026-99-99", to: "" }, { min: "2027-06-01" });
    await open();
    expect(boxOf("From").value).toBe("");
    expect(named("Custom")).toBeUndefined();
  });
});

describe("the calendar's days", () => {
  it("draws every month as six weeks, Monday first", () => {
    for (let month = "2026-01"; month < "2028-01"; month = addMonths(month, 1)) {
      const weeks = weeksOf(month);
      expect(weeks).toHaveLength(6);
      const days = weeks.flat().filter((day) => day !== null);
      expect(days[0]).toBe(`${month}-01`);
      expect(new Set(days).size).toBe(days.length);
    }
  });

  it("opens on months with a day to choose, where today's has none", () => {
    const none = { from: "", to: "" };
    expect(firstMonth(none, "2026-12-20", 1, { min: "2027-02-01" })).toBe("2027-02");
    expect(firstMonth(none, "2026-12-20", 2, { min: "2027-02-01" })).toBe("2027-02");
    expect(firstMonth(none, "2026-12-20", 1, { max: "2026-10-05" })).toBe("2026-10");
    expect(firstMonth({ from: "2026-11-02", to: "" }, "2026-12-20", 1, {})).toBe("2026-11");
  });

  it("offers only the presets whose days may be chosen", () => {
    expect(presetsWithin("2026-12-20", { min: "2026-12-20" }).map(([preset]) => preset)).toEqual(["today"]);
    expect(Object.fromEntries(presetsWithin("2026-12-20", { max: "2026-12-20" }))).toEqual({
      today: { from: "2026-12-20", to: "2026-12-20" },
      yesterday: { from: "2026-12-19", to: "2026-12-19" },
      last7: { from: "2026-12-14", to: "2026-12-20" },
      last30: { from: "2026-11-21", to: "2026-12-20" },
      thisMonth: { from: "2026-12-01", to: "2026-12-20" },
      lastMonth: { from: "2026-11-01", to: "2026-11-30" },
    });
  });
});

describe("a day picker", () => {
  let taken: string[];
  // jsdom shows no popover, and gives the keyboard to nothing in one: shown, it is drawn.
  beforeEach(() => {
    Reflect.set(HTMLElement.prototype, "showPopover", function (this: HTMLElement) {
      this.style.display = "block";
    });
  });
  afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
  });
  const draw = (start: string, extra: Partial<Parameters<typeof DatePicker>[0]> = {}) => {
    taken = [];
    const Held = () => {
      const [value, setValue] = useState(start);
      return createElement(DatePicker, {
        label: "Paid on",
        value,
        onDay: (day: string) => {
          taken.push(day);
          setValue(day);
        },
        ...extra,
      });
    };
    act(() => {
      root.render(createElement(Held));
    });
  };
  const box = (): HTMLInputElement => {
    const input = page.querySelector("input");
    if (input === null) throw new Error("no box");
    return input;
  };
  const type = (words: string) => {
    act(() => {
      box().focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box(), words);
      box().dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const leave = () => {
    act(() => {
      box().blur();
    });
  };
  const key = (name: string, at: Element = box()) => {
    const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
    act(() => {
      at.dispatchEvent(event);
    });
    return event;
  };
  /** In the panel open now, and not in the copy of one seen leaving. */
  const inPanel = (what: string) => page.querySelector(`${what}:not([data-leaving] *)`);
  const day = (date: string) => inPanel(`[data-day="${date}"]`);
  const said = () => page.querySelector('[role="alert"]')?.textContent.replaceAll("\u00a0", " ");
  const button = (words: string) => [...page.querySelectorAll("button")].find((each) => each.textContent === words);

  it("takes one day tapped and closes, the keyboard back in its box", async () => {
    draw("2026-12-26");
    expect(box().value).toBe("Sat 26 Dec");
    await openPanel(box());
    pressed(day("2026-12-29"));
    expect(taken).toEqual(["2026-12-29"]);
    expect(inPanel("table")).toBeNull();
    expect(document.activeElement).toBe(box());
    expect(box().value).toBe("Tue 29 Dec");
  });

  it.each([
    ["26 Dec", "2026-12-26"],
    ["2026-12-26", "2026-12-26"],
    ["31 Dec 2027", "2027-12-31"],
  ])("takes “%s” typed as it is left, and not before", (words, date) => {
    draw("");
    type(words);
    expect(taken).toEqual([]);
    leave();
    expect(taken).toEqual([date]);
  });

  it("keeps words for no day as typed, says why, holds its form back and gives up the day it had", () => {
    draw("2026-12-26");
    type("31 Feb");
    leave();
    expect(box().value).toBe("31 Feb");
    expect(said()).toBe("Type a day like 5 Nov.");
    expect(box().validity.customError).toBe(true);
    expect(taken).toEqual([""]);
    expect(key("Enter").defaultPrevented).toBe(true);
  });

  it("says the first and the last day that may be taken", () => {
    draw("", { min: "2026-12-20", max: "2026-12-31" });
    type("2 Dec 2026");
    leave();
    expect(said()).toBe("20 Dec at the earliest.");
    type("2 Jan 2027");
    leave();
    expect(said()).toBe("31 Dec at the latest.");
    expect(taken).toEqual([]);
  });

  it("draws its days with none to press, and no way to turn, where its first day is after its last", async () => {
    draw("", { min: "2026-12-26", max: "2026-12-20" });
    await openPanel(box());
    const days = [...page.querySelectorAll<HTMLButtonElement>("[data-day]")];
    expect(days.length).toBeGreaterThanOrEqual(31);
    expect(days.filter((each) => !each.disabled)).toEqual([]);
    const turns = [...page.querySelectorAll<HTMLButtonElement>("button[aria-label]:not([data-day], [data-names])")];
    expect(turns.map((each) => each.disabled)).toEqual([true, true]);
    type("20 Dec");
    leave();
    expect(taken).toEqual([]);
    expect(box().validity.customError).toBe(true);
  });

  it("takes an emptied box as no day", () => {
    draw("2026-12-26");
    type("");
    leave();
    expect(taken).toEqual([""]);
  });

  it("reads a month typed, and offers the twelve", async () => {
    draw("", { month: true });
    type("Sep 2026");
    leave();
    expect(taken).toEqual(["2026-09"]);
    expect(box().value).toBe("Sep 2026");
    await openPanel(box());
    pressed(inPanel('[data-month="2026-11"]'));
    expect(taken.at(-1)).toBe("2026-11");
    type("soon");
    leave();
    expect(said()).toBe("Type a month like Sep 2026.");
  });

  it("keeps Escape to itself while its calendar is open", async () => {
    draw("2026-12-26");
    const outside = vi.fn();
    page.addEventListener("keydown", outside);
    await openPanel(box());
    key("Escape");
    expect(outside).not.toHaveBeenCalled();
    expect(inPanel("table")).toBeNull();
    key("Escape");
    expect(outside).toHaveBeenCalledOnce();
  });

  it("opens the months by the month's name, and goes back to the days on Escape", async () => {
    draw("2026-12-26");
    await openPanel(box());
    pressed(button("December 2026"));
    const months = page.querySelectorAll("[data-month]");
    expect(months).toHaveLength(12);
    expect(document.activeElement).toBe(page.querySelector('[data-month="2026-12"]'));
    key("Escape", document.activeElement ?? page);
    expect(day("2026-12-26")).not.toBeNull();
    expect(document.activeElement).toBe(button("December 2026"));
    pressed(button("December 2026"));
    pressed(page.querySelector('[data-month="2026-10"]'));
    expect(document.activeElement).toBe(day("2026-10-01"));
    expect(taken).toEqual([]);
  });

  it("goes into the calendar on Down, and moves by the arrow keys", async () => {
    draw("2026-12-31");
    key("ArrowDown");
    await act(() => vi.dynamicImportSettled());
    expect(document.activeElement).toBe(day("2026-12-31"));
    key("ArrowRight", document.activeElement ?? page);
    expect(document.activeElement).toBe(day("2027-01-01"));
  });
});

describe("a time picker", () => {
  let taken: string[];
  const draw = (start: string, extra: Partial<Parameters<typeof TimePicker>[0]> = {}) => {
    taken = [];
    const Held = () => {
      const [value, setValue] = useState(start);
      return createElement(TimePicker, {
        label: "Started",
        value,
        onTime: (time: string) => {
          taken.push(time);
          setValue(time);
        },
        ...extra,
      });
    };
    act(() => {
      root.render(createElement(Held));
    });
  };
  const box = (): HTMLInputElement => {
    const input = page.querySelector("input");
    if (input === null) throw new Error("no box");
    return input;
  };
  const type = (words: string) => {
    act(() => {
      box().focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box(), words);
      box().dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const leave = () => {
    act(() => {
      box().blur();
    });
  };
  const key = (name: string) => {
    const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
    act(() => {
      box().dispatchEvent(event);
    });
    return event;
  };
  /** Every time offered. */
  const times = () => [...page.querySelectorAll('[role="gridcell"]')];
  const time = (name: string) => times().find((each) => each.getAttribute("aria-label") === name);
  const button = (name: string) => [...page.querySelectorAll("button")].find((each) => each.textContent === name);
  const open = () => openPanel(box());
  const asPhone = () => {
    vi.stubGlobal("matchMedia", (condition: string) => ({
      matches: condition === MEDIA.phone,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  };
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows the working day's quarter hours, takes the one tapped, and shows the whole day's when asked", async () => {
    draw("09:20", { now: true });
    expect(box().value).toBe("9:20 am");
    await open();
    expect(times()).toHaveLength(56);
    expect([times()[0]?.textContent, times().at(-1)?.getAttribute("aria-label")]).toEqual(["7:00 am", "8:45 pm"]);
    pressed(button("Early and late"));
    expect(times()).toHaveLength(96);
    pressed(button("Working hours"));
    expect(times()).toHaveLength(56);
    pressed(time("5:45 pm"));
    expect(taken).toEqual(["17:45"]);
    expect(times()).toHaveLength(0);
  });

  it("takes Now to the minute", async () => {
    draw("", { now: true });
    expect(box().placeholder).toBe("Choose a time");
    await open();
    pressed(button("Now 10:00\u00a0am"));
    expect(taken).toEqual(["10:00"]);
  });

  it("opens on the whole day where its time is outside the working day's hours", async () => {
    draw("06:30");
    await open();
    expect(times()).toHaveLength(96);
    expect(time("6:30 am")?.getAttribute("aria-selected")).toBe("true");
  });

  it("says how long an end is from its start, and offers only what comes after", async () => {
    draw("13:00", { start: "11:30", now: true });
    expect(page.textContent).toContain("1\u00a0h 30\u00a0min");
    await open();
    expect(button("Now 10:00\u00a0am")).toBeUndefined();
    expect(page.textContent).toContain("11:30\u00a0am to 1:00\u00a0pm");
    expect(time("11:30 am")?.getAttribute("aria-disabled")).toBe("true");
    pressed(time("11:30 am"));
    pressed(time("9:00 am"));
    expect(taken).toEqual([]);
    pressed(time("2:15 pm, 2 h 45 min"));
    expect(taken).toEqual(["14:15"]);
  });

  it("says no length for an end that is not after its start", () => {
    draw("11:00", { start: "11:30" });
    expect(page.textContent).toBe("");
  });

  it("takes any minute typed, writes it as the app does once left, and says what it cannot read", () => {
    draw("");
    type("5:07 pm");
    expect(taken.at(-1)).toBe("17:07");
    leave();
    expect(box().value).toBe("5:07 pm");
    type("soon");
    expect(taken.at(-1)).toBe("");
    leave();
    expect(page.querySelector('[role="alert"]')?.textContent).toBe("Type a time like 9:30\u00a0am.");
    expect(box().getAttribute("aria-invalid")).toBe("true");
  });

  it("keeps a working day's hours on the quarter hour from 5:00 am, and never empty", async () => {
    draw("09:00", { quarters: true, earliest: "05:00" });
    await open();
    pressed(button("Early and late"));
    pressed(time("4:45 am"));
    expect(taken).toEqual([]);
    pressed(time("5:00 am"));
    expect(taken).toEqual(["05:00"]);
    type("9:20 am");
    leave();
    expect([taken.at(-1), box().value]).toEqual(["09:15", "9:15 am"]);
    const before = taken.length;
    // Taken away a letter at a time, each part of it a time of its own; then words for no hour of the day.
    for (const words of ["9:15 a", "9:15", "9:1", "9:", "9", "", "2", "25", "25:", "25:0", "25:00"]) type(words);
    expect(key("Enter").defaultPrevented).toBe(true);
    expect(taken).toHaveLength(before);
    expect(box().value).toBe("9:15 am");
    type("");
    leave();
    expect(taken).toHaveLength(before);
    expect(box().value).toBe("9:15 am");
  });

  it("holds its form back over words for no time, and says why on Enter", () => {
    draw("");
    type("9:3");
    expect(box().validity.customError).toBe(true);
    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(key("Enter").defaultPrevented).toBe(true);
    expect(page.querySelector('[role="alert"]')).not.toBeNull();
    type("9:30");
    expect(box().validity.customError).toBe(false);
    expect(key("Enter").defaultPrevented).toBe(false);
  });

  it("moves an hour down and a quarter across by the arrow keys, which are the box's own until one goes down", () => {
    draw("09:00");
    expect(key("ArrowRight").defaultPrevented).toBe(false);
    for (const each of ["ArrowDown", "ArrowDown", "ArrowRight", "ArrowRight", "ArrowLeft"]) key(each);
    expect(key("Enter").defaultPrevented).toBe(true);
    expect(taken).toEqual(["10:15"]);
  });

  it("goes to no time by the arrow keys where the start is past the day's last quarter hour", () => {
    draw("", { start: "23:50" });
    for (const each of ["ArrowDown", "ArrowUp", "Enter"]) key(each);
    expect(taken).toEqual([]);
  });

  it("keeps Escape to itself while its grid is open", async () => {
    draw("09:00");
    const outside = vi.fn();
    page.addEventListener("keydown", outside);
    await open();
    key("Escape");
    expect(outside).not.toHaveBeenCalled();
    expect(times()).toHaveLength(0);
    key("Escape");
    expect(outside).toHaveBeenCalledOnce();
  });

  it("opens in a sheet on a phone, and a time tapped there outlasts one typed before it", async () => {
    asPhone();
    HTMLDialogElement.prototype.showModal = function show() {
      this.open = true;
    };
    // As a browser does: the keyboard goes back to the box that opened the sheet before it is gone.
    HTMLDialogElement.prototype.close = function close() {
      this.open = false;
      box().focus();
      this.dispatchEvent(new Event("close"));
    };
    draw("09:00", { quarters: true });
    await open();
    const sheet = page.querySelector("dialog");
    expect(sheet?.querySelector("h2")?.textContent).toBe("Started");
    const typing = sheet?.querySelector("input");
    act(() => {
      typing?.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(typing, "11");
      typing?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    // Its half second, which no press is taken in (packages/ui/useRead.ts).
    await vi.waitFor(() => {
      expect(sheet?.hasAttribute("data-unread")).toBe(false);
    });
    pressed(time("2:30 pm"));
    expect(taken).toEqual(["14:30"]);
    expect(page.querySelector("dialog")).toBeNull();
  });
});

describe("a form's period", () => {
  const draw = (range: DayRange, extra: Partial<Parameters<typeof DateRangeField>[0]> = {}) => {
    act(() => {
      root.render(createElement(DateRangeField, { range, onRange: () => undefined, ...extra }));
    });
  };
  const box = () => page.querySelector<HTMLButtonElement>("[data-period] button");

  it.each([
    [{ from: "", to: "" }, "Choose dates", "Dates: Choose dates"],
    [{ from: "2026-12-21", to: "2026-12-23" }, "Mon 21 to Wed 23 Dec3 days", "Dates: Mon 21 to Wed 23 Dec, 3 days"],
    [{ from: "2026-12-20", to: "2026-12-20" }, "Sun 20 Dec", "Dates: Sun 20 Dec"],
    [
      { from: "2026-12-28", to: "2027-01-13" },
      "28 Dec 2026 to 13 Jan 202717 days",
      "Dates: 28 Dec 2026 to 13 Jan 2027, 17 days",
    ],
  ])("says %o once, and how many days it is", (range, shown, name) => {
    draw(range);
    expect(box()?.textContent).toBe(shown);
    expect(box()?.getAttribute("aria-label")).toBe(name);
  });

  it("says the first day tapped while the second is waited for, and offers no quick picks where it has none", async () => {
    draw({ from: "", to: "" }, { presets: false });
    await openPanel(box());
    expect([...page.querySelectorAll("button")].some((each) => each.textContent === "Today")).toBe(false);
    pressed(page.querySelector("table button"));
    expect(box()?.textContent).toMatch(/^From [A-Z][a-z]{2} \d/);
    pressed(box());
    expect(box()?.textContent).toBe("Choose dates");
  });
});
