// Five stars (packages/ui/StarRating.tsx) in any order: seeded runs of taps, slides, slides taken back, pages scrolled from
// a star, up to three fingers set down and lifted in any order, a mouse passing over, fingers down or not, keys, and
// answers that come at once, late, or under a finger that is down, each held against the rule as a person would tell it:
// what is sent, which star is on its way, and how many are filled. Only a finger alone on the stars from first to last
// rates.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { StarRating } from "../../packages/ui/StarRating.tsx";

const SEEDS = 200;
const STEPS = 40;
/** Each star is 48 px wide and high, 50 px from the one before it. */
const APART = 50;
const TALL = 48;

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed + 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

interface Spot {
  readonly x: number;
  readonly y: number;
}
interface Finger {
  readonly id: number;
  readonly from: Spot;
  at: Spot;
  isAlone: boolean;
  isSlid: boolean;
}
/** The mouse's own id, as a browser gives it, beside the fingers', each new as it is set down. */
const MOUSE = 1;

let page: HTMLElement;
let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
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

const starOf = ({ x }: Spot) => Math.min(Math.floor(x / APART) + 1, 5);
const isAway = ({ y }: Spot) => y < -TALL || y > 2 * TALL;
const isOnStars = ({ y }: Spot) => y >= 0 && y < TALL;

async function run(seed: number): Promise<Readonly<Record<string, number>>> {
  const next = numbers(seed);
  const under = (most: number) => Math.floor(next() * most);
  const sent: number[] = [];
  let answer: (() => void) | null = null;
  let isAtOnce = false;
  // The rule's own memory, as a person would tell it.
  const told: number[] = [];
  let onItsWay: number | null = null;
  let aimed = 0;
  let stop = 1;
  const seen: Record<string, number> = {};
  const count = (what: string) => (seen[what] = (seen[what] ?? 0) + 1);

  const onRate = (stars: number) => {
    sent.push(stars);
    return isAtOnce
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          answer = resolve;
        });
  };
  act(() => {
    root.render(
      createElement(StarRating, { key: seed, label: "Rate this visit", starLabel: String, value: null, onRate }),
    );
  });
  const group = page.querySelector<HTMLElement>('[role="group"]');
  if (group === null) throw new Error("no stars");
  const stars = [...group.querySelectorAll("button")];
  group.getBoundingClientRect = () => new DOMRect(0, 0, 5 * APART, TALL);
  for (const [at, star] of stars.entries()) star.getBoundingClientRect = () => new DOMRect(at * APART, 0, TALL, TALL);

  const says = (on: Element, event: Event) =>
    act(async () => {
      on.dispatchEvent(event);
      await Promise.resolve();
    });
  const points = (type: string, { x, y }: Spot, pointerId = MOUSE) => {
    const isMouse = pointerId === MOUSE;
    const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, buttons: isMouse ? 0 : 1 });
    Object.defineProperty(event, "pointerType", { value: isMouse ? "mouse" : "touch" });
    Object.defineProperty(event, "pointerId", { value: pointerId });
    return says(group, event);
  };
  const clicks = (star: number, detail: number) =>
    says(stars[star - 1] ?? group, new MouseEvent("click", { bubbles: true, detail }));
  const rates = (star: number) => {
    if (onItsWay !== null) return;
    told.push(star);
    count("sent");
    if (isAtOnce) aimed = 0;
    else onItsWay = star;
  };
  const answers = async () => {
    if (answer === null) return;
    const settle = answer;
    answer = null;
    await act(async () => {
      settle();
      await Promise.resolve();
    });
    onItsWay = null;
    aimed = 0;
    count("answered");
  };
  const holds = (what: string) => {
    const why = `seed ${String(seed)}, after ${what}`;
    expect(sent, `${why}: what was sent`).toEqual(told);
    const busy = stars.filter((star) => star.getAttribute("aria-busy") === "true").map((star) => star.textContent);
    expect(busy, `${why}: one star on its way at most`).toHaveLength(onItsWay === null ? 0 : 1);
    if (onItsWay !== null) expect(stars[onItsWay - 1]?.getAttribute("aria-busy"), why).toBe("true");
    const filled = stars.filter((star) => /_on_|\bon\b/.test(star.className)).length;
    expect(filled, `${why}: how many are filled`).toBe(onItsWay ?? aimed);
  };

  let ids = MOUSE;
  const spot = () => ({ x: under(240), y: 4 + under(40) });
  const setDown = async (all: Finger[]) => {
    const from = spot();
    const finger = { id: (ids += 1), from, at: from, isAlone: all.length === 0, isSlid: false };
    for (const other of all) other.isAlone = false;
    all.push(finger);
    aimed = finger.isAlone ? starOf(from) : 0;
    await points("pointerdown", from, finger.id);
  };
  const move = async (finger: Finger) => {
    const { from } = finger;
    const away = { x: under(240), y: 150 + under(50) };
    const at = next() < 0.5 ? { x: from.x + under(6), y: from.y } : next() < 0.2 ? away : spot();
    finger.at = at;
    finger.isSlid ||= Math.hypot(at.x - from.x, at.y - from.y) >= 10 || starOf(at) !== starOf(from);
    if (finger.isAlone) aimed = isAway(at) ? 0 : starOf(at);
    await points("pointermove", at, finger.id);
  };
  /** As a browser tells it: a click follows where a finger that was alone is lifted from the star it was set down on. */
  const liftOne = async ({ id, from, at, isAlone, isSlid }: Finger) => {
    aimed = 0;
    if (isAlone && isSlid && !isAway(at)) rates(starOf(at));
    await points("pointerup", at, id);
    if (isAlone && starOf(at) === starOf(from) && isOnStars(at)) {
      if (!isSlid) rates(starOf(at));
      await clicks(starOf(at), 1);
    }
    count(!isAlone ? "among others" : isSlid ? "slid" : "tapped");
  };
  /** A mouse over the stars while fingers are down, let go there where it was pressed elsewhere, or taken off them. */
  const passing = async () => {
    const at = { x: under(240), y: under(TALL) };
    const type = ["pointermove", "pointerup", "pointerout"][under(3)] ?? "pointermove";
    aimed = type === "pointermove" ? starOf(at) : 0;
    await points(type, type === "pointerout" ? { x: 400, y: 20 } : at);
    count("beside a mouse");
  };
  /** Up to `most` fingers, each set down, moved and lifted in any order, till none is down. */
  const fingers = async (most: number) => {
    const all: Finger[] = [];
    await setDown(all);
    while (all.length > 0) {
      const which = under(all.length);
      const one = all[which];
      const does = next();
      if (one === undefined) return;
      if (does < 0.3 && all.length < most) await setDown(all);
      else if (does < 0.6) await move(one);
      else if (does < 0.7) await answers();
      else if (does < 0.75) await passing();
      else if (does < 0.8) {
        // The page scrolls: the browser takes every finger away.
        aimed = 0;
        for (const { id, at } of all.splice(0)) await points("pointercancel", at, id);
        count("scrolled");
      } else {
        all.splice(which, 1);
        await liftOne(one);
      }
    }
  };
  const finger = () => fingers(1);
  const twoFingers = () => fingers(2);
  const threeFingers = () => fingers(3);
  const mouse = async () => {
    const at = { x: under(240), y: under(TALL) };
    await points("pointermove", at);
    aimed = starOf(at);
    if (next() < 0.5) return;
    await points("pointerout", { x: 400, y: 20 });
    aimed = 0;
  };
  const key = async () => {
    const goes: Readonly<Record<string, number>> = {
      ArrowRight: Math.min(stop + 1, 5),
      ArrowLeft: Math.max(stop - 1, 1),
      Home: 1,
      End: 5,
    };
    const pressed = [...Object.keys(goes), "Enter"][under(5)] ?? "Enter";
    act(() => {
      stars[stop - 1]?.focus();
    });
    await says(stars[stop - 1] ?? group, new KeyboardEvent("keydown", { key: pressed, bubbles: true }));
    if (pressed === "Enter") {
      rates(stop);
      await clicks(stop, 0);
    } else {
      stop = goes[pressed] ?? stop;
      aimed = stop;
      expect(document.activeElement, `seed ${String(seed)}: the keyboard's star`).toBe(stars[stop - 1]);
    }
    count("keys");
  };

  const often = [finger, finger, finger, twoFingers, threeFingers, mouse, key, key, answers, answers];
  for (let step = 0; step < STEPS; step += 1) {
    isAtOnce = next() < 0.2;
    const does = often[under(often.length)] ?? finger;
    await does();
    holds(does.name);
  }
  return seen;
}

it("sends what was meant, once, and shows what is on its way, whatever comes in whatever order", async () => {
  const seen: Record<string, number> = {};
  for (let seed = 0; seed < SEEDS; seed += 1)
    for (const [what, times] of Object.entries(await run(seed))) seen[what] = (seen[what] ?? 0) + times;
  // Each kind of thing did happen, and often.
  for (const what of ["sent", "answered", "slid", "tapped", "scrolled", "among others", "beside a mouse", "keys"])
    expect(seen[what], what).toBeGreaterThan(100);
}, 60_000);
