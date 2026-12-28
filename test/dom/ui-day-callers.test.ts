// What every day's box in the apps and on the site sends (packages/ui/DatePicker.tsx): each shape a screen gives it, read
// from the source, at hours when India's day is not UTC's and on the last day of a month and of a year. A day that may be
// chosen is sent as it is, however it is written; no other is ever sent.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DATES } from "../../packages/ui/date-words.ts";
import { DatePicker } from "../../packages/ui/DatePicker.tsx";
import { DateRange } from "../../packages/ui/DateRange.tsx";
import { addDays, shortMonth, todayInIndia } from "../../packages/web-kit/dates.ts";
import { plainDay } from "../../packages/web-kit/plain-date.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { chooseDays, openPanel } from "./pickers.ts";

openDialogsAsJsdomCan();

const clock = vi.hoisted(() => ({ now: 0 }));
vi.mock("../../packages/web-kit/clock.ts", () => ({ apiNow: () => clock.now }));

const CLOCKS = {
  "00:10, UTC's day before": "2026-12-26T18:40:00Z",
  "05:20, UTC's day before": "2026-12-26T23:50:00Z",
  "a year's first minutes": "2026-12-31T18:40:00Z",
  "a year's last hour": "2027-12-31T17:40:00Z",
  "a month's last minutes": "2027-02-28T18:20:00Z",
  "29 February": "2028-02-29T06:00:00Z",
} as const;

const FLAGS = ["month", "ahead", "sheet", "pill", "min", "max"] as const;
type Shape = Partial<Record<Exclude<(typeof FLAGS)[number], "ahead">, boolean>> & {
  readonly ahead?: boolean | "nearest";
};

/** The names of a tag's own props, whatever is inside their braces. */
function propsOf(tag: string): Set<string> {
  let bare = tag;
  while (/\{[^{}]*\}/.test(bare)) bare = bare.replace(/\{[^{}]*\}/g, "");
  return new Set(bare.match(/[A-Za-z-]+/g));
}

/** Each way a screen asks for a day, by the screens that ask so. */
function shapesAsked(): Map<string, string[]> {
  const shapes = new Map<string, string[]>();
  for (const root of ["apps/app/src", "apps/ops/src", "apps/tech/src", "site/src"]) {
    for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
      if (!file.endsWith(".tsx")) continue;
      for (const [tag] of readFileSync(join(root, file), "utf8").matchAll(/<DatePicker\b[\s\S]*?\/>/g)) {
        const props = propsOf(tag);
        const shape = FLAGS.filter((flag) => props.has(flag)).join(" ");
        shapes.set(shape, [...(shapes.get(shape) ?? []), file]);
      }
    }
  }
  return shapes;
}
const ASKED = shapesAsked();

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

let page: HTMLElement;
let root: Root;
let sent: string[];
beforeEach(() => {
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  Reflect.set(HTMLElement.prototype, "showPopover", function (this: HTMLElement) {
    this.style.display = "block";
  });
  HTMLDialogElement.prototype.showModal = function show() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});
afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
});

/** A day's box as a screen of that shape draws it, afresh, holding `held`. */
let drawn = 0;
function draw(shape: Shape, held: string, limits: { min?: string; max?: string }) {
  sent = [];
  const { month, ahead, sheet, pill } = shape;
  const Held = () => {
    const [value, setValue] = useState(held);
    const onDay = (day: string) => {
      sent.push(day);
      setValue(day);
    };
    // The phone apps say its words in Hindi too: what is sent is the same in either.
    const say = sheet === true ? (text: string) => `हिंदी ${text}` : undefined;
    return createElement(DatePicker, { label: "Paid on", value, onDay, month, ahead, sheet, pill, say, ...limits });
  };
  drawn += 1;
  act(() => {
    root.render(createElement(Held, { key: drawn }));
  });
}
/** The box typed in: a pill's stands in what it opens. */
async function boxOf(shape: Shape): Promise<HTMLInputElement> {
  if (shape.pill === true) await openPanel(page.querySelector("button"));
  const box = page.querySelector("input");
  if (box === null) throw new Error("no box");
  return box;
}
function typeAndLeave(box: HTMLInputElement, words: string) {
  act(() => {
    box.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(box, words);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => {
    box.blur();
  });
}

it("finds the screens that ask for a day", () => {
  expect([...ASKED.values()].flat().length).toBeGreaterThanOrEqual(38);
});

describe.each(Object.entries(CLOCKS))("at %s", (_name, instant) => {
  const today = todayInIndia(Date.parse(instant));
  beforeEach(() => {
    clock.now = Date.parse(instant);
  });

  it("takes a period by its quick picks, on India's day, and as typed", async () => {
    const periods: { from: string; to: string }[] = [];
    const month = today.slice(0, 7);
    const lastOfMonthBefore = addDays(`${month}-01`, -1);
    const picks = [
      ["today", today, today],
      ["yesterday", addDays(today, -1), addDays(today, -1)],
      ["last7", addDays(today, -6), today],
      ["last30", addDays(today, -29), today],
      ["thisMonth", `${month}-01`, today],
      ["lastMonth", `${lastOfMonthBefore.slice(0, 7)}-01`, lastOfMonthBefore],
    ] as const;
    const Held = () => {
      const [range, setRange] = useState({ from: "", to: "" });
      const onRange = (days: typeof range) => {
        periods.push(days);
        setRange(days);
      };
      return createElement(DateRange, { label: "Between", range, max: today, onRange });
    };
    const drawPeriod = (key: string) => {
      act(() => {
        root.render(createElement(Held, { key }));
      });
    };
    for (const [pick, from, to] of picks) {
      drawPeriod(pick);
      await openPanel(page.querySelector('button[aria-label^="Between"]'));
      act(() => {
        [...page.querySelectorAll("button")].find((each) => each.textContent === DATES.presets[pick])?.click();
      });
      expect([pick, periods.at(-1)]).toEqual([pick, { from, to }]);
    }
    drawPeriod("typed");
    await chooseDays("Between", { from: addDays(today, -40), to: today }, page);
    expect(periods.at(-1)).toEqual({ from: addDays(today, -40), to: today });
  });

  describe.each([...ASKED.keys()].map((shape, at) => [shape, at] as const))("a box that is “%s”", (words, at) => {
    const shape: Shape = Object.fromEntries(words.split(" ").map((flag) => [flag, true]));
    const cut = (day: string) => (shape.month === true ? day.slice(0, 7) : day);
    const min = shape.min === true ? cut(addDays(today, shape.max === true ? -70 : 1)) : undefined;
    const max = shape.max === true ? cut(today) : undefined;
    const limits = { min, max };
    const inside = (day: string) => (min === undefined || day >= min) && (max === undefined || day <= max);
    /** Days about today, and today itself, as far off as a screen is ever given. */
    const next = numbers(at + 1);
    const days = [0, -1, 1, ...Array.from({ length: 6 }, () => Math.round((next() - 0.5) * 800))].map((by) =>
      cut(addDays(today, by)),
    );
    /** A day or a month in each way it is written with its year, or as the box itself writes it. */
    const waysOf = (day: string): string[] => {
      const [year = "", month = "", date = ""] = day.split("-");
      if (shape.month === true) return [day, `${month}/${year}`, shortMonth(day)];
      return [
        day,
        `${date}/${month}/${year}`,
        plainDay(day).includes(year) ? plainDay(day) : `${plainDay(day)} ${year}`,
      ];
    };

    it("sends a day typed as it is, and none from outside its limits", async () => {
      for (const [index, day] of days.entries()) {
        draw(shape, "", limits);
        const typed = waysOf(day)[index % 3] ?? day;
        const box = await boxOf(shape);
        expect(box.getAttribute("aria-label")).toBe("Paid on");
        typeAndLeave(box, typed);
        expect([typed, sent]).toEqual([typed, inside(day) ? [day] : []]);
        expect([typed, box.validity.customError]).toEqual([typed, shape.pill !== true && !inside(day)]);
      }
    });

    it("gives up the day it held for words that are none, and for an emptied box", async () => {
      const held = max ?? min ?? cut(today);
      for (const typed of ["31 Feb", "2", "soon", "2026-13-40", ""]) {
        draw(shape, held, limits);
        typeAndLeave(await boxOf(shape), typed);
        expect([typed, sent]).toEqual([typed, [""]]);
      }
    });

    it("sends nothing for a day it was given and only passed through, inside its limits or not", async () => {
      for (const held of [cut(today), cut(addDays(today, -900)), cut(addDays(today, 900))]) {
        draw(shape, held, limits);
        const box = await boxOf(shape);
        act(() => {
          box.focus();
        });
        act(() => {
          box.blur();
        });
        expect([held, sent]).toEqual([held, []]);
      }
    });

    it("sends the day pressed in its calendar, where today's is offered only if it may be chosen", async () => {
      draw(shape, "", limits);
      await openPanel(page.querySelector(shape.pill === true ? "button" : "input"));
      const offered = [...page.querySelectorAll<HTMLButtonElement>("[data-day], [data-month]")].filter(
        (each) => !each.disabled && each.getAttribute("aria-disabled") !== "true",
      );
      const dayOf = (each: HTMLElement) => each.dataset.day ?? each.dataset.month ?? "";
      expect(offered.length).toBeGreaterThan(0);
      expect(offered.map(dayOf).filter((day) => !inside(day))).toEqual([]);
      const pick = offered[Math.floor(next() * offered.length)];
      if (pick === undefined) throw new Error("nothing offered");
      act(() => {
        pick.click();
      });
      expect(sent).toEqual([dayOf(pick)]);
    });
  });
});

describe("a day typed with no year", () => {
  beforeEach(() => {
    clock.now = Date.parse("2026-12-28T06:00:00Z");
  });

  it.each([
    ["1 Jul", { ahead: true }, "2027-07-01"],
    ["27 Dec", { ahead: true }, "2027-12-27"],
    ["28 Dec", { ahead: true }, "2026-12-28"],
    ["29 Feb", { ahead: true }, "2028-02-29"],
    ["Jul 2026", { ahead: true, month: true }, "2026-07"],
    ["5 Jan", {}, "2026-01-05"],
    ["27 Dec", { ahead: "nearest" }, "2026-12-27"],
    ["5 Jan", { ahead: "nearest" }, "2027-01-05"],
  ] as const)("%s, asked for %o, is %s", async (words, shape, day) => {
    draw(shape, "", {});
    typeAndLeave(await boxOf(shape), words);
    expect(sent).toEqual([day]);
  });

  it("is next year's where only days to come may be chosen, and says why where none may", async () => {
    draw({ min: true }, "", { min: "2026-12-29" });
    typeAndLeave(await boxOf({}), "5 Jan");
    expect(sent).toEqual(["2027-01-05"]);
    draw({ ahead: true, max: true }, "", { max: "2026-12-31" });
    typeAndLeave(await boxOf({}), "1 Jul");
    expect(sent).toEqual([]);
    expect(page.querySelector('[role="alert"]')).not.toBeNull();
  });
});
