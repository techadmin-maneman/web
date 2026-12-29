// A table's box as its room changes (packages/ui/table-box.ts): it settles on fitting or wide, the row in sight stays
// there across the change, and the keyboard on the box is never dropped from it.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchBox } from "../../packages/ui/table-box.ts";

const HEAD = 40;
const ROW = 50;
const BAR = 15;

/** What the page gives the box: its width with no scroll bar beside it, and how far the rows have gone up. */
let room: number;
let least: number;
let gone: number;
/** Whether what holds the box has a scroll bar only while the table stands at its full height, as a drawer does. */
let barBeside: boolean;

let box: HTMLElement;
let stop: () => void;
let tell: (() => void) | null;
let frames: (() => void)[];
let changes: number;
/** The rows the box brought back to its top. */
const moved = new Set<Element>();

const isWide = () => box.hasAttribute("data-wide");
const width = () => room - (barBeside && !isWide() ? BAR : 0);
const at = (top: number, height: number) => new DOMRect(0, top, width(), height);

class Watching {
  readonly #told: () => void;
  constructor(told: () => void) {
    this.#told = told;
  }
  observe() {
    tell = this.#told;
  }
  disconnect() {
    tell = null;
  }
}

/** Runs `n` of the browser's frames, telling of a size in each that follows a change. */
function run(n: number) {
  for (let each = 0; each < n; each++) {
    for (const due of frames.splice(0)) due();
    const was = isWide();
    tell?.();
    if (isWide() !== was) changes += 1;
  }
}

beforeEach(() => {
  [room, least, gone, barBeside, tell, frames, changes] = [444, 300, 0, false, null, [], 0];
  moved.clear();
  vi.stubGlobal("ResizeObserver", Watching);
  vi.stubGlobal("requestAnimationFrame", (due: () => void) => frames.push(due));
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  box = document.createElement("div");
  box.innerHTML = `<table><thead><tr><th>Name</th></tr></thead><tbody>${"<tr><td>Person</td></tr>".repeat(20)}</tbody></table>`;
  document.body.append(box);
  Object.defineProperty(box, "offsetWidth", { get: width });
  Object.defineProperty(box, "scrollWidth", { get: () => Math.max(least, width()) });
  const head = box.querySelector("th");
  if (head !== null) head.getBoundingClientRect = () => at(0, HEAD);
  box.querySelectorAll("tbody > tr").forEach((row, nth) => {
    row.getBoundingClientRect = () => at(HEAD + nth * ROW - gone, ROW);
    row.scrollIntoView = () => moved.add(row);
  });
  stop = () => undefined;
});
afterEach(() => {
  stop();
  box.remove();
  vi.unstubAllGlobals();
});

const brought = () => [...box.querySelectorAll("tbody > tr")].flatMap((row, nth) => (moved.has(row) ? [nth] : []));

describe("a table's box", () => {
  it("settles where the table fits only without the scroll bar that fitting brings", () => {
    [barBeside, least] = [true, 435];
    stop = watchBox(box);
    expect(isWide()).toBe(true);
    run(20);
    expect(changes).toBe(0);
    expect(isWide()).toBe(true);
  });

  it("fits again once there is room for the table and the bar", () => {
    [barBeside, least] = [true, 435];
    stop = watchBox(box);
    room = 460;
    run(20);
    expect(isWide()).toBe(false);
    expect(changes).toBe(1);
  });

  it("keeps the first row in sight there as the table turns wide", () => {
    stop = watchBox(box);
    [least, gone] = [500, 3 * ROW + 10];
    run(1);
    expect(isWide()).toBe(true);
    expect(brought()).toEqual([3]);
  });

  it("moves nothing while its first row shows", () => {
    stop = watchBox(box);
    least = 500;
    run(1);
    expect(isWide()).toBe(true);
    expect(brought()).toEqual([]);
  });

  it("stays a stop for the keyboard that is on it when the table fits again", () => {
    least = 500;
    stop = watchBox(box);
    box.focus();
    least = 300;
    run(2);
    expect(isWide()).toBe(false);
    expect(document.activeElement).toBe(box);
    expect(box.tabIndex).toBe(0);
  });

  it("is no stop once the table fits and the keyboard is elsewhere", () => {
    least = 500;
    stop = watchBox(box);
    expect(box.tabIndex).toBe(0);
    least = 300;
    run(2);
    expect(box.hasAttribute("tabindex")).toBe(false);
  });
});
