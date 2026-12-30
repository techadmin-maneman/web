// Where a press that found something missing leaves the page (packages/ui/marked.ts), in random orders of what a person
// may do: press, fill, empty again, scroll, tap elsewhere, before or after a red line has opened. jsdom lays nothing
// out, so the page's heights and the browser's own `scrollIntoView` are worked out here. Whatever the order, the keyboard
// is in the first box missing, its line is in view once open, with the whole box where both fit, and nothing else moves
// the page: not a line that opens after the person has gone on to another box.

import { afterEach, expect, it } from "vitest";
import { goToMarked } from "../../packages/ui/marked.ts";

const SEEDS = 200;
const STEPS = 30;
const LINE = 24;
/** Where a box's line stands: in its group, above it as a question's does, beneath it as a field's does, or nowhere. */
const PLACES = ["in it", "above it", "beneath it", "no line"] as const;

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

interface Line {
  readonly drawn: HTMLElement;
  readonly settle: () => void;
  open: boolean;
}

interface Box {
  readonly place: (typeof PLACES)[number];
  readonly part: HTMLElement;
  readonly group: HTMLElement;
  readonly control: HTMLInputElement;
  readonly height: number;
  empty: boolean;
  line: Line | null;
}

afterEach(() => {
  document.body.replaceChildren();
});

function person(next: () => number) {
  const pick = <T>(of: readonly T[]): T => of[Math.floor(next() * of.length)] as T;
  const window = pick([200, 420]);
  const page = document.createElement("div");
  const send = document.createElement("button");
  const boxes = [0, 1, 2].map((at): Box => {
    const part = document.createElement("section");
    const group = document.createElement("div");
    const control = document.createElement("input");
    group.append(control);
    part.append(group);
    page.append(part);
    group.id = `box-${String(at)}`;
    return { place: pick(PLACES), part, group, control, height: pick([48, 160, 600]), empty: true, line: null };
  });
  page.append(send);
  document.body.replaceChildren(page);

  let top = 0;
  /** The box the last press went to, while its line has not been seen open and the person is still at it. */
  let wanted: { readonly box: Box; readonly line: Line | null } | null = null;
  /** Emptied again since that press, with the keyboard still in it: it may be shown once more, and need not be. */
  const isAtIt = (box: Box | null) => box !== null && box.empty && document.activeElement === box.control;
  let last: Box | null = null;
  let pressed = false;

  /** Where each box and line stands: one beneath another. */
  const places = () => {
    const at = new Map<Element, readonly [number, number]>();
    let y = 0;
    for (const { place, group, height, line } of boxes) {
      const tall = line?.open === true ? LINE : 0;
      const start = place === "above it" ? y + tall : y;
      const end = start + height + (place === "in it" ? tall : 0);
      at.set(group, [start, end]);
      if (line !== null)
        at.set(line.drawn, place === "above it" ? [y, y + tall] : [start + height, start + height + tall]);
      y += height + tall;
    }
    return { at, height: y };
  };
  const inView = ([from, to]: readonly [number, number]) => from >= top && to <= top + window;
  /** `block: "nearest"`, as CSSOM View gives it. */
  Element.prototype.scrollIntoView = function (this: Element) {
    const [from, to] = places().at.get(this) ?? [top, top];
    if ((from >= top && to <= top + window) || (from <= top && to >= top + window)) return;
    top = from < top === to - from <= window ? from : to - window;
  };

  const mark = (box: Box) => {
    box.group.toggleAttribute("data-missing", box.empty);
    if (!box.empty) {
      (box.line?.drawn.closest("[data-told]") ?? box.line?.drawn)?.remove();
      box.line = null;
      box.group.removeAttribute("aria-describedby");
      return;
    }
    if (box.line !== null || box.place === "no line") return;
    const opened = Promise.withResolvers<null>();
    const drawn = document.createElement("p");
    const line: Line = {
      drawn,
      open: false,
      settle: () => {
        line.open = true;
        opened.resolve(null);
      },
    };
    // A field's line is opened by its room, as ./field-frame.tsx draws it; any other by itself.
    const room = box.place === "beneath it" ? document.createElement("div") : drawn;
    if (room !== drawn) {
      room.dataset.told = "";
      room.append(drawn);
    }
    Reflect.set(room, "getAnimations", () => (line.open ? [] : [{ finished: opened.promise }]));
    drawn.id = `${box.group.id}-line`;
    if (box.place === "in it") {
      drawn.setAttribute("role", "alert");
      box.group.append(drawn);
    } else {
      box.group.setAttribute("aria-describedby", drawn.id);
      box.group[box.place === "above it" ? "before" : "after"](room);
    }
    box.line = line;
    opening.push(line);
  };
  let opening: Line[] = [];

  const fills = (box: Box, empty: boolean) => {
    box.empty = empty;
    if (pressed) mark(box);
    if (wanted?.box === box) wanted = null;
  };
  /** That the box pressed for is where the person sees it. */
  const isShown = (said: string) => {
    if (wanted === null) return;
    const { at } = places();
    const box = at.get(wanted.box.group) ?? [0, 0];
    const line = (wanted.line === null ? null : at.get(wanted.line.drawn)) ?? box;
    if (wanted.line !== null) expect(inView(line), `the line, ${said}`).toBe(true);
    const both = [Math.min(box[0], line[0]), Math.max(box[1], line[1])] as const;
    if (both[1] - both[0] <= window) expect(inView(both), `the box and its line, ${said}`).toBe(true);
  };

  const acts: Readonly<Record<string, (box: Box, said: string) => Promise<void> | void>> = {
    press: (_, said) => {
      pressed = true;
      boxes.forEach(mark);
      const first = boxes.find(({ empty }) => empty);
      if (first === undefined) return;
      goToMarked(send);
      wanted = { box: first, line: first.line };
      last = first;
      expect(document.activeElement, said).toBe(first.control);
      if (first.line?.open !== false) isShown(said);
    },
    "lines open": async (_, said) => {
      const was = top;
      const settled = opening;
      opening = [];
      for (const line of settled) line.settle();
      await new Promise((resolve) => setTimeout(resolve));
      const awaited = wanted?.line !== null && wanted !== null && settled.includes(wanted.line);
      if (awaited) isShown(said);
      else if (!isAtIt(last)) expect(top, `nothing else moves the page, ${said}`).toBe(was);
    },
    fills: (box) => {
      fills(box, false);
    },
    "fills by tapping it": (box) => {
      box.control.focus();
      if (wanted?.box !== box) wanted = null;
      fills(box, false);
    },
    empties: (box) => {
      fills(box, true);
    },
    "taps elsewhere": (box) => {
      box.control.focus();
      if (wanted?.box !== box) wanted = null;
    },
    scrolls: () => {
      top = Math.floor(next() * Math.max(0, places().height - window));
    },
  };
  return { boxes, acts, pick };
}

it("shows what is missing after a press, and moves the page for nothing else", async () => {
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const { boxes, acts, pick } = person(numbers(seed));
    const done: string[] = [];
    for (let step = 0; step < STEPS; step += 1) {
      const [name, act] = pick(Object.entries(acts));
      const box = pick(boxes);
      done.push(`${name} ${box.group.id} (${box.place})`);
      await act(box, `seed ${String(seed)}: ${done.join(", ")}`);
    }
  }
});
