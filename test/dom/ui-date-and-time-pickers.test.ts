// The date range and the time picker (packages/ui/DateRange.tsx, packages/ui/TimePicker.tsx): a period taken whole by a
// preset, by two days tapped in either order, or typed; a day out of bounds refused; a period always whole kept so. A
// time tapped from the quarter hours or typed to the minute; a working day's hours on the quarter hour alone.

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addMonths, firstMonth, presetsWithin, weeksOf, type DayRange } from "../../packages/ui/calendar-days.ts";
import { DateRange } from "../../packages/ui/DateRange.tsx";
import { TimePicker } from "../../packages/ui/TimePicker.tsx";
import { chooseDays } from "./pickers.ts";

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
  const open = async () => {
    pressed(page.querySelector('button[aria-label^="Between: "]'));
    for (let wait = 0; page.querySelector("table") === null && wait < 50; wait++) {
      await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    }
  };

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
    expect(named("Between: 14 Dec to 20 Dec")).toBeDefined();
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

describe("a time picker", () => {
  let taken: string[];
  const draw = (start: string, extra: Partial<Parameters<typeof TimePicker>[0]> = {}) => {
    taken = [];
    const Held = () => {
      const [value, setValue] = useState(start);
      return createElement(TimePicker, {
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
  const options = () => [...page.querySelectorAll('[role="option"]')];

  it("offers every quarter hour, Now first, and takes the one tapped", () => {
    draw("09:20", { now: true });
    expect(box().value).toBe("9:20 am");
    pressed(box());
    expect(options()).toHaveLength(97);
    expect(options()[0]?.textContent).toBe("Now10 am");
    pressed(options().find((each) => each.textContent === "5:45 pm"));
    expect(taken).toEqual(["17:45"]);
    expect(options()).toHaveLength(0);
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

  it("keeps a working day's hours on the quarter hour from 5 am, and never empty", () => {
    draw("09:00", { quarters: true, earliest: "05:00" });
    pressed(box());
    expect(options()).toHaveLength(76);
    expect([options()[0]?.textContent, options().at(-1)?.textContent]).toEqual(["5 am", "11:45 pm"]);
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

  it("moves by the arrow keys, takes on Enter, and keeps Escape to itself while its list is open", () => {
    draw("09:00");
    key("ArrowDown");
    key("ArrowDown");
    expect(key("Enter").defaultPrevented).toBe(true);
    expect(taken).toEqual(["09:15"]);
    const outside = vi.fn();
    page.addEventListener("keydown", outside);
    pressed(box());
    key("Escape");
    expect(outside).not.toHaveBeenCalled();
    expect(options()).toHaveLength(0);
    key("Escape");
    expect(outside).toHaveBeenCalledOnce();
  });
});
